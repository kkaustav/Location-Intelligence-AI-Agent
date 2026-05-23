# 🗺️ Location Intelligence ADK Agent with MCP

A full-stack Location Intelligence Agent powered by **Google ADK** (Agent Development Kit) with **MCP** (Model Context Protocol) servers for **BigQuery** and **Google Maps**.

Built following the official Google Codelab: [Build a Location Intelligence ADK Agent with MCP servers for BigQuery and Google Maps](https://codelabs.developers.google.com/adk-mcp-bigquery-maps)

## ✨ Features

- **🤖 AI Agent** — Gemini 2.5 Flash powered agent with dual MCP toolsets
- **🗺️ Google Maps MCP** — Real-time global place discovery, competitor analysis, route calculation
- **📊 BigQuery MCP** — Enterprise dataset queries for demographics, pricing, foot traffic, sales
- **🌍 Global Coverage** — Query any location worldwide (Delhi, Tokyo, London, etc.)
- **📤 Dataset Upload** — Upload .csv, .xlsx, .json, .parquet files to BigQuery via web UI
- **🧠 Memory Bank** — Persistent conversation memory that survives server restarts
- **📈 Dynamic Charts** — Auto-generated charts from agent responses (ratings, prices, competitors)
- **🗺️ Interactive Map** — Leaflet.js map with dynamic geocoding for any location

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────┐
│                   Frontend (HTML/CSS/JS)             │
│  ┌─────────┐  ┌─────────┐  ┌──────────┐  ┌───────┐│
│  │  Chat UI │  │  Map    │  │  Charts  │  │Upload ││
│  └────┬────┘  └────┬────┘  └────┬─────┘  └───┬───┘│
└───────┼────────────┼────────────┼─────────────┼────┘
        │            │            │             │
┌───────┴────────────┴────────────┴─────────────┴────┐
│                FastAPI Backend (main.py)             │
│  ┌──────────┐  ┌────────────┐  ┌─────────────────┐ │
│  │ ADK Agent │  │Memory Bank │  │ Upload API      │ │
│  │ (Runner)  │  │(Persistent)│  │ (pandas + BQ)   │ │
│  └─────┬────┘  └────────────┘  └─────────────────┘ │
└────────┼───────────────────────────────────────────-┘
         │
┌────────┴────────────────────────────────────────────┐
│              MCP Servers (Streamable HTTP)            │
│  ┌──────────────────┐  ┌──────────────────────────┐ │
│  │ Google Maps MCP   │  │ BigQuery MCP             │ │
│  │ (Places, Routes)  │  │ (SQL Queries, Schema)    │ │
│  └──────────────────┘  └──────────────────────────┘ │
└─────────────────────────────────────────────────────┘
```

## 📁 Project Structure

```
mcp-map-agent/
├── main.py                # FastAPI server with all API endpoints
├── memory_bank.py         # Persistent file-based memory service
├── requirements.txt       # Python dependencies
├── .env                   # API keys (not committed)
├── .env.example           # Template for required env vars
├── .gitignore
├── root_agent/
│   ├── __init__.py
│   ├── agent.py           # ADK LlmAgent configuration & instructions
│   └── tools.py           # MCP Toolset connections (Maps + BigQuery)
└── frontend/
    ├── index.html          # Main dashboard HTML
    ├── index.css           # Premium dark theme styles
    └── app.js              # Chat, map, chart, upload logic
```

## 🚀 Setup

### Prerequisites

- Python 3.11+
- Google Cloud project with BigQuery and Maps APIs enabled
- `gcloud` CLI configured with Application Default Credentials

### 1. Clone & Install

```bash
git clone https://github.com/kkaustav/New_MCP_Bakery_Agent.git
cd New_MCP_Bakery_Agent

python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 2. Configure Environment

```bash
cp .env.example .env
# Edit .env with your values:
# GOOGLE_GENAI_USE_VERTEXAI=1
# GOOGLE_CLOUD_PROJECT=your-project-id
# GOOGLE_CLOUD_LOCATION=us-central1
# MAPS_API_KEY=your-maps-api-key
```

### 3. Authenticate GCP

```bash
gcloud auth application-default login
gcloud config set project your-project-id
```

### 4. Run

```bash
python main.py
# Open http://localhost:8080
```

## 📡 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/chat` | Chat with the ADK agent (SSE stream) |
| GET | `/api/query/{table}` | Direct BigQuery table query |
| POST | `/api/upload` | Upload dataset file to BigQuery |
| GET | `/api/datasets` | List BigQuery tables |
| DELETE | `/api/datasets/{table}` | Delete a BigQuery table |
| GET | `/api/memory` | View stored memories |
| GET | `/api/memory/stats` | Memory bank statistics |
| GET | `/api/memory/search?q=...` | Search memories by keyword |
| DELETE | `/api/memory` | Clear all memories |
| GET | `/health` | Health check |

## 🧠 Memory Bank

The agent uses a **persistent file-based memory service** that:
- Saves all conversation turns to `.memory_bank/conversations.json`
- Survives server restarts
- Enables the agent to recall past queries and context
- Supports keyword-based search across all stored conversations

## 📤 Dataset Upload

Upload datasets directly from the web UI:
- **Supported formats:** .csv, .xlsx, .json, .parquet
- **Max file size:** 50 MB
- **Write modes:** Replace, Append, Only-if-Empty
- Auto-generates table name from filename
- Auto-detects schema via pandas

## License

Apache 2.0
