# memory_bank.py
"""
Persistent Memory Bank for the Location Intelligence ADK Agent.

Extends the ADK's BaseMemoryService to persist conversation memory to a local
JSON file. This allows the agent to recall past queries, results, and context
across server restarts.

Architecture:
- Wraps InMemoryMemoryService for in-process speed
- Periodically flushes memory to a JSON file on disk
- Loads saved memory on startup
- Provides API-friendly methods for viewing/searching/clearing memory
"""

import os
import json
import re
import threading
import time
from datetime import datetime, timezone
from typing import Optional, Sequence
from collections.abc import Mapping

from google.adk.memory.base_memory_service import BaseMemoryService, SearchMemoryResponse
from google.adk.memory.memory_entry import MemoryEntry
from google.genai import types as genai_types

# Where memory is persisted
MEMORY_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".memory_bank")
MEMORY_FILE = os.path.join(MEMORY_DIR, "conversations.json")


class PersistentMemoryService(BaseMemoryService):
    """
    A persistent, file-backed memory service for the ADK agent.
    
    Stores conversation turns as structured entries in a JSON file.
    Uses keyword-based search (same as InMemoryMemoryService) for recall.
    Survives server restarts.
    """

    def __init__(self, memory_file: str = MEMORY_FILE):
        self._lock = threading.Lock()
        self._memory_file = memory_file
        self._memories: list[dict] = []  # List of serialized memory entries
        
        # Ensure directory exists
        os.makedirs(os.path.dirname(self._memory_file), exist_ok=True)
        
        # Load existing memories from disk
        self._load_from_disk()
        print(f"Memory Bank initialized with {len(self._memories)} saved memories.")

    def _load_from_disk(self):
        """Load persisted memories from the JSON file."""
        if os.path.exists(self._memory_file):
            try:
                with open(self._memory_file, 'r') as f:
                    self._memories = json.load(f)
            except (json.JSONDecodeError, IOError) as e:
                print(f"Warning: Could not load memory file: {e}")
                self._memories = []

    def _save_to_disk(self):
        """Persist all memories to the JSON file."""
        try:
            with open(self._memory_file, 'w') as f:
                json.dump(self._memories, f, indent=2, default=str)
        except IOError as e:
            print(f"Warning: Could not save memory file: {e}")

    def _extract_text_from_parts(self, parts) -> str:
        """Extract text content from genai Parts."""
        texts = []
        if parts:
            for part in parts:
                if hasattr(part, 'text') and part.text:
                    texts.append(part.text)
        return ' '.join(texts)

    async def add_session_to_memory(self, session) -> None:
        """Add a complete session's events to persistent memory."""
        with self._lock:
            for event in session.events:
                if event.content and event.content.parts:
                    text = self._extract_text_from_parts(event.content.parts)
                    if text.strip():
                        entry = {
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                            "app_name": session.app_name,
                            "user_id": session.user_id,
                            "session_id": session.id,
                            "author": event.author or "unknown",
                            "role": event.content.role if hasattr(event.content, 'role') else "unknown",
                            "text": text,
                        }
                        # Avoid duplicates (check last N entries)
                        is_duplicate = any(
                            m.get("text") == text and m.get("session_id") == session.id
                            for m in self._memories[-50:]
                        )
                        if not is_duplicate:
                            self._memories.append(entry)
            
            self._save_to_disk()

    async def add_events_to_memory(
        self,
        *,
        app_name: str,
        user_id: str,
        events: Sequence,
        session_id: str | None = None,
        custom_metadata: Mapping[str, object] | None = None,
    ) -> None:
        """Add individual events to persistent memory."""
        with self._lock:
            for event in events:
                if event.content and event.content.parts:
                    text = self._extract_text_from_parts(event.content.parts)
                    if text.strip():
                        entry = {
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                            "app_name": app_name,
                            "user_id": user_id,
                            "session_id": session_id or "unknown",
                            "author": event.author or "unknown",
                            "role": event.content.role if hasattr(event.content, 'role') else "unknown",
                            "text": text,
                        }
                        self._memories.append(entry)
            
            self._save_to_disk()

    async def search_memory(
        self, *, app_name: str, user_id: str, query: str
    ) -> SearchMemoryResponse:
        """Search memories using keyword matching."""
        query_words = set(word.lower() for word in re.findall(r'[A-Za-z]+', query))
        
        if not query_words:
            return SearchMemoryResponse()

        with self._lock:
            matching_memories = []
            
            for mem in self._memories:
                if mem.get("app_name") != app_name:
                    continue
                    
                mem_text = mem.get("text", "")
                mem_words = set(word.lower() for word in re.findall(r'[A-Za-z]+', mem_text))
                
                # Score by number of matching words
                matching_word_count = len(query_words & mem_words)
                if matching_word_count > 0:
                    matching_memories.append((matching_word_count, mem))
            
            # Sort by relevance (more matching words first), then recency
            matching_memories.sort(key=lambda x: x[0], reverse=True)
            
            # Return top 20 most relevant
            response = SearchMemoryResponse()
            for _, mem in matching_memories[:20]:
                try:
                    content = genai_types.Content(
                        role=mem.get("role", "user"),
                        parts=[genai_types.Part(text=mem.get("text", ""))]
                    )
                    response.memories.append(
                        MemoryEntry(
                            content=content,
                            author=mem.get("author", "unknown"),
                            timestamp=mem.get("timestamp", ""),
                        )
                    )
                except Exception:
                    pass  # Skip malformed entries
            
            return response

    # --- Non-ADK helper methods for the API layer ---

    def get_all_memories(self, limit: int = 100) -> list[dict]:
        """Get all memories as a list of dicts (for API responses)."""
        with self._lock:
            return self._memories[-limit:]

    def get_memory_stats(self) -> dict:
        """Get statistics about the memory bank."""
        with self._lock:
            total = len(self._memories)
            user_msgs = sum(1 for m in self._memories if m.get("role") == "user")
            agent_msgs = sum(1 for m in self._memories if m.get("author") != "user" and m.get("role") != "user")
            sessions = len(set(m.get("session_id", "") for m in self._memories))
            
            return {
                "total_memories": total,
                "user_messages": user_msgs,
                "agent_responses": agent_msgs,
                "unique_sessions": sessions,
                "memory_file": self._memory_file,
                "file_size_kb": round(os.path.getsize(self._memory_file) / 1024, 1) if os.path.exists(self._memory_file) else 0,
            }

    def clear_all(self) -> None:
        """Clear all memories."""
        with self._lock:
            self._memories = []
            self._save_to_disk()

    def search_simple(self, query: str, limit: int = 20) -> list[dict]:
        """Simple keyword search for the API layer."""
        query_words = set(word.lower() for word in re.findall(r'[A-Za-z]+', query))
        
        if not query_words:
            return []

        with self._lock:
            results = []
            for mem in self._memories:
                mem_text = mem.get("text", "")
                mem_words = set(word.lower() for word in re.findall(r'[A-Za-z]+', mem_text))
                score = len(query_words & mem_words)
                if score > 0:
                    results.append({**mem, "_score": score})
            
            results.sort(key=lambda x: x["_score"], reverse=True)
            return results[:limit]
