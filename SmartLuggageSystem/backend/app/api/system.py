"""System health, model status, settings, and lightweight user session endpoints."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends

from app.api.deps import get_container, require_db
from app.schemas.luggage import SettingsUpdateRequest, UserSessionRequest
from app.services.container import AppContainer
from app.utils.file_security import validate_identifier

router = APIRouter(prefix="/api", tags=["System"])


@router.get("/health")
def health(container: AppContainer = Depends(get_container)):
    db_ok = container.db_manager.ping()
    return {
        "status": "ok" if db_ok else "degraded",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "database_connected": db_ok,
        "database_backend": container.db_manager.backend_mode,
    }


@router.get("/models/status")
def models_status(container: AppContainer = Depends(get_container)):
    return {
        "feature_extractor": {
            "name": "ResNet50 (ImageNet DEFAULT)",
            "loaded": container.feature_service.model_loaded,
            "encoder_loaded": container.feature_service.encoder_loaded,
            "embedding_dim": 2048,
            "device": str(container.feature_service.device),
            "error": None if container.feature_service.model_loaded else "Unavailable",
        },
        "siamese_network": {
            "name": "SiameseResNet50",
            "loaded": container.siamese_service.loaded,
            "embedding_dim": 256,
            "distance_threshold": container.siamese_service.distance_threshold,
            "device": str(container.siamese_service.device),
            "error": None if container.siamese_service.loaded else "Unavailable",
        },
        "object_detector": {
            "name": "YOLOv8n",
            "loaded": container.detection_service.loaded,
            "target_classes": list(container.detection_service.target_class_ids.values()),
            "error": None if container.detection_service.loaded else "Unavailable",
        },
        "tracker": {
            "name": "ByteTrack (Ultralytics)",
            "available": container.detection_service.loaded,
        },
        "audio_guidance": {
            "name": "gTTS + pyttsx3 Offline Fallback",
            "available": container.audio_service.tts_available,
        },
    }


@router.get("/system/status")
def system_status(container: AppContainer = Depends(get_container)):
    db_ok = container.db_manager.ping()
    counts = {
        "registered_luggage": 0,
        "active_detection_sessions": 0,
        "active_tracking_sessions": len(container.tracking_service.sessions),
        "identified_count": 0,
        "unknown_count": 0,
        "uncertain_count": 0,
        "audio_events_count": 0,
    }
    if db_ok and container.db_manager.is_connected:
        counts["registered_luggage"] = container.db_manager.collection("luggage").count_documents({})
        counts["active_detection_sessions"] = container.db_manager.collection("detection_sessions").count_documents(
            {"status": "active"}
        )
        counts["identified_count"] = container.db_manager.collection("identification_results").count_documents(
            {"status": "IDENTIFIED"}
        )
        counts["unknown_count"] = container.db_manager.collection("identification_results").count_documents(
            {"status": "UNKNOWN"}
        )
        counts["uncertain_count"] = container.db_manager.collection("identification_results").count_documents(
            {"status": "UNCERTAIN"}
        )
        counts["audio_events_count"] = container.db_manager.collection("audio_events").count_documents({})

    return {
        "status": "operational" if db_ok else "degraded",
        "environment": container.settings.app_env,
        "database": {
            "connected": db_ok,
            "mode": container.db_manager.backend_mode,
        },
        "models": models_status(container),
        "counts": counts,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/settings")
def get_settings_endpoint(container: AppContainer = Depends(get_container)):
    return container.get_runtime_settings()


@router.put("/settings")
def update_settings_endpoint(
    payload: SettingsUpdateRequest,
    container: AppContainer = Depends(require_db),
):
    current = container.get_runtime_settings()
    for section in ("identification", "detection", "audio", "accessibility"):
        incoming = getattr(payload, section)
        if incoming is not None:
            current[section].update(incoming)

    now = datetime.now(timezone.utc).isoformat()
    container.db_manager.collection("system_settings").update_one(
        {"key": "runtime_config"},
        {"$set": {**current, "key": "runtime_config", "updated_at": now}},
        upsert=True,
    )
    cooldown = float(current["audio"].get("cooldown_seconds", container.settings.audio_cooldown_seconds))
    container.audio_service.controller.cooldown_seconds = cooldown
    return current


@router.post("/auth/session")
def create_user_session(
    payload: UserSessionRequest,
    container: AppContainer = Depends(require_db),
):
    username = validate_identifier(payload.username, "username")
    now = datetime.now(timezone.utc).isoformat()
    container.db_manager.collection("users").update_one(
        {"username": username},
        {
            "$set": {"username": username, "role": payload.role, "last_login_at": now},
            "$setOnInsert": {"created_at": now},
        },
        upsert=True,
    )
    return {"username": username, "role": payload.role, "authenticated": True, "timestamp": now}
