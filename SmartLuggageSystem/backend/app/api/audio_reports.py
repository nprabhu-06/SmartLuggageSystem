"""Audio Guidance, Reports/History, CSV Export, and Safe File Serving endpoints."""
from __future__ import annotations

import csv
import io
import json
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse, StreamingResponse

from app.api.deps import get_container, require_db
from app.schemas.luggage import AudioGenerateRequest
from app.services.container import AppContainer
from app.utils.file_security import safe_resolve_within, validate_identifier

router = APIRouter(prefix="/api", tags=["Audio, Reports & Storage"])


# ---------------------------------------------------------------------------
# Audio Guidance Endpoints (Module 6)
# ---------------------------------------------------------------------------

@router.post("/audio/generate")
def generate_audio_guidance(
    payload: AudioGenerateRequest,
    container: AppContainer = Depends(require_db),
):
    luggage_color = None
    luggage_name = None
    if payload.luggage_id:
        doc = container.db_manager.collection("luggage").find_one(
            {"luggage_id": payload.luggage_id}, {"_id": 0}
        )
        if doc:
            luggage_name = doc.get("name")
            luggage_color = (doc.get("attributes") or {}).get("color")

    message, priority = container.audio_service.build_message(
        event_type=payload.event_type,
        luggage_color=luggage_color,
        luggage_name=luggage_name,
        position=payload.position,
        direction=payload.direction,
        custom_text=payload.custom_text,
    )

    state_key = (payload.event_type, payload.luggage_id, payload.position, payload.direction)
    should_speak, reason = container.audio_service.controller.should_announce(
        message=message, state_key=state_key, priority=priority
    )
    if payload.bypass_cooldown:
        should_speak, reason = True, "manual_trigger"

    cfg = container.get_runtime_settings()["audio"]
    audio_enabled = bool(cfg.get("enabled", True))
    tts_result = {"generated": False, "engine_used": "disabled", "filename": None, "audio_url": None, "format": None}
    if should_speak and audio_enabled:
        tts_result = container.audio_service.synthesize_audio(
            text=message, engine=str(cfg.get("tts_engine", "auto"))
        )
        container.audio_service.controller.record(message=message, state_key=state_key)

    now = datetime.now(timezone.utc).isoformat()
    event_doc = {
        "audio_event_id": f"aud_{uuid.uuid4().hex[:12]}",
        "event_type": payload.event_type,
        "luggage_id": payload.luggage_id,
        "position": payload.position,
        "direction": payload.direction,
        "message": message,
        "priority": priority,
        "announced": bool(should_speak and audio_enabled and tts_result["generated"]),
        "trigger_reason": reason if audio_enabled else "audio_muted",
        "engine_used": tts_result["engine_used"],
        "audio_url": tts_result["audio_url"],
        "format": tts_result["format"],
        "created_at": now,
    }
    container.db_manager.collection("audio_events").insert_one(event_doc)
    event_doc.pop("_id", None)
    return event_doc


@router.get("/audio/history")
def audio_history(limit: int = 100, container: AppContainer = Depends(require_db)):
    items = list(
        container.db_manager.collection("audio_events")
        .find({}, {"_id": 0})
        .sort("created_at", -1)
        .limit(min(max(limit, 1), 500))
    )
    return {"items": items, "total": len(items)}


@router.get("/audio/files/{filename}")
def serve_audio_file(filename: str, container: AppContainer = Depends(get_container)):
    path = safe_resolve_within(container.settings.resolved_artifacts_dir, "audio", filename)
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Audio file not found.")
    media_type = "audio/mpeg" if path.suffix.lower() == ".mp3" else "audio/wav"
    return FileResponse(path, media_type=media_type, filename=path.name)


# ---------------------------------------------------------------------------
# Reports & Export Endpoints
# ---------------------------------------------------------------------------

def _date_filter(start_date: Optional[str], end_date: Optional[str], field: str = "created_at") -> dict:
    q: dict = {}
    if start_date or end_date:
        cond: dict = {}
        if start_date:
            cond["$gte"] = start_date
        if end_date:
            cond["$lte"] = end_date + "T23:59:59" if len(end_date) == 10 else end_date
        q[field] = cond
    return q


@router.get("/reports/summary")
def reports_summary(container: AppContainer = Depends(require_db)):
    db = container.db_manager
    recent_registrations = list(
        db.collection("luggage").find({}, {"_id": 0}).sort("updated_at", -1).limit(5)
    )
    recent_identifications = list(
        db.collection("identification_results").find({}, {"_id": 0}).sort("created_at", -1).limit(8)
    )
    recent_audio = list(
        db.collection("audio_events").find({}, {"_id": 0}).sort("created_at", -1).limit(8)
    )
    recent_detections = list(
        db.collection("detection_events").find({}, {"_id": 0}).sort("created_at", -1).limit(8)
    )
    return {
        "totals": {
            "registered_luggage": db.collection("luggage").count_documents({}),
            "detection_sessions": db.collection("detection_sessions").count_documents({}),
            "detection_events": db.collection("detection_events").count_documents({}),
            "identifications": db.collection("identification_results").count_documents({}),
            "identified_count": db.collection("identification_results").count_documents({"status": "IDENTIFIED"}),
            "unknown_count": db.collection("identification_results").count_documents({"status": "UNKNOWN"}),
            "uncertain_count": db.collection("identification_results").count_documents({"status": "UNCERTAIN"}),
            "tracking_sessions": db.collection("tracking_sessions").count_documents({}),
            "tracking_events": db.collection("tracking_events").count_documents({}),
            "audio_events": db.collection("audio_events").count_documents({}),
        },
        "recent_registrations": recent_registrations,
        "recent_identifications": recent_identifications,
        "recent_detections": recent_detections,
        "recent_audio_alerts": recent_audio,
    }


@router.get("/reports/detections")
def reports_detections(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    limit: int = 200,
    container: AppContainer = Depends(require_db),
):
    q = _date_filter(start_date, end_date)
    items = list(
        container.db_manager.collection("detection_events")
        .find(q, {"_id": 0})
        .sort("created_at", -1)
        .limit(min(max(limit, 1), 1000))
    )
    return {"items": items, "total": len(items)}


@router.get("/reports/identifications")
def reports_identifications(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    status_filter: Optional[str] = None,
    limit: int = 200,
    container: AppContainer = Depends(require_db),
):
    q = _date_filter(start_date, end_date)
    if status_filter:
        q["status"] = status_filter.upper()
    items = list(
        container.db_manager.collection("identification_results")
        .find(q, {"_id": 0})
        .sort("created_at", -1)
        .limit(min(max(limit, 1), 1000))
    )
    return {"items": items, "total": len(items)}


@router.get("/reports/evaluation")
def reports_model_evaluation(container: AppContainer = Depends(get_container)):
    eval_path = container.settings.resolved_artifacts_dir / "reports" / "module2_evaluation.json"
    if not eval_path.exists():
        return {"available": False, "report": None}
    with eval_path.open("r", encoding="utf-8") as f:
        return {"available": True, "report": json.load(f)}


@router.get("/reports/export")
def export_reports_csv(
    category: str = "identifications",
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    container: AppContainer = Depends(require_db),
):
    mapping = {
        "registrations": ("luggage", "created_at"),
        "detections": ("detection_events", "created_at"),
        "identifications": ("identification_results", "created_at"),
        "tracking": ("tracking_events", "created_at"),
        "audio": ("audio_events", "created_at"),
    }
    if category not in mapping:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid export category. Choose from: {list(mapping.keys())}",
        )
    col_name, date_field = mapping[category]
    q = _date_filter(start_date, end_date, field=date_field)
    rows = list(container.db_manager.collection(col_name).find(q, {"_id": 0}).sort(date_field, -1).limit(2000))

    output = io.StringIO()
    if rows:
        fieldnames = sorted({k for r in rows for k in r.keys()})
        writer = csv.DictWriter(output, fieldnames=fieldnames)
        writer.writeheader()
        for r in rows:
            flat = {
                k: (json.dumps(v) if isinstance(v, (dict, list)) else v)
                for k, v in r.items()
            }
            writer.writerow(flat)
    else:
        output.write("empty\n")

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="smart_luggage_{category}_report.csv"'},
    )


# ---------------------------------------------------------------------------
# Safe Storage File Serving
# ---------------------------------------------------------------------------

@router.get("/storage/images/{luggage_id}/{filename}")
def serve_luggage_image(
    luggage_id: str,
    filename: str,
    container: AppContainer = Depends(get_container),
):
    lid = validate_identifier(luggage_id, "luggage_id")
    path = safe_resolve_within(container.settings.resolved_storage_dir, "images", lid, filename)
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found.")
    return FileResponse(path)


@router.get("/storage/crops/{filename}")
def serve_crop_image(filename: str, container: AppContainer = Depends(get_container)):
    path = safe_resolve_within(container.settings.resolved_storage_dir, "crops", filename)
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Crop image not found.")
    return FileResponse(path)
