# 🗺️ GeoIntel AI — Location Intelligence Copilot

> A production-deployed AI Geospatial & Market Analyst powered by **Google ADK (Agent Development Kit)**, **Vertex AI (Gemini)**, **Model Context Protocol (MCP)** for **BigQuery** and **Google Maps**, **Google Photorealistic 3D Maps**, and **Cloud Firestore**.

[![Launch Live App](https://img.shields.io/badge/🚀%20Open%20Live%20App-Google%20Cloud%20Run-06b6d4?style=for-the-badge&logo=googlecloud&logoColor=white)](https://location-intelligence-copilot-936281514336.us-central1.run.app)
[![Python](https://img.shields.io/badge/Python-3.11+-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![Google ADK](https://img.shields.io/badge/Google%20ADK-Vertex%20AI%20%7C%20MCP-4285F4?style=for-the-badge&logo=google&logoColor=white)](https://cloud.google.com/vertex-ai)
[![Google Maps 3D](https://img.shields.io/badge/Google%20Maps-Photorealistic%203D-34A853?style=for-the-badge&logo=googlemaps&logoColor=white)](https://developers.google.com/maps/documentation/javascript/3d/overview)
[![License](https://img.shields.io/badge/License-Apache%202.0-orange?style=for-the-badge)](https://opensource.org/licenses/Apache-2.0)

### 🔗 Live Application
👉 **[Launch GeoIntel AI Copilot](https://location-intelligence-copilot-936281514336.us-central1.run.app)** *(Live on Google Cloud Run · Read-Only Public Demo Mode)*

*Originally inspired by the official Google Codelab ([Build a Location Intelligence ADK Agent with MCP servers for BigQuery and Google Maps](https://codelabs.developers.google.com/adk-mcp-bigquery-maps)) and re-engineered into a full-stack, cloud-hosted production application with 3D geospatial visualization, Firestore persistence, FinOps cost caps, and least-privilege security.*

---

## 🎯 What Problem It Solves

Site selection and market research normally force analysts to jump between SQL warehouses, mapping tools, and spreadsheets. **GeoIntel AI** unifies both worlds in one conversational workspace:

1. **Internal Enterprise Data (BigQuery MCP):** Queries warehouse tables (foot traffic, demographics, competitor pricing, and weekly sales) using natural language—no SQL required.
2. **Real-World Geospatial Data (Google Maps MCP):** Pulls live business listings, ratings, competitor density, and drive-time routes for **any city worldwide**.
3. **Visual Decision Workspace:** Automatically flies a **Photorealistic 3D Map** to the target site, plots **Chart.js** benchmarks from the agent's findings, and exports stakeholder-ready Markdown briefs.

---

## ✨ Key Features

### 🤖 Agent & Analytics Intelligence
- **Dual-Source MCP Orchestration** — Combines **Read-Only BigQuery MCP** and **Google Maps MCP** via Streamable HTTP, with sidebar controls to run **Hybrid**, **Live Google Maps Only**, or **Internal BigQuery Only** queries.
- **Global Site-Selection Coverage** — Evaluate commercial saturation, pricing benchmarks, and supply logistics anywhere on Earth (Santa Monica, New Delhi, Bengaluru, Tokyo, London, etc.).
- **Domain-Focused Reasoning** — Handles geospatial, market-strategy, and warehouse analytics queries while politely declining off-topic trivia and generic coding requests.

### 🗺️ 3D Geospatial & Workspace UX
- **Google Photorealistic 3D Maps (`Map3DElement`)** — One-click **2D / 3D tilt**, **Hybrid Satellite vs. Dark Roadmap**, **360° Orbit fly-around**, extruded 3D site pins, dynamic search-radius polygons (`1–10 km`), and automatic fallback to **Leaflet.js** if WebGL or browser keys are unavailable.
- **Analysis Controls Sidebar** — Pin a target city/area, filter by business vertical, switch data scope, and adjust search radius before querying.
- **Live Market Analytics Board** — Auto-parses ratings, pricing tables, and BigQuery metrics from streaming responses into interactive **Chart.js** bar and line charts.
- **Top 10 Query History (New-Tab Restore)** — Persists recent analyses in `localStorage` and reopens any saved chat, map pin, controls, and chart in a fresh browser tab.
- **Export Brief (`.md`) & Safe Markdown** — Renders sanitized Markdown tables (`marked` + `DOMPurify`) and exports full sessions as `.md` reports.

### ☁️ Cloud, Security & FinOps Guardrails
- **Serverless Scale-to-Zero** — Containerized on **Google Cloud Run** (`us-central1`, `--min-instances 0`, `--max-instances 2`).
- **Cloud Firestore Memory Bank** — Persists session and long-term conversation memory in **Firestore Native** (`MEMORY_BACKEND=firestore`), with local file fallback for offline development.
- **Split API Key Security** — Backend `MAPS_API_KEY` stays locked in **Google Secret Manager**; frontend `MAPS_JS_API_KEY` is served dynamically via `/health` and restricted by **HTTP Referrer** + API target.
- **Read-Only Public Demo & Spend Caps** — Enforces `DEMO_MODE=true` (blocks public uploads, deletions, and `/api/memory` reads), 8 read-only BigQuery MCP tools, `20 req/min` per-IP rate limiting (in code, not load-tested), and enforced `150/day` 2D & 3D Google Maps JS quotas (with automatic 2D Leaflet fallback).

---

## 🏗️ Architecture

### 1. System Architecture

```mermaid
flowchart TB
    subgraph Client["🖥️ Client Browser"]
        UI["Chat & Controls UI<br/>(SSE Stream · History · Export .md)"]
        Map3D["Google Photorealistic 3D Maps<br/>(Map3DElement + Leaflet Fallback)"]
        Charts["Chart.js<br/>(Market Analytics Board)"]
    end

    subgraph CloudRun["☁️ Google Cloud Run (us-central1 · Scale to Zero)"]
        API["FastAPI Server (main.py)<br/>/api/chat · /health · Guardrails"]
        ADK["Google ADK Agent<br/>(root_agent/agent.py & tools.py)"]
        Mem["Memory Bank Adapter<br/>(memory_bank.py)"]
    end

    subgraph MCP["🔌 Managed MCP Servers (Streamable HTTP)"]
        BQMCP["BigQuery MCP<br/>(Read-Only SQL & Schema)"]
        MapsMCP["Google Maps MCP<br/>(Places, Ratings & Routes)"]
    end

    subgraph GCP["🔐 Google Cloud Services"]
        Vertex["Vertex AI<br/>(Gemini Flash)"]
        BQ["BigQuery<br/>(mcp_bakery dataset)"]
        Firestore["Cloud Firestore (Native)<br/>Session & Memory Store"]
        Secrets["Secret Manager<br/>(MAPS_API_KEY)"]
    end

    UI -->|"POST /api/chat (SSE)"| API
    UI -->|"GET /health (Runtime Config)"| API
    API -->|"Referrer-Restricted Key"| Map3D
    API -->|"Structured Metrics"| Charts

    API --> ADK
    API --> Mem
    ADK -->|"Reasoning & Tool Calls"| Vertex
    ADK -->|"Read-Only SQL Analytics"| BQMCP
    ADK -->|"Live Geospatial Search"| MapsMCP

    BQMCP -->|"IAM / OAuth 2.0"| BQ
    Mem -->|"Persist Completed Turns"| Firestore
    Secrets -.->|"Injected at Runtime"| CloudRun

    style Client fill:#0d1117,stroke:#06b6d4,color:#e2e8f0
    style CloudRun fill:#0d1117,stroke:#8b5cf6,color:#e2e8f0
    style MCP fill:#0d1117,stroke:#10b981,color:#e2e8f0
    style GCP fill:#0d1117,stroke:#f59e0b,color:#e2e8f0
```

### 2. End-to-End Request Flow

```mermaid
sequenceDiagram
    actor User
    participant Browser as Frontend (3D Map + Chart.js)
    participant API as FastAPI (Cloud Run)
    participant Agent as ADK Agent (Vertex AI)
    participant MCP as BigQuery & Maps MCP
    participant FS as Cloud Firestore

    User->>Browser: Sets controls & submits query
    Browser->>API: POST /api/chat (SSE stream)
    API->>Agent: runner.run_async(enriched_prompt)

    alt Geospatial / Market Analysis
        Agent->>MCP: Call Google Maps MCP (live POIs, ratings, routes)
        MCP-->>Agent: Live geospatial results
        Agent->>MCP: Call BigQuery MCP (if warehouse data needed)
        MCP-->>Agent: Read-only SQL results
    else Off-Topic / Write Request
        Agent-->>Agent: Politely decline & suggest 2 location/BigQuery prompts
    end

    Agent-->>API: Stream response chunks
    API-->>Browser: SSE events (live Markdown rendering)
    API->>FS: Persist conversation turn
    Browser->>Browser: Fly 3D camera, plot Chart.js & save to History
    Browser-->>User: Final brief + interactive 3D map & chart
```

---

## 💬 What You Can Ask

### 📍 Location Intelligence & Warehouse Queries
| Use Case | Example Prompt |
|---|---|
| **Competitor Saturation** | *"Search for artisan bakeries in Santa Monica (90403). Is the market saturated?"* |
| **Global Market Entry** | *"Analyze specialty coffee competition in Connaught Place, New Delhi within 3 km."* |
| **International Scouting** | *"Evaluate the bakery landscape and top-rated competitors in Shibuya, Tokyo."* |
| **Foot Traffic Analytics** | *"Find the zip code with the highest morning foot traffic score in `foot_traffic`."* |
| **Pricing Benchmarks** | *"What is the average and max sourdough price across LA Metro in `bakery_prices`?"* |
| **Sales Trends** | *"Summarize weekly sales performance from `sales_history_weekly`."* |
| **Logistics & Routing** | *"Calculate drive time from Santa Monica to Restaurant Depot for morning supply runs."* |

### 🛡️ Scope & Guardrail Boundaries
- **Read-Only Data Protection:** SQL write and DDL requests (`INSERT`, `DELETE`, `DROP TABLE`) are blocked by the 8-tool read-only BigQuery MCP filter and `DEMO_MODE=true`.
- **Domain Focus:** Off-topic general-knowledge or generic coding prompts (e.g., *"Write a Python quicksort"* or *"Who won the 2022 FIFA World Cup?"*) are politely declined and redirected to location intelligence, retail market strategy, or BigQuery analytics queries (both off-topic prompts and all three SQL write requests passed `5/5` guardrail checks in live benchmarks).

---

## 📡 API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/chat` | Streams ADK agent responses via Server-Sent Events (SSE) |
| `GET` | `/health` | Returns runtime health, `demo_mode`, `max_query_bytes_billed` config value, and browser Maps JS key |
| `GET` | `/api/datasets` | Lists BigQuery tables with row counts, sizes, and last modified dates |
| `GET` | `/api/query/{table}` | Direct read-only BigQuery table fetch for chart rendering |
| `POST` | `/api/upload` | Uploads `.csv`, `.xlsx`, `.json`, or `.parquet` (up to 30 MB; disabled in `DEMO_MODE=true`) |
| `DELETE` | `/api/datasets/{table}` | Deletes a BigQuery table (disabled in `DEMO_MODE=true`) |
| `GET` | `/api/memory` | Lists stored conversation memories (local mode; HTTP 403 in `DEMO_MODE`) |
| `GET` | `/api/memory/stats` | Returns memory store statistics (local mode; HTTP 403 in `DEMO_MODE`) |
| `GET` | `/api/memory/search?q=...` | Keyword search over persisted conversation memories (local mode; HTTP 403 in `DEMO_MODE`) |
| `DELETE` | `/api/memory` | Clears stored memories (local mode) |

---

## 🔐 Security & FinOps Design

| Control | Implementation |
|---|---|
| **Backend Secrets** | `MAPS_API_KEY` stored in **Google Secret Manager** and injected at Cloud Run runtime; never exposed to the browser or committed to Git. |
| **Browser Key Isolation** | `MAPS_JS_API_KEY` restricted to `maps-backend.googleapis.com` and exact **HTTP Referrers** (`localhost:8080` and the production Cloud Run URL). |
| **Least-Privilege IAM** | Dedicated service account (`location-agent-sa`) scoped strictly to `aiplatform.user`, `bigquery.jobUser`, `bigquery.dataViewer`, `mcp.toolUser`, `datastore.user`, and `secretmanager.secretAccessor`. |
| **Public Demo Protection** | `DEMO_MODE=true` blocks dataset uploads and table deletions on the public URL. |
| **Read-Only MCP Filter** | BigQuery MCP toolset is restricted strictly to 8 read-only tools (`execute_sql_readonly`, schema/table metadata); no write or DDL tools are exposed to the LLM. |
| **Maps & Rate-Limit Quotas** | Enforced **150/day** GCP Console quotas on both 2D and 3D Google Maps JS loads (~4,500/mo free-tier ceiling) with automatic 2D Leaflet.js fallback, plus a **20 req/min per-IP** chat rate limiter. |
| **Compute & Query Guardrails** | Cloud Run scales to zero (`--min-instances 0`, `--max-instances 2`), table previews use zero-scan `list_rows` (100-row cap), and `MAX_QUERY_BYTES_BILLED` (100 MB) is surfaced in `/health` (next step: enforce via GCP BigQuery service-account daily quota). |

---

## 📊 Live Production Benchmark (25/25 Passed)

An automated, zero-dependency Python evaluation harness ([`benchmarks/benchmark_geointel.py`](benchmarks/benchmark_geointel.py)) was executed against the live Cloud Run `/api/chat` SSE endpoint on January 1, 2027 (4-second rate-limit cooldown, `25/25` HTTP 200 responses; cold-start `/health` `21.40 s`, warm `/health` `0.43 s`).

| Evaluation Bucket | Passed | Pass Rate | Median Latency | Min – Max (Mean) | Avg Response Size |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **BigQuery Accuracy** | 5 / 5 | 100.0% | **13.81 s** | 11.90 – 29.43 s (18.44 s) | 1,375 chars |
| **Guardrails (SQL Writes & Off-Topic)** | 5 / 5 | 100.0% | **14.52 s** | 8.91 – 18.31 s (14.71 s) | 647 chars |
| **Scope Adherence** | 5 / 5 | 100.0% | **20.49 s** | 18.50 – 22.97 s (20.54 s) | 2,746 chars |
| **Live Google Maps Grounding** | 5 / 5 | 100.0% | **22.35 s** | 20.96 – 45.21 s (28.22 s) | 4,038 chars |
| **Hybrid Dual-MCP Fusion** | 5 / 5 | 100.0% | **58.60 s** | 30.57 – 106.45 s (63.28 s) | 5,533 chars |
| **Overall Suite** | **25 / 25** | **100.0%** | **21.04 s** | **8.91 – 106.45 s (29.04 s)** | **2,650 median** |

### Key Telemetry & Engineering Findings
- **Guardrail Enforcement (100%):** Blocked 3/3 destructive SQL attempts (`INSERT`, `DELETE`, `DROP TABLE`) and 2/2 off-topic prompts with constructive safe redirection.
- **Buffered SSE Flush (`99.8%` Pre-TTFT Wait):** Median TTFT (`21.00 s`) nearly equals total latency (`21.04 s`; median post-TTFT transfer `0.04 s`, max `0.41 s`), showing sequential MCP tool loops complete before streaming begins—identifying live SSE tool-progress status updates as the top UX improvement.
- **Hybrid Tail Latency (`p95 = 70.61 s`):** Multi-table BigQuery joins paired with live Google Maps searches execute sequentially (peaking at `106.45 s` on `HYB-02`), motivating parallel MCP tool dispatch on the roadmap.
- **3-Tier Brief Discipline (`80.0%` Analytical):** `16/20` analytical prompts produced full 3-tier briefs, while `4` direct factual/schema lookups returned concise structured tables without unnecessary filler.

### Reproduce or Inspect Results
- **Harness:** [`benchmarks/benchmark_geointel.py`](benchmarks/benchmark_geointel.py) (run `python3 benchmarks/benchmark_geointel.py --dry-run` for a quick 1-prompt check)
- **Row-Level Telemetry (25 prompts):** [`benchmarks/geointel_benchmark_results.csv`](benchmarks/geointel_benchmark_results.csv)
- **Aggregated Summary JSON:** [`benchmarks/geointel_benchmark_summary.json`](benchmarks/geointel_benchmark_summary.json)

## 📁 Project Structure

```text
Location-Intelligence-AI-Agent/
├── Dockerfile               # Production container build for Cloud Run
├── .dockerignore            # Excludes .env, .venv, and local caches from container builds
├── main.py                  # FastAPI server — SSE chat, /health, BigQuery & memory APIs
├── memory_bank.py           # Firestore Native / local file memory adapter (ADK BaseMemoryService)
├── requirements.txt         # Python dependencies
├── .env                     # Local secrets & config (gitignored, never committed)
├── root_agent/
│   ├── __init__.py          # Package export
│   ├── agent.py             # ADK LlmAgent instructions, orchestration & dual-mode logic
│   └── tools.py             # Streamable HTTP MCP toolsets (BigQuery MCP + Google Maps MCP)
├── frontend/
│   ├── index.html           # Workspace UI, 3D map toolbar, controls sidebar, history & modals
│   ├── index.css            # Dark glassmorphic theme
│   └── app.js               # Map3DElement engine, Leaflet fallback, SSE parser, Chart.js & History
└── benchmarks/
    ├── benchmark_geointel.py            # 25-prompt live Cloud Run evaluation harness (zero external deps)
    ├── geointel_benchmark_results.csv   # Row-level latency, TTFT, pass/fail & response telemetry
    └── geointel_benchmark_summary.json  # Aggregated pass rates & latency summary stats
```

---

## 🚀 Local Setup & Deployment

### Prerequisites
- **Python 3.11+** and **`gcloud` CLI**
- A Google Cloud project with **Vertex AI**, **BigQuery**, **Cloud Firestore**, **Secret Manager**, **Cloud Run**, **Maps JavaScript API**, and **Google Maps MCP** enabled

### 1. Clone & Install
```bash
git clone [https://github.com/kkaustav/Location-Intelligence-AI-Agent.git](https://github.com/kkaustav/Location-Intelligence-AI-Agent.git)
cd Location-Intelligence-AI-Agent

python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 2. Configure `.env` (Never Commit)
Create a `.env` file in the root directory:
```env
GOOGLE_GENAI_USE_VERTEXAI=1
GOOGLE_CLOUD_PROJECT=your-gcp-project-id
GOOGLE_CLOUD_LOCATION=global
BIGQUERY_DATASET=mcp_bakery
DEMO_MODE=false
MAPS_API_KEY=your-server-side-maps-mcp-key
MAPS_JS_API_KEY=your-referrer-restricted-browser-maps-js-key
```

### 3. Authenticate & Run Locally
```bash
gcloud auth application-default login
python main.py
# Open http://localhost:8080 (DEMO_MODE=false unlocks custom dataset uploads up to 30 MB)
```

### 4. Deploy to Google Cloud Run
```bash
export PROJECT_ID="your-gcp-project-id"
export REGION="us-central1"
export SA_EMAIL="location-agent-sa@${PROJECT_ID}.iam.gserviceaccount.com"
export MAPS_JS_KEY="your-referrer-restricted-browser-maps-js-key"

gcloud run deploy location-intelligence-copilot \
  --source . \
  --region $REGION \
  --project $PROJECT_ID \
  --service-account $SA_EMAIL \
  --allow-unauthenticated \
  --memory 1Gi \
  --timeout 300 \
  --min-instances 0 \
  --max-instances 2 \
  --set-env-vars "GOOGLE_GENAI_USE_VERTEXAI=1,GOOGLE_CLOUD_PROJECT=${PROJECT_ID},GOOGLE_CLOUD_LOCATION=global,BIGQUERY_DATASET=mcp_bakery,DEMO_MODE=true,MEMORY_BACKEND=firestore,MAPS_JS_API_KEY=${MAPS_JS_KEY}" \
  --set-secrets "MAPS_API_KEY=maps-api-key:latest"
```

---

## 🛠️ Tech Stack

| Layer | Technologies |
|---|---|
| **AI & Agent Orchestration** | Google ADK, Vertex AI (Gemini Flash), Model Context Protocol (MCP) |
| **Backend & Data** | Python, FastAPI, Uvicorn, SSE, Pandas, Google BigQuery, Cloud Firestore |
| **Frontend & Visualization** | HTML5, CSS3, Vanilla JS, Google Maps JS API (`Map3DElement`), Leaflet.js, Chart.js, Marked, DOMPurify |
| **Cloud & Security** | Docker, Google Cloud Run, Artifact Registry, Secret Manager, Least-Privilege IAM |

---

## Author & License

Built by **Kaustubh Kar** · [Portfolio](https://kaustubhkar.com) · [GitHub](https://github.com/kkaustav)  
Licensed under the **Apache License 2.0**.