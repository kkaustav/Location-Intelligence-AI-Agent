# root_agent/tools.py
import os
from typing import Optional
import dotenv
import google.auth
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.adk.agents.readonly_context import ReadonlyContext
from google.adk.tools.mcp_tool.mcp_toolset import MCPToolset
from google.adk.tools.mcp_tool.mcp_session_manager import StreamableHTTPConnectionParams

dotenv.load_dotenv()

MAPS_MCP_URL = "https://mapstools.googleapis.com/mcp"
BIGQUERY_MCP_URL = "https://bigquery.googleapis.com/mcp"

# Strictly read-only BigQuery MCP tools (blocks execute_sql DML/DDL writes)
READONLY_BIGQUERY_TOOLS = [
    "list_dataset_ids",
    "get_dataset_info",
    "list_table_ids",
    "get_table_info",
    "execute_sql_readonly",
    "get_query_results",
    "get_job",
    "cancel_job",
]

_bq_credentials = None
_bq_default_project = None


def _bigquery_auth_headers(
    readonly_context: Optional[ReadonlyContext] = None,
) -> dict[str, str]:
    """Dynamically refreshes GCP OAuth tokens so Cloud Run never hits 1-hour expiry."""
    global _bq_credentials, _bq_default_project

    if _bq_credentials is None:
        _bq_credentials, _bq_default_project = google.auth.default(
            scopes=["https://www.googleapis.com/auth/bigquery"]
        )

    if not _bq_credentials.valid or _bq_credentials.expired:
        _bq_credentials.refresh(GoogleAuthRequest())

    project_id = os.getenv("GOOGLE_CLOUD_PROJECT") or _bq_default_project or ""
    headers = {"Authorization": f"Bearer {_bq_credentials.token}"}
    if project_id:
        headers["x-goog-user-project"] = project_id
    return headers


def get_maps_mcp_toolset() -> MCPToolset:
    maps_api_key = os.getenv("MAPS_API_KEY", "")
    if not maps_api_key:
        raise RuntimeError("MAPS_API_KEY environment variable is not set.")

    return MCPToolset(
        connection_params=StreamableHTTPConnectionParams(
            url=MAPS_MCP_URL,
            headers={"X-Goog-Api-Key": maps_api_key},
            timeout=30.0,
            sse_read_timeout=300.0,
        )
    )


def get_bigquery_mcp_toolset() -> MCPToolset:
    return MCPToolset(
        connection_params=StreamableHTTPConnectionParams(
            url=BIGQUERY_MCP_URL,
            timeout=30.0,
            sse_read_timeout=300.0,
        ),
        header_provider=_bigquery_auth_headers,
        tool_filter=READONLY_BIGQUERY_TOOLS,
    )