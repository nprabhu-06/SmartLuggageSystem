"""Seed initial registered luggage embeddings and identification config from project artifacts."""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

from app.core.config import Settings
from app.database.connection import DatabaseManager

logger = logging.getLogger("smart_luggage.seed")


def _l2_normalize(arr: np.ndarray) -> np.ndarray:
    norm = float(np.linalg.norm(arr))
    return arr / norm if norm > 0 else arr


def seed_database_from_artifacts(db_manager: DatabaseManager, settings: Settings) -> dict[str, Any]:
    if not db_manager.is_connected:
        return {"seeded_bags": 0, "skipped": True, "reason": "database_unavailable"}

    now = datetime.now(timezone.utc).isoformat()
    settings_col = db_manager.collection("system_settings")
    luggage_col = db_manager.collection("luggage")
    features_col = db_manager.collection("luggage_features")

    # 1. Seed system_settings if missing
    if settings_col.find_one({"key": "runtime_config"}) is None:
        cfg_path = settings.resolved_identification_config_path
        id_cfg = {
            "unknown_threshold": 0.45,
            "uncertainty_margin": 0.03,
            "aggregation": "max",
            "weights": {"visual": 0.8, "tactile": 0.2},
        }
        if cfg_path.exists():
            with cfg_path.open("r", encoding="utf-8") as f:
                id_cfg = json.load(f)

        settings_col.insert_one(
            {
                "key": "runtime_config",
                "identification": id_cfg,
                "detection": {
                    "confidence_threshold": 0.25,
                    "target_classes": ["suitcase", "backpack"],
                },
                "audio": {
                    "enabled": True,
                    "volume": 0.85,
                    "cooldown_seconds": settings.audio_cooldown_seconds,
                    "tts_engine": settings.tts_engine,
                },
                "accessibility": {
                    "high_contrast": False,
                    "simplified_ui": False,
                    "spoken_feedback": True,
                },
                "updated_at": now,
            }
        )

    # 2. Seed pre-extracted bag_signatures_db.json if luggage collection is empty
    sig_path: Path = settings.resolved_bag_signatures_path
    seeded_bags = 0
    if sig_path.exists() and luggage_col.count_documents({}) == 0:
        with sig_path.open("r", encoding="utf-8") as f:
            bag_db = json.load(f)

        for bag_id, entry in sorted(bag_db.items()):
            tactile_raw = entry.get("tactile_raw", {})
            tactile_encoded = entry.get("tactile_encoded", [])
            raw_images = entry.get("images", [])
            embeddings = [
                _l2_normalize(np.array(img["embedding"], dtype=np.float64)).tolist()
                for img in raw_images
                if img.get("embedding")
            ]
            centroid = []
            if embeddings:
                mean_vec = np.mean(np.array(embeddings, dtype=np.float64), axis=0)
                centroid = _l2_normalize(mean_vec).tolist()

            luggage_doc = {
                "luggage_id": bag_id,
                "name": f"Registered {bag_id.replace('_', ' ').title()}",
                "description": (
                    f"Pre-extracted multimodal reference profile ({len(embeddings)} embeddings) "
                    "imported from Module 1 feature database."
                ),
                "attributes": {
                    "color": "Not specified",
                    "brand": "Not specified",
                    "material": tactile_raw.get("material"),
                    "texture": tactile_raw.get("surface"),
                    "surface": tactile_raw.get("surface"),
                    "handle_type": tactile_raw.get("handle_type"),
                    "handle_texture": None,
                    "wheels": tactile_raw.get("wheels"),
                    "wheel_type": None,
                    "shape": tactile_raw.get("shape"),
                    "strap": tactile_raw.get("strap"),
                    "distinctive_features": None,
                },
                "image_count": len(embeddings),
                "source": "module1_bag_signatures_db",
                "feature_status": "extracted" if embeddings else "pending",
                "created_at": now,
                "updated_at": now,
            }
            luggage_col.update_one({"luggage_id": bag_id}, {"$set": luggage_doc}, upsert=True)

            features_doc = {
                "luggage_id": bag_id,
                "visual_embeddings": [
                    {
                        "image_id": f"{bag_id}_{img.get('img_name', idx)}",
                        "img_name": img.get("img_name", f"img_{idx}.jpeg"),
                        "embedding": emb,
                        "source": "module1_preextracted",
                    }
                    for idx, (img, emb) in enumerate(zip(raw_images, embeddings))
                ],
                "representative_embedding": centroid,
                "embedding_dim": len(centroid) if centroid else 2048,
                "tactile_raw": tactile_raw,
                "tactile_encoded": tactile_encoded,
                "updated_at": now,
            }
            features_col.update_one({"luggage_id": bag_id}, {"$set": features_doc}, upsert=True)
            seeded_bags += 1

        logger.info("Seeded %d pre-extracted luggage profiles from %s", seeded_bags, sig_path.name)

    return {"seeded_bags": seeded_bags, "skipped": False}
