# 🗺️ Location Intelligence ADK Agent with MCP

> A full-stack AI Strategic Analyst powered by **Google ADK** (Agent Development Kit) with **MCP** (Model Context Protocol) servers for **BigQuery** and **Google Maps** — enabling SQL-free natural language querying over geospatial and enterprise datasets with global coverage and general-purpose intelligence.

![Python](https://img.shields.io/badge/Python-3.12-blue?logo=python) ![Google ADK](https://img.shields.io/badge/Google%20ADK-1.x-4285F4?logo=google) ![Gemini](https://img.shields.io/badge/Gemini-2.5%20Flash-purple?logo=google) ![BigQuery](https://img.shields.io/badge/BigQuery-MCP-orange?logo=googlebigquery) ![Maps](https://img.shields.io/badge/Google%20Maps-MCP-green?logo=googlemaps) ![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688?logo=fastapi)

Built following the official Google Codelab: [Build a Location Intelligence ADK Agent with MCP servers for BigQuery and Google Maps](https://codelabs.developers.google.com/adk-mcp-bigquery-maps)

---

## ✨ Features

### 🤖 AI Agent Capabilities
- **🗺️ Location Intelligence** — Analyze any location worldwide for business expansion, competitor density, foot traffic, and pricing
- **💬 General Knowledge** — Answer any general question (people, history, science, tech, current affairs) directly and authoritatively
- **🌍 Global Coverage** — Query any city on Earth (Delhi, Tokyo, London, São Paulo, etc.) via live Google Maps MCP
- **📊 Enterprise Analytics** — SQL-free querying of BigQuery datasets for LA Metro demographics, pricing, and sales history

### 🛠️ Platform Features
- **📤 Multi-Format Dataset Upload** — Upload `.csv`, `.xlsx`, `.json`, `.parquet` files to BigQuery directly from the web UI
- **🧠 Persistent Memory Bank** — Conversation memory that survives server restarts, with keyword search
- **📈 Dynamic Charts** — Auto-generated Chart.js visualizations from agent responses (ratings, prices, competitors)
- **🗺️ Interactive Map** — Leaflet.js dark-theme map with dynamic geocoding, markers, and route visualization
- **🎨 Glassmorphic UI** — Premium dark-mode dashboard with real-time SSE streaming chat

---

## 🏗️ Architecture

### System Diagram

```mermaid
graph TB
    subgraph Frontend["🖥️ Frontend (HTML / CSS / JS)"]
        Chat["💬 Chat UI<br/>(SSE Streaming)"]
        Map["🗺️ Leaflet.js Map<br/>(Dynamic Geocoding)"]
        Charts["📈 Chart.js<br/>(Auto-generated)"]
        Upload["📤 Dataset Upload<br/>(.csv .xlsx .json .parquet)"]
        Tables["📋 Table Viewer<br/>(BigQuery Explorer)"]
    end

    subgraph Backend["⚙️ FastAPI Backend (main.py)"]
        Runner["🤖 ADK Runner<br/>(Gemini 2.5 Flash)"]
        Memory["🧠 Memory Bank<br/>(Persistent JSON)"]
        UploadAPI["📤 Upload API<br/>(Pandas + BQ SDK)"]
        QueryAPI["📡 Query API<br/>(Direct BQ Read)"]
    end

    subgraph MCP["🔌 MCP Servers (Streamable HTTP)"]
        MapsMCP["🗺️ Google Maps MCP<br/>(Places, Routes,<br/>Geocoding)"]
        BQMCP["📊 BigQuery MCP<br/>(SQL Queries,<br/>Schema, Tables)"]
    end

    subgraph GCP["☁️ Google Cloud Platform"]
        BQ["BigQuery<br/>(mcp_bakery dataset)"]
        MapsAPI["Google Maps<br/>Platform APIs"]
    end

    Chat -->|"POST /api/chat"| Runner
    Upload -->|"POST /api/upload"| UploadAPI
    Tables -->|"GET /api/datasets"| QueryAPI

    Runner -->|"Tool Calls"| MapsMCP
    Runner -->|"Tool Calls"| BQMCP
    Runner -->|"Save/Load"| Memory

    UploadAPI -->|"load_table_from_dataframe"| BQ
    QueryAPI -->|"list_tables / get_rows"| BQ

    MapsMCP -->|"REST API"| MapsAPI
    BQMCP -->|"OAuth 2.0"| BQ

    style Frontend fill:#0d1117,stroke:#00e5ff,color:#e0e0e0
    style Backend fill:#0d1117,stroke:#bb86fc,color:#e0e0e0
    style MCP fill:#0d1117,stroke:#03dac6,color:#e0e0e0
    style GCP fill:#0d1117,stroke:#ff9800,color:#e0e0e0
```

### Data Flow

```mermaid
sequenceDiagram
    participant U as User
    participant F as Frontend
    participant B as FastAPI Backend
    participant A as ADK Agent (Gemini)
    participant M as Maps MCP
    participant Q as BigQuery MCP
    participant Mem as Memory Bank

    U->>F: Types query
    F->>B: POST /api/chat (SSE)
    B->>A: runner.run_async()
    
    alt Location Query
        A->>M: search_places("bakeries in Delhi")
        M-->>A: Real-time place results
        A->>Q: execute_sql (if LA data needed)
        Q-->>A: BigQuery results
    else General Query
        A-->>A: Answer from own knowledge
    end
    
    A-->>B: Streaming response chunks
    B-->>F: SSE event stream
    B->>Mem: Save conversation turn
    F->>F: Update map + charts
    F-->>U: Rendered response
```

---

## 📁 Project Structure

```
mcp-map-agent/
├── main.py                # FastAPI server — chat, upload, query, memory endpoints
├── memory_bank.py         # Persistent file-based memory service (extends ADK BaseMemoryService)
├── requirements.txt       # Python dependencies
├── .env                   # API keys & GCP config (not committed)
├── .env.example           # Template for required environment variables
├── .gitignore
├── root_agent/
│   ├── __init__.py        # Package exporter
│   ├── agent.py           # ADK LlmAgent — instructions, rules, dual-mode intelligence
│   └── tools.py           # MCP Toolset connections (Maps + BigQuery via Streamable HTTP)
├── frontend/
│   ├── index.html         # Glassmorphic dashboard — chat, map, charts, upload modals
│   ├── index.css          # Premium dark theme with HSL palette & micro-animations
│   └── app.js             # SSE chat stream, Leaflet map, Chart.js, upload/dataset logic
└── .memory_bank/
    └── conversations.json # Persisted conversation memory (auto-created, gitignored)
```

---

## 🚀 Setup & Installation

### Prerequisites

- **Python 3.11+**
- **Google Cloud project** with these APIs enabled:
  - BigQuery API
  - Google Maps Platform (Places, Routes, Geocoding)
  - Vertex AI API
- **`gcloud` CLI** configured with Application Default Credentials

### 1. Clone & Install

```bash
git clone https://github.com/kkaustav/New_MCP_Bakery_Agent.git
cd New_MCP_Bakery_Agent

python -m venv .venv
source .venv/bin/activate   # macOS/Linux
# .venv\Scripts\activate    # Windows

pip install -r requirements.txt
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with your values:
```env
GOOGLE_GENAI_USE_VERTEXAI=1
GOOGLE_CLOUD_PROJECT=your-project-id
GOOGLE_CLOUD_LOCATION=us-central1
MAPS_API_KEY=your-google-maps-api-key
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

**Alternative — ADK Web Interface:**
```bash
adk web
# Open http://localhost:8000
```

---

## 💬 What You Can Ask

### 📍 Location Intelligence Queries
| Query Type | Example |
|------------|---------|
| **Foot Traffic Analysis** | *"Find the zip code with the highest morning foot traffic score in LA"* |
| **Competitor Saturation** | *"Search for bakeries in zip code 90403. Is it saturated?"* |
| **Pricing Strategy** | *"What's the max sourdough price in the LA Metro area?"* |
| **Sales Forecasting** | *"Forecast December 2025 revenue for the Playa Vista store"* |
| **Logistics & Routing** | *"Calculate drive time from Santa Monica to Restaurant Depot"* |
| **Global Locations** | *"Find bakeries in Connaught Place, New Delhi"* |
| **International Markets** | *"Analyze the bakery landscape in Shibuya, Tokyo"* |

### 💡 General Knowledge Queries
| Query Type | Example |
|------------|---------|
| **People & Leaders** | *"Who is Narendra Modi?"* |
| **Science & Tech** | *"Explain quantum computing in simple terms"* |
| **History** | *"What happened during World War 2?"* |
| **Economics** | *"What is GDP and how is it calculated?"* |
| **Programming** | *"Write a Python function to sort a list"* |
| **Current Affairs** | *"What are the latest trends in AI?"* |

---

## 📡 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/chat` | Chat with the ADK agent (SSE streaming response) |
| `GET` | `/api/query/{table}` | Direct BigQuery table query |
| `POST` | `/api/upload` | Upload dataset file (.csv/.xlsx/.json/.parquet) to BigQuery |
| `GET` | `/api/datasets` | List all BigQuery tables with row counts & sizes |
| `DELETE` | `/api/datasets/{table}` | Delete a BigQuery table |
| `GET` | `/api/memory` | View all stored conversation memories |
| `GET` | `/api/memory/stats` | Memory bank statistics (count, size, dates) |
| `GET` | `/api/memory/search?q=...` | Search memories by keyword |
| `DELETE` | `/api/memory` | Clear all stored memories |
| `GET` | `/health` | Health check |

---

## 🧠 Memory Bank

The agent uses a **persistent file-based memory service** that extends ADK's `BaseMemoryService`:

- **Auto-saves** every conversation turn to `.memory_bank/conversations.json`
- **Survives server restarts** — memories are loaded back on startup
- **Keyword search** — find past conversations by topic
- **API accessible** — view, search, and clear memories via REST endpoints

### Verify Memory Bank is Working

```bash
# Check memory stats
curl http://localhost:8080/api/memory/stats

# Search memories
curl "http://localhost:8080/api/memory/search?q=bakery"

# View the raw file
cat .memory_bank/conversations.json
```

---

## 📤 Dataset Upload

Upload datasets directly from the web UI to BigQuery:

| Feature | Details |
|---------|---------|
| **Supported Formats** | `.csv`, `.xlsx`, `.json`, `.parquet` |
| **Max File Size** | 50 MB |
| **Write Modes** | Replace (truncate), Append, Only-if-Empty |
| **Schema Detection** | Auto-inferred from file contents via Pandas |
| **Column Cleaning** | Auto-sanitizes column names for BigQuery compatibility |

### Verify Uploads in GCP Console

1. Go to [BigQuery Console](https://console.cloud.google.com/bigquery)
2. Expand your project → `mcp_bakery` dataset
3. Click any table → **Preview** tab to see data
4. Click **Details** tab for row count, size, and schema

---

## 🔐 Security & Credentials

| Component | Authentication Method |
|-----------|----------------------|
| **BigQuery MCP** | OAuth 2.0 via GCP Application Default Credentials (ADC) |
| **Google Maps MCP** | Restricted API Key (from `.env`) |
| **Dataset Uploads** | `google.auth.default()` — uses local ADC |
| **Sensitive Files** | `.env` and `.memory_bank/` are gitignored |

> **Note:** All API keys stay on your local machine. The agent code reads them at runtime — nothing is hardcoded or transmitted externally.

---

## 🛠️ Tech Stack

| Layer | Technologies |
|-------|-------------|
| **AI / Agent** | Google ADK, Gemini 2.5 Flash, Model Context Protocol (MCP) |
| **Backend** | FastAPI, Python, Pandas, google-cloud-bigquery SDK |
| **Frontend** | HTML5, Vanilla CSS, JavaScript, Leaflet.js, Chart.js |
| **Cloud** | Google Cloud Platform, BigQuery, Google Maps Platform APIs |
| **Memory** | Custom persistent JSON-based memory service |

---

## License

Apache 2.0
