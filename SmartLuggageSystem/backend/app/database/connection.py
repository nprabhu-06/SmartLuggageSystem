"""MongoDB connection manager, collection access, and index initialization."""
from __future__ import annotations

import logging
import re
from typing import Any

import mongomock
from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.database import Database
from pymongo.errors import PyMongoError

from app.core.config import Settings

logger = logging.getLogger("smart_luggage.database")

COLLECTIONS = [
    "users",
    "luggage",
    "luggage_images",
    "luggage_features",
    "detection_sessions",
    "detection_events",
    "identification_results",
    "tracking_sessions",
    "tracking_events",
    "audio_events",
    "system_settings",
]


def _mask_mongo_uri(uri: str) -> str:
    """Redacts any embedded username/password from a MongoDB URI before logging."""
    return re.sub(r"://([^/@:]+):([^/@]+)@", r"://***:***@", uri)


class DatabaseManager:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.client: Any = None
        self.db: Database | Any = None
        self.backend_mode: str = "disconnected"
        self.connection_error: str | None = None

    def connect(self) -> None:
        safe_uri = _mask_mongo_uri(self.settings.mongodb_uri)
        try:
            client = MongoClient(
                self.settings.mongodb_uri,
                serverSelectionTimeoutMS=3000,
                connectTimeoutMS=3000,
            )
            client.admin.command("ping")
            self.client = client
            self.db = client[self.settings.mongodb_db_name]
            self.backend_mode = "mongodb"
            self.connection_error = None
            self._ensure_indexes()
            logger.info(
                "Connected to persistent MongoDB at %s (database: %s)",
                safe_uri,
                self.settings.mongodb_db_name,
            )
        except PyMongoError as exc:
            self.connection_error = str(exc)
            if self.settings.allow_mongomock_fallback:
                logger.warning(
                    "MongoDB unavailable (%s); starting explicit in-memory mongomock fallback.",
                    exc,
                )
                self.client = mongomock.MongoClient()
                self.db = self.client[self.settings.mongodb_db_name]
                self.backend_mode = "mongomock_in_memory"
                self._ensure_indexes()
            else:
                self.client = None
                self.db = None
                self.backend_mode = "unavailable"
                err_msg = (
                    f"MongoDB connection failed at '{safe_uri}' (database '{self.settings.mongodb_db_name}'). "
                    "In-memory fallback is disabled (ALLOW_MONGOMOCK_FALLBACK=false). "
                    "Ensure MongoDB is installed and running on port 27017 or verify MONGODB_URI in .env. "
                    f"Underlying error: {exc}"
                )
                logger.error(err_msg)
                raise RuntimeError(err_msg) from exc

    def connect_with_client(self, client: Any, mode: str = "mongomock_test") -> None:
        """Used by unit/integration tests to inject an isolated client."""
        self.client = client
        self.db = client[self.settings.mongodb_db_name]
        self.backend_mode = mode
        self.connection_error = None
        self._ensure_indexes()

    def _ensure_indexes(self) -> None:
        if self.db is None:
            return
        self.db["users"].create_index([("username", ASCENDING)], unique=True)
        self.db["luggage"].create_index([("luggage_id", ASCENDING)], unique=True)
        self.db["luggage"].create_index([("updated_at", DESCENDING)])
        self.db["luggage_images"].create_index([("luggage_id", ASCENDING)])
        self.db["luggage_images"].create_index([("image_id", ASCENDING)], unique=True)
        self.db["luggage_features"].create_index([("luggage_id", ASCENDING)], unique=True)
        self.db["detection_sessions"].create_index([("session_id", ASCENDING)], unique=True)
        self.db["detection_sessions"].create_index([("started_at", DESCENDING)])
        self.db["detection_events"].create_index([("session_id", ASCENDING), ("created_at", DESCENDING)])
        self.db["identification_results"].create_index([("created_at", DESCENDING)])
        self.db["identification_results"].create_index([("predicted_luggage_id", ASCENDING)])
        self.db["tracking_sessions"].create_index([("session_id", ASCENDING)], unique=True)
        self.db["tracking_events"].create_index([("session_id", ASCENDING), ("frame_index", ASCENDING)])
        self.db["tracking_events"].create_index([("track_id", ASCENDING)])
        self.db["audio_events"].create_index([("created_at", DESCENDING)])
        self.db["system_settings"].create_index([("key", ASCENDING)], unique=True)

    @property
    def is_connected(self) -> bool:
        return self.db is not None

    def ping(self) -> bool:
        if self.client is None:
            return False
        if self.backend_mode.startswith("mongomock"):
            return True
        try:
            self.client.admin.command("ping")
            return True
        except Exception:
            return False

    def collection(self, name: str):
        if self.db is None:
            raise RuntimeError("Database is not connected.")
        return self.db[name]

    def close(self) -> None:
        if self.client is not None:
            self.client.close()
            self.client = None
            self.db = None
