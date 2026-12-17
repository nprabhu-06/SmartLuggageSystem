"""Dependency container holding database manager and all AI module services."""
from __future__ import annotations

import logging
from typing import Any

from app.ai.audio.service import AudioGuidanceService
from app.ai.detection.service import DetectionService
from app.ai.feature_extraction.service import FeatureExtractionService
from app.ai.identification.service import IdentificationService
from app.ai.siamese.service import SiameseService
from app.ai.tracking.service import TrackingService
from app.core.config import Settings
from app.database.connection import DatabaseManager
from app.database.seed import seed_database_from_artifacts

logger = logging.getLogger("smart_luggage.container")


class AppContainer:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.db_manager = DatabaseManager(settings)
        self.feature_service = FeatureExtractionService(
            tactile_encoder_path=settings.resolved_tactile_encoder_path
        )
        self.identification_service = IdentificationService()
        self.siamese_service = SiameseService(
            checkpoint_path=settings.resolved_siamese_path
        )
        self.detection_service = DetectionService(
            model_path=settings.resolved_yolo_path,
            crops_dir=settings.resolved_storage_dir / "crops",
        )
        self.tracking_service = TrackingService(
            detection_service=self.detection_service,
            feature_service=self.feature_service,
            identification_service=self.identification_service,
        )
        self.audio_service = AudioGuidanceService(
            audio_dir=settings.resolved_artifacts_dir / "audio",
            cooldown_seconds=settings.audio_cooldown_seconds,
        )

    def startup(self, load_models: bool = True, connect_db: bool = True) -> None:
        if connect_db:
            self.db_manager.connect()
            if self.db_manager.is_connected:
                seed_database_from_artifacts(self.db_manager, self.settings)
        if load_models:
            self.feature_service.load()
            self.siamese_service.load()
            self.detection_service.load()

    def shutdown(self) -> None:
        self.db_manager.close()

    def get_runtime_settings(self) -> dict[str, Any]:
        default_cfg = {
            "identification": {
                "unknown_threshold": 0.45,
                "uncertainty_margin": 0.03,
                "aggregation": "max",
                "weights": {"visual": 0.8, "tactile": 0.2},
            },
            "detection": {
                "confidence_threshold": 0.25,
                "target_classes": ["suitcase", "backpack"],
            },
            "audio": {
                "enabled": True,
                "volume": 0.85,
                "cooldown_seconds": self.settings.audio_cooldown_seconds,
                "tts_engine": self.settings.tts_engine,
            },
            "accessibility": {
                "high_contrast": False,
                "simplified_ui": False,
                "spoken_feedback": True,
            },
        }
        if not self.db_manager.is_connected:
            return default_cfg
        doc = self.db_manager.collection("system_settings").find_one(
            {"key": "runtime_config"}, {"_id": 0}
        )
        if not doc:
            return default_cfg
        for k in ("identification", "detection", "audio", "accessibility"):
            if k in doc and isinstance(doc[k], dict):
                default_cfg[k].update(doc[k])
        return default_cfg

    def get_gallery_records(self) -> list[dict[str, Any]]:
        if not self.db_manager.is_connected:
            return []
        docs = list(self.db_manager.collection("luggage_features").find({}, {"_id": 0}))
        gallery = []
        for doc in docs:
            embs = [item["embedding"] for item in doc.get("visual_embeddings", []) if item.get("embedding")]
            rep = doc.get("representative_embedding") or []
            if embs or rep:
                gallery.append(
                    {
                        "luggage_id": doc["luggage_id"],
                        "embeddings": embs,
                        "representative_embedding": rep,
                        "tactile_encoded": doc.get("tactile_encoded"),
                    }
                )
        return gallery
