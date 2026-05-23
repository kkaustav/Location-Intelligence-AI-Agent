# main.py
import os
import io
import json
import httpx
import dotenv
import google.auth
import pandas as pd
from fastapi import FastAPI, HTTPException, Request, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse, StreamingResponse, JSONResponse
from pydantic import BaseModel
from google.cloud import bigquery

# Load environment variables
dotenv.load_dotenv()
PROJECT_ID = os.getenv('GOOGLE_CLOUD_PROJECT', 'project_not_set')
DATASET_ID = os.getenv('BIGQUERY_DATASET', 'mcp_bakery')

from root_agent.agent import root_agent
from google.adk.runners import Runner
from google.adk.sessions import InMemorySessionService
from google.genai import types
from memory_bank import PersistentMemoryService

app = FastAPI(title="Location Intelligence ADK Dashboard")

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Services - using PersistentMemoryService for memory that survives restarts
session_service = InMemorySessionService()
memory_service = PersistentMemoryService()

runner = Runner(
    app_name="bakery-dashboard",
    agent=root_agent,
    session_service=session_service,
    memory_service=memory_service,
)

ALLOWED_EXTENSIONS = {'.csv', '.xlsx', '.json', '.parquet'}
MAX_FILE_SIZE_MB = 50

class ChatRequest(BaseModel):
    message: str

@app.post("/api/chat")
async def chat(req: ChatRequest):
    """Streams thoughts and answers from the ADK Agent via SSE."""
    async def event_generator():
        session = None
        try:
            session = await session_service.create_session(
                app_name="bakery-dashboard", user_id="dashboard-user"
            )
            content = types.Content(role="user", parts=[types.Part(text=req.message)])
            
            async for event in runner.run_async(
                user_id="dashboard-user", session_id=session.id, new_message=content
            ):
                text = ""
                if hasattr(event, 'content') and event.content and event.content.parts:
                    text = event.content.parts[0].text or ""
                
                is_final = False
                if hasattr(event, 'is_final_response') and event.is_final_response():
                    is_final = True
                
                event_type = "token"
                if is_final:
                    event_type = "final"
                
                yield f"data: {json.dumps({'type': event_type, 'text': text, 'is_final': is_final})}\n\n"
            
            # After streaming completes, persist session to memory bank
            if session:
                try:
                    full_session = await session_service.get_session(
                        app_name="bakery-dashboard",
                        user_id="dashboard-user",
                        session_id=session.id
                    )
                    if full_session:
                        await memory_service.add_session_to_memory(full_session)
                except Exception as mem_err:
                    print(f"Memory save warning: {mem_err}")
                    
        except Exception as e:
            yield f"data: {json.dumps({'type': 'error', 'text': str(e)})}\n\n"
            
    return StreamingResponse(event_generator(), media_type="text/event-stream")

@app.get("/api/query/{table}")
async def query_table(table: str):
    """Directly queries BigQuery using GCP OAuth REST to fetch dashboard data."""
    if table not in ["demographics", "bakery_prices", "sales_history_weekly", "foot_traffic"]:
        raise HTTPException(status_code=400, detail="Invalid table requested")
        
    try:
        credentials, project_id = google.auth.default(
            scopes=["https://www.googleapis.com/auth/bigquery"]
        )
        credentials.refresh(google.auth.transport.requests.Request())
        oauth_token = credentials.token
        
        headers = {
            "Authorization": f"Bearer {oauth_token}",
            "Content-Type": "application/json"
        }
        
        query = f"SELECT * FROM `{project_id}.mcp_bakery.{table}` LIMIT 100"
        payload = {
            "query": query,
            "useLegacySql": False
        }
        
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(
                f"https://bigquery.googleapis.com/bigquery/v2/projects/{project_id}/queries",
                headers=headers,
                json=payload
            )
            
        data = resp.json()
        if "rows" not in data:
            return JSONResponse(content={"columns": [], "rows": []})
            
        # Parse fields & rows
        fields = [f["name"] for f in data["schema"]["fields"]]
        rows = []
        for r in data["rows"]:
            row_vals = [val["v"] for val in r["f"]]
            rows.append(dict(zip(fields, row_vals)))
            
        return JSONResponse(content={"columns": fields, "rows": rows})
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# --- Dataset Upload API ---

@app.post("/api/upload")
async def upload_dataset(
    file: UploadFile = File(...),
    table_name: str = Form(...),
    dataset_id: str = Form(default=None),
    write_mode: str = Form(default="WRITE_TRUNCATE"),
):
    """
    Upload a dataset file (.csv, .xlsx, .json, .parquet) to BigQuery.
    
    - file: The uploaded file
    - table_name: Name for the BigQuery table
    - dataset_id: BigQuery dataset ID (defaults to mcp_bakery)
    - write_mode: WRITE_TRUNCATE (replace), WRITE_APPEND (add rows), WRITE_EMPTY (fail if exists)
    """
    target_dataset = dataset_id or DATASET_ID
    
    # Validate file extension
    filename = file.filename or ""
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400, 
            detail=f"Unsupported file format '{ext}'. Allowed: {', '.join(ALLOWED_EXTENSIONS)}"
        )
    
    # Validate table name (alphanumeric + underscores only)
    import re
    if not re.match(r'^[a-zA-Z_][a-zA-Z0-9_]*$', table_name):
        raise HTTPException(
            status_code=400,
            detail="Table name must start with a letter/underscore and contain only alphanumeric characters and underscores."
        )
    
    # Validate write mode
    valid_modes = {"WRITE_TRUNCATE", "WRITE_APPEND", "WRITE_EMPTY"}
    if write_mode not in valid_modes:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid write mode. Allowed: {', '.join(valid_modes)}"
        )
    
    try:
        # Read file content
        file_bytes = await file.read()
        file_size_mb = len(file_bytes) / (1024 * 1024)
        
        if file_size_mb > MAX_FILE_SIZE_MB:
            raise HTTPException(
                status_code=400,
                detail=f"File too large ({file_size_mb:.1f} MB). Maximum allowed: {MAX_FILE_SIZE_MB} MB."
            )
        
        # Parse file into pandas DataFrame
        buffer = io.BytesIO(file_bytes)
        
        if ext == '.csv':
            df = pd.read_csv(buffer)
        elif ext == '.xlsx':
            df = pd.read_excel(buffer, engine='openpyxl')
        elif ext == '.json':
            # Try records format first, then default
            try:
                df = pd.read_json(buffer, orient='records')
            except ValueError:
                buffer.seek(0)
                df = pd.read_json(buffer)
        elif ext == '.parquet':
            df = pd.read_parquet(buffer)
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported format: {ext}")
        
        if df.empty:
            raise HTTPException(status_code=400, detail="The uploaded file contains no data.")
        
        # Clean column names for BigQuery compatibility
        df.columns = [
            re.sub(r'[^a-zA-Z0-9_]', '_', col.strip()).strip('_') 
            for col in df.columns
        ]
        
        # Upload to BigQuery
        bq_client = bigquery.Client(project=PROJECT_ID)
        
        table_ref = f"{PROJECT_ID}.{target_dataset}.{table_name}"
        
        job_config = bigquery.LoadJobConfig(
            write_disposition=getattr(bigquery.WriteDisposition, write_mode),
            autodetect=True,
        )
        
        job = bq_client.load_table_from_dataframe(df, table_ref, job_config=job_config)
        job.result()  # Wait for completion
        
        # Get final table info
        table_info = bq_client.get_table(table_ref)
        
        return JSONResponse(content={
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
            }
        })
        
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Upload failed: {str(e)}")


@app.get("/api/datasets")
async def list_datasets():
    """List all tables in the configured BigQuery dataset."""
    try:
        bq_client = bigquery.Client(project=PROJECT_ID)
        tables = bq_client.list_tables(f"{PROJECT_ID}.{DATASET_ID}")
        
        table_list = []
        for table in tables:
            table_info = bq_client.get_table(table.reference)
            table_list.append({
                "table_id": table.table_id,
                "full_id": f"{PROJECT_ID}.{DATASET_ID}.{table.table_id}",
                "num_rows": table_info.num_rows,
                "num_bytes": table_info.num_bytes,
                "created": table_info.created.isoformat() if table_info.created else None,
                "modified": table_info.modified.isoformat() if table_info.modified else None,
            })
        
        return JSONResponse(content={
            "dataset": f"{PROJECT_ID}.{DATASET_ID}",
            "tables": table_list
        })
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.delete("/api/datasets/{table_name}")
async def delete_table(table_name: str):
    """Delete a table from the BigQuery dataset."""
    try:
        bq_client = bigquery.Client(project=PROJECT_ID)
        table_ref = f"{PROJECT_ID}.{DATASET_ID}.{table_name}"
        bq_client.delete_table(table_ref, not_found_ok=True)
        return JSONResponse(content={
            "status": "success",
            "message": f"Table {table_ref} deleted successfully."
        })
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/health")
async def health():
    return {"status": "ok", "project": PROJECT_ID}


# --- Memory Bank API ---

@app.get("/api/memory")
async def get_memories(limit: int = 100):
    """Get all stored memories."""
    return JSONResponse(content={
        "memories": memory_service.get_all_memories(limit=limit)
    })

@app.get("/api/memory/stats")
async def get_memory_stats():
    """Get memory bank statistics."""
    return JSONResponse(content=memory_service.get_memory_stats())

@app.get("/api/memory/search")
async def search_memories(q: str = "", limit: int = 20):
    """Search memories by keyword."""
    if not q:
        return JSONResponse(content={"results": []})
    results = memory_service.search_simple(q, limit=limit)
    return JSONResponse(content={"query": q, "results": results})

@app.delete("/api/memory")
async def clear_memory():
    """Clear all memories."""
    memory_service.clear_all()
    return JSONResponse(content={"status": "success", "message": "Memory bank cleared."})

# Mount static frontend files
FRONTEND_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend")
os.makedirs(FRONTEND_DIR, exist_ok=True)

@app.get("/")
async def serve_root():
    index_path = os.path.join(FRONTEND_DIR, "index.html")
    if os.path.exists(index_path):
        return HTMLResponse(content=open(index_path).read())
    return HTMLResponse(content="<h1>Frontend directory is empty. Create frontend/index.html</h1>")

app.mount("/", StaticFiles(directory=FRONTEND_DIR), name="static")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8080, reload=True)
