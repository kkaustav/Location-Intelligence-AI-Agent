# memory_bank.py
"""
Persistent Memory Bank for the Location Intelligence AI Copilot.

Supports two storage backends seamlessly:
1. Google Cloud Firestore (automatic on Cloud Run or when MEMORY_BACKEND=firestore)
2. Local JSON file fallback (.memory_bank/conversations.json) for offline/local dev

Enforces per-user_id isolation during memory recall so concurrent demo visitors
never see each other's conversation history.
"""

import os
import json
import re
import threading
from datetime import datetime, timezone
from typing import Sequence
from collections.abc import Mapping

from google.adk.memory.base_memory_service import BaseMemoryService, SearchMemoryResponse
from google.adk.memory.memory_entry import MemoryEntry
from google.genai import types as genai_types

MEMORY_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".memory_bank")
MEMORY_FILE = os.path.join(MEMORY_DIR, "conversations.json")
FIRESTORE_COLLECTION = os.getenv("FIRESTORE_MEMORY_COLLECTION", "location_agent_memories")


class PersistentMemoryService(BaseMemoryService):
    """Firestore-backed (Cloud Run) or JSON-backed (local dev) ADK memory service."""

    def __init__(self, memory_file: str = MEMORY_FILE):
        self._lock = threading.Lock()
        self._memory_file = memory_file
        self._memories: list[dict] = []
        self._db = None
        self._collection = None
        self._backend = "local_json"

        want_firestore = (
            os.getenv("MEMORY_BACKEND", "").lower() == "firestore"
            or os.getenv("K_SERVICE") is not None
        )

        if want_firestore:
            self._init_firestore()

        if self._backend == "local_json":
            os.makedirs(os.path.dirname(self._memory_file), exist_ok=True)
            self._load_from_disk()
            print(f"Memory Bank initialized [local_json] with {len(self._memories)} saved memories.")

    def _init_firestore(self) -> None:
        try:
            from google.cloud import firestore

            project_id = os.getenv("GOOGLE_CLOUD_PROJECT") or None
            self._db = firestore.Client(project=project_id)
            self._collection = self._db.collection(FIRESTORE_COLLECTION)
            # Lightweight connectivity check so missing DB falls back cleanly instead of crashing
            next(self._collection.limit(1).stream(), None)
            self._backend = "firestore"
            print(f"Memory Bank initialized [firestore] using collection '{FIRESTORE_COLLECTION}'.")
        except Exception as e:
            print(f"Firestore unavailable ({e}); falling back to local JSON memory.")
            self._db = None
            self._collection = None
            self._backend = "local_json"

    def _load_from_disk(self) -> None:
        if os.path.exists(self._memory_file):
            try:
                with open(self._memory_file, "r", encoding="utf-8") as f:
                    self._memories = json.load(f)
            except (json.JSONDecodeError, IOError) as e:
                print(f"Warning: Could not load memory file: {e}")
                self._memories = []

    def _save_to_disk(self) -> None:
        try:
            with open(self._memory_file, "w", encoding="utf-8") as f:
                json.dump(self._memories, f, indent=2, default=str)
        except IOError as e:
            print(f"Warning: Could not save memory file: {e}")

    def _extract_text_from_parts(self, parts) -> str:
        texts = []
        if parts:
            for part in parts:
                if hasattr(part, "text") and part.text:
                    texts.append(part.text)
        return " ".join(texts)

    def _persist_entries(self, entries: list[dict]) -> None:
        if not entries:
            return

        if self._backend == "firestore" and self._collection is not None:
            batch = self._db.batch()
            for entry in entries:
                # Deterministic ID prevents duplicate writes for the same turn
                dedup_key = f"{entry['session_id']}_{abs(hash(entry['text']))}"
                doc_ref = self._collection.document(dedup_key)
                batch.set(doc_ref, entry, merge=True)
            batch.commit()
            return

        # Local JSON fallback
        for entry in entries:
            is_duplicate = any(
                m.get("text") == entry["text"] and m.get("session_id") == entry["session_id"]
                for m in self._memories[-50:]
            )
            if not is_duplicate:
                self._memories.append(entry)
        self._save_to_disk()

    def _fetch_memories(self, limit: int = 200, user_id: str | None = None) -> list[dict]:
        if self._backend == "firestore" and self._collection is not None:
            from google.cloud import firestore

            query = self._collection
            if user_id:
                query = query.where("user_id", "==", user_id)
            docs = (
                query.order_by("timestamp", direction=firestore.Query.DESCENDING)
                .limit(limit)
                .stream()
            )
            items = [doc.to_dict() for doc in docs]
            items.reverse()  # Return oldest-to-newest like local JSON
            return items

        items = self._memories
        if user_id:
            items = [m for m in items if m.get("user_id") == user_id]
        return items[-limit:]

    async def add_session_to_memory(self, session) -> None:
        new_entries = []
        for event in session.events:
            if event.content and event.content.parts:
                text = self._extract_text_from_parts(event.content.parts)
                if text.strip():
                    new_entries.append(
                        {
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                            "app_name": session.app_name,
                            "user_id": session.user_id,
                            "session_id": session.id,
                            "author": event.author or "unknown",
                            "role": getattr(event.content, "role", "unknown") or "unknown",
                            "text": text,
                        }
                    )
        with self._lock:
            self._persist_entries(new_entries)

    async def add_events_to_memory(
        self,
        *,
        app_name: str,
        user_id: str,
        events: Sequence,
        session_id: str | None = None,
        custom_metadata: Mapping[str, object] | None = None,
    ) -> None:
        new_entries = []
        for event in events:
            if event.content and event.content.parts:
                text = self._extract_text_from_parts(event.content.parts)
                if text.strip():
                    new_entries.append(
                        {
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                            "app_name": app_name,
                            "user_id": user_id,
                            "session_id": session_id or "unknown",
                            "author": event.author or "unknown",
                            "role": getattr(event.content, "role", "unknown") or "unknown",
                            "text": text,
                        }
                    )
        with self._lock:
            self._persist_entries(new_entries)

    async def search_memory(
        self, *, app_name: str, user_id: str, query: str
    ) -> SearchMemoryResponse:
        """Keyword search scoped strictly to app_name + user_id."""
        query_words = set(word.lower() for word in re.findall(r"[A-Za-z0-9]+", query))
        if not query_words:
            return SearchMemoryResponse()

        with self._lock:
            candidates = self._fetch_memories(limit=250, user_id=user_id)

        matching = []
        for mem in candidates:
            if mem.get("app_name") != app_name:
                continue
            mem_words = set(word.lower() for word in re.findall(r"[A-Za-z0-9]+", mem.get("text", "")))
            score = len(query_words & mem_words)
            if score > 0:
                matching.append((score, mem))

        matching.sort(key=lambda x: x[0], reverse=True)

        response = SearchMemoryResponse()
        for _, mem in matching[:20]:
            try:
                content = genai_types.Content(
                    role=mem.get("role", "user"),
                    parts=[genai_types.Part(text=mem.get("text", ""))],
                )
                response.memories.append(
                    MemoryEntry(
                        content=content,
                        author=mem.get("author", "unknown"),
                        timestamp=mem.get("timestamp", ""),
                    )
                )
            except Exception:
                pass
        return response

    # --- API Helper Methods ---

    def get_all_memories(self, limit: int = 100) -> list[dict]:
        with self._lock:
            return self._fetch_memories(limit=limit)

    def get_memory_stats(self) -> dict:
        with self._lock:
            items = self._fetch_memories(limit=500)
            total = len(items)
            user_msgs = sum(1 for m in items if m.get("role") == "user")
            agent_msgs = sum(1 for m in items if m.get("author") != "user" and m.get("role") != "user")
            sessions = len(set(m.get("session_id", "") for m in items))

            stats = {
                "backend": self._backend,
                "total_memories": total,
                "user_messages": user_msgs,
                "agent_responses": agent_msgs,
                "unique_sessions": sessions,
            }
            if self._backend == "firestore":
                stats["collection"] = FIRESTORE_COLLECTION
            else:
                stats["memory_file"] = self._memory_file
                stats["file_size_kb"] = (
                    round(os.path.getsize(self._memory_file) / 1024, 1)
                    if os.path.exists(self._memory_file)
                    else 0
                )
            return stats

    def clear_all(self) -> None:
        with self._lock:
            if self._backend == "firestore" and self._collection is not None:
                batch = self._db.batch()
                count = 0
                for doc in self._collection.stream():
                    batch.delete(doc.reference)
                    count += 1
                    if count % 400 == 0:
                        batch.commit()
                        batch = self._db.batch()
                if count % 400 != 0:
                    batch.commit()
            else:
                self._memories = []
                self._save_to_disk()

    def search_simple(self, query: str, limit: int = 20) -> list[dict]:
        query_words = set(word.lower() for word in re.findall(r"[A-Za-z0-9]+", query))
        if not query_words:
            return []

        with self._lock:
            items = self._fetch_memories(limit=300)

        results = []
        for mem in items:
            mem_words = set(word.lower() for word in re.findall(r"[A-Za-z0-9]+", mem.get("text", "")))
            score = len(query_words & mem_words)
            if score > 0:
                results.append({**mem, "_score": score})

        results.sort(key=lambda x: x["_score"], reverse=True)
        return results[:limit]