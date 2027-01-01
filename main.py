# main.py
import os
import io
import re
import time
import json
import uuid
from collections import defaultdict
from typing import Optional

import dotenv
import pandas as pd
from fastapi import FastAPI, HTTPException, Request, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse, StreamingResponse, JSONResponse
from pydantic import BaseModel, Field
from google.cloud import bigquery

# Load environment variables
dotenv.load_dotenv()
PROJECT_ID = os.getenv("GOOGLE_CLOUD_PROJECT", "project_not_set")
DATASET_ID = os.getenv("BIGQUERY_DATASET", "mcp_bakery")
APP_NAME = os.getenv("APP_NAME", "location-intelligence-copilot")
DEMO_MODE = os.getenv("DEMO_MODE", "false").lower() == "true"
MAX_QUERY_BYTES_BILLED = int(os.getenv("MAX_QUERY_BYTES_BILLED", str(100 * 1024 * 1024)))  # 100 MB
RATE_LIMIT_PER_MIN = int(os.getenv("RATE_LIMIT_PER_MIN", "20"))
ALLOWED_ORIGINS = [
    o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()
]

from root_agent.agent import root_agent
from google.adk.runners import Runner
from google.adk.sessions import InMemorySessionService
from google.genai import types
from memory_bank import PersistentMemoryService

app = FastAPI(title="Location Intelligence AI Copilot")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

# Services
session_service = InMemorySessionService()
memory_service = PersistentMemoryService()

runner = Runner(
    app_name=APP_NAME,
    agent=root_agent,
    session_service=session_service,
    memory_service=memory_service,
)

# Cloud Run HTTP/1.1 request cap is 32 MB; keep uploads safely under 30 MB
ALLOWED_EXTENSIONS = {".csv", ".xlsx", ".json", ".parquet"}
MAX_FILE_SIZE_MB = 30
TABLE_NAME_PATTERN = re.compile(r"^[a-zA-Z_][a-zA-Z0-9_]{0,127}$")

# Lightweight in-memory sliding-window rate limiter per client IP
_rate_buckets: dict[str, list[float]] = defaultdict(list)


def _enforce_rate_limit(request: Request) -> None:
    client_ip = (
        request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        or (request.client.host if request.client else "unknown")
    )
    now = time.time()
    window = [t for t in _rate_buckets[client_ip] if now - t < 60.0]
    if len(window) >= RATE_LIMIT_PER_MIN:
        raise HTTPException(
            status_code=429,
            detail=f"Rate limit exceeded ({RATE_LIMIT_PER_MIN} requests/minute). Please retry shortly.",
        )
    window.append(now)
    _rate_buckets[client_ip] = window


def _require_writable(action: str) -> None:
    if DEMO_MODE:
        raise HTTPException(
            status_code=403,
            detail=f"{action} is disabled in public demo mode to protect shared datasets.",
        )


def _get_bq_client() -> bigquery.Client:
    return bigquery.Client(project=PROJECT_ID)


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    session_id: Optional[str] = None
    user_id: Optional[str] = None


@app.post("/api/chat")
async def chat(req: ChatRequest, request: Request):
    """Streams thoughts and answers from the ADK Agent via SSE with session continuity."""
    _enforce_rate_limit(request)

    user_id = (req.user_id or "dashboard-user").strip()[:64]

    async def event_generator():
        session = None
        try:
            if req.session_id:
                session = await session_service.get_session(
                    app_name=APP_NAME, user_id=user_id, session_id=req.session_id
                )
            if session is None:
                session = await session_service.create_session(
                    app_name=APP_NAME,
                    user_id=user_id,
                    session_id=req.session_id or str(uuid.uuid4()),
                )

            content = types.Content(role="user", parts=[types.Part(text=req.message)])

            async for event in runner.run_async(
                user_id=user_id, session_id=session.id, new_message=content
            ):
                text_parts = []
                if hasattr(event, "content") and event.content and event.content.parts:
                    for part in event.content.parts:
                        if getattr(part, "text", None):
                            text_parts.append(part.text)

                text = "".join(text_parts)
                is_final = bool(
                    hasattr(event, "is_final_response") and event.is_final_response()
                )

                if not text and not is_final:
                    continue

                event_type = "final" if is_final else "token"
                payload = {
                    "type": event_type,
                    "text": text,
                    "is_final": is_final,
                    "session_id": session.id,
                }
                yield f"data: {json.dumps(payload)}\n\n"

            # Persist completed turn to memory bank
            if session:
                try:
                    full_session = await session_service.get_session(
                        app_name=APP_NAME, user_id=user_id, session_id=session.id
                    )
                    if full_session:
                        await memory_service.add_session_to_memory(full_session)
                except Exception as mem_err:
                    print(f"Memory save warning: {mem_err}")

        except Exception as e:
            yield f"data: {json.dumps({'type': 'error', 'text': str(e)})}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@app.get("/api/query/{table}")
async def query_table(table: str, limit: int = 100):
    """Safely previews any valid table in DATASET_ID with a strict BigQuery scan cap."""
    if not TABLE_NAME_PATTERN.match(table):
        raise HTTPException(status_code=400, detail="Invalid table name.")

    safe_limit = max(1, min(limit, 500))

    try:
        bq_client = _get_bq_client()
        table_ref = f"{PROJECT_ID}.{DATASET_ID}.{table}"
        table_obj = bq_client.get_table(table_ref)  # Raises NotFound if table doesn't exist

        # Use BigQuery list_rows (free storage preview, $0 query scan cost)
        rows_iter = bq_client.list_rows(table_obj, max_results=safe_limit)
        fields = [field.name for field in rows_iter.schema]
        rows = [
            {k: (v.isoformat() if hasattr(v, "isoformat") else v) for k, v in dict(row).items()}
            for row in rows_iter
        ]

        return JSONResponse(
            content={
                "table": table_ref,
                "columns": fields,
                "rows": rows,
                "total_rows": table_obj.num_rows,
            }
        )
    except Exception as e:
        status = 404 if "Not found" in str(e) else 500
        raise HTTPException(status_code=status, detail=str(e))


# --- Dataset Upload API ---

@app.post("/api/upload")
async def upload_dataset(
    file: UploadFile = File(...),
    table_name: str = Form(...),
    dataset_id: str = Form(default=None),
    write_mode: str = Form(default="WRITE_TRUNCATE"),
):
    """Upload .csv, .xlsx, .json, or .parquet into BigQuery (locked in DEMO_MODE)."""
    _require_writable("Dataset upload")

    target_dataset = dataset_id or DATASET_ID
    if not TABLE_NAME_PATTERN.match(target_dataset):
        raise HTTPException(status_code=400, detail="Invalid dataset ID.")

    filename = file.filename or ""
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{ext}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
        )

    if not TABLE_NAME_PATTERN.match(table_name):
        raise HTTPException(
            status_code=400,
            detail="Table name must start with a letter/underscore and contain only alphanumeric characters and underscores.",
        )

    valid_modes = {"WRITE_TRUNCATE", "WRITE_APPEND", "WRITE_EMPTY"}
    if write_mode not in valid_modes:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid write mode. Allowed: {', '.join(sorted(valid_modes))}",
        )

    try:
        file_bytes = await file.read()
        file_size_mb = len(file_bytes) / (1024 * 1024)
        if file_size_mb > MAX_FILE_SIZE_MB:
            raise HTTPException(
                status_code=400,
                detail=f"File too large ({file_size_mb:.1f} MB). Maximum allowed: {MAX_FILE_SIZE_MB} MB.",
            )

        buffer = io.BytesIO(file_bytes)
        if ext == ".csv":
            df = pd.read_csv(buffer)
        elif ext == ".xlsx":
            df = pd.read_excel(buffer, engine="openpyxl")
        elif ext == ".json":
            try:
                df = pd.read_json(buffer, orient="records")
            except ValueError:
                buffer.seek(0)
                df = pd.read_json(buffer)
        elif ext == ".parquet":
            df = pd.read_parquet(buffer)
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported format: {ext}")

        if df.empty:
            raise HTTPException(status_code=400, detail="The uploaded file contains no data.")

        df.columns = [
            re.sub(r"[^a-zA-Z0-9_]", "_", str(col).strip()).strip("_") or f"col_{i}"
            for i, col in enumerate(df.columns)
        ]

        bq_client = _get_bq_client()
        table_ref = f"{PROJECT_ID}.{target_dataset}.{table_name}"
        job_config = bigquery.LoadJobConfig(
            write_disposition=getattr(bigquery.WriteDisposition, write_mode),
            autodetect=True,
        )

        job = bq_client.load_table_from_dataframe(df, table_ref, job_config=job_config)
        job.result()

        table_info = bq_client.get_table(table_ref)
        return JSONResponse(
            content={
                "status": "success",
                "message": f"Successfully uploaded to {table_ref}",
                "details": {
                    "table": table_ref,
                    "rows_uploaded": len(df),
                    "columns": list(df.columns),
                    "total_rows_in_table": table_info.num_rows,
                    "total_size_bytes": table_info.num_bytes,
                    "file_name": filename,
                    "file_format": ext,
                },
            }
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Upload failed: {str(e)}")


@app.get("/api/datasets")
async def list_datasets():
    """List all tables in the configured BigQuery dataset."""
    try:
        bq_client = _get_bq_client()
        tables = bq_client.list_tables(f"{PROJECT_ID}.{DATASET_ID}")

        table_list = []
        for table in tables:
            table_info = bq_client.get_table(table.reference)
            table_list.append(
                {
                    "table_id": table.table_id,
                    "full_id": f"{PROJECT_ID}.{DATASET_ID}.{table.table_id}",
                    "num_rows": table_info.num_rows,
                    "num_bytes": table_info.num_bytes,
                    "created": table_info.created.isoformat() if table_info.created else None,
                    "modified": table_info.modified.isoformat() if table_info.modified else None,
                }
            )

        return JSONResponse(
            content={
                "dataset": f"{PROJECT_ID}.{DATASET_ID}",
                "demo_mode": DEMO_MODE,
                "tables": table_list,
            }
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.delete("/api/datasets/{table_name}")
async def delete_table(table_name: str):
    """Delete a table from the BigQuery dataset (disabled in DEMO_MODE)."""
    _require_writable("Table deletion")
    if not TABLE_NAME_PATTERN.match(table_name):
        raise HTTPException(status_code=400, detail="Invalid table name.")

    try:
        bq_client = _get_bq_client()
        table_ref = f"{PROJECT_ID}.{DATASET_ID}.{table_name}"
        bq_client.delete_table(table_ref, not_found_ok=True)
        return JSONResponse(
            content={"status": "success", "message": f"Table {table_ref} deleted successfully."}
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "project": PROJECT_ID,
        "dataset": DATASET_ID,
        "demo_mode": DEMO_MODE,
        "max_query_bytes_billed": MAX_QUERY_BYTES_BILLED,
        "maps_js_api_key": os.getenv("MAPS_JS_API_KEY", ""),
    }


# --- Memory Bank API ---

@app.get("/api/memory")
async def get_memories(limit: int = 100):
    _require_writable("Reading memory")
    return JSONResponse(content={"memories": memory_service.get_all_memories(limit=limit)})


@app.get("/api/memory/stats")
async def get_memory_stats():
    _require_writable("Reading memory")
    return JSONResponse(content=memory_service.get_memory_stats())


@app.get("/api/memory/search")
async def search_memories(q: str = "", limit: int = 20):
    _require_writable("Reading memory")
    if not q:
        return JSONResponse(content={"results": []})
    results = memory_service.search_simple(q, limit=limit)
    return JSONResponse(content={"query": q, "results": results})


@app.delete("/api/memory")
async def clear_memory():
    _require_writable("Clearing memory bank")
    memory_service.clear_all()
    return JSONResponse(content={"status": "success", "message": "Memory bank cleared."})


# Mount static frontend files
FRONTEND_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend")
os.makedirs(FRONTEND_DIR, exist_ok=True)


@app.get("/")
async def serve_root():
    index_path = os.path.join(FRONTEND_DIR, "index.html")
    if os.path.exists(index_path):
        with open(index_path, "r", encoding="utf-8") as f:
            return HTMLResponse(content=f.read())
    return HTMLResponse(content="<h1>Frontend directory is empty. Create frontend/index.html</h1>")


app.mount("/", StaticFiles(directory=FRONTEND_DIR), name="static")

if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "8080"))
    is_local = os.getenv("K_SERVICE") is None  # K_SERVICE is automatically set on Cloud Run
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=is_local)