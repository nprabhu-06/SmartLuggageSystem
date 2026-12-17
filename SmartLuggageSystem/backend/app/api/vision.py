"""Detection, Identification, Siamese Verification, and Tracking API endpoints."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

from app.api.deps import require_db
from app.schemas.luggage import (
    DetectionStartRequest,
    DetectionStopRequest,
    TactileAttributes,
    TrackingStartRequest,
    TrackingStopRequest,
)
from app.services.container import AppContainer
from app.utils.file_security import (
    read_validated_upload,
    safe_resolve_within,
    sanitize_filename,
)

router = APIRouter(prefix="/api", tags=["Vision & Tracking"])


# ---------------------------------------------------------------------------
# Detection Endpoints (Module 4)
# ---------------------------------------------------------------------------

@router.post("/detection/start")
def start_detection_session(
    payload: DetectionStartRequest,
    container: AppContainer = Depends(require_db),
):
    if not container.detection_service.loaded:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="YOLOv8 luggage detector is unavailable.",
        )
    sid = f"det_{uuid.uuid4().hex[:12]}"
    now = datetime.now(timezone.utc).isoformat()
    runtime_cfg = container.get_runtime_settings()
    conf = payload.confidence_threshold or float(runtime_cfg["detection"].get("confidence_threshold", 0.25))
    doc = {
        "session_id": sid,
        "source": payload.source,
        "confidence_threshold": conf,
        "status": "active",
        "started_at": now,
        "stopped_at": None,
        "total_detections": 0,
    }
    container.db_manager.collection("detection_sessions").insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.post("/detection/stop")
def stop_detection_session(
    payload: DetectionStopRequest,
    container: AppContainer = Depends(require_db),
):
    now = datetime.now(timezone.utc).isoformat()
    res = container.db_manager.collection("detection_sessions").update_one(
        {"session_id": payload.session_id},
        {"$set": {"status": "stopped", "stopped_at": now}},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Detection session not found.")
    return {"session_id": payload.session_id, "status": "stopped", "stopped_at": now}


@router.post("/detection/image")
async def detect_image(
    file: UploadFile = File(...),
    confidence_threshold: Optional[float] = Form(default=None),
    session_id: Optional[str] = Form(default=None),
    container: AppContainer = Depends(require_db),
):
    if not container.detection_service.loaded:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="YOLOv8 luggage detector is unavailable.",
        )
    raw_bytes, _ = await read_validated_upload(
        file, container.settings.allowed_image_extensions, container.settings.max_upload_mb, "image"
    )
    runtime_cfg = container.get_runtime_settings()
    conf = confidence_threshold if confidence_threshold is not None else float(
        runtime_cfg["detection"].get("confidence_threshold", 0.25)
    )
    try:
        res = container.detection_service.detect_image_bytes(raw_bytes, confidence_threshold=conf)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    now = datetime.now(timezone.utc).isoformat()
    sid = session_id or f"det_{uuid.uuid4().hex[:12]}"
    if not session_id:
        container.db_manager.collection("detection_sessions").insert_one(
            {
                "session_id": sid,
                "source": "image_upload",
                "confidence_threshold": conf,
                "status": "completed",
                "started_at": now,
                "stopped_at": now,
                "total_detections": res["count"],
            }
        )
    else:
        container.db_manager.collection("detection_sessions").update_one(
            {"session_id": sid}, {"$inc": {"total_detections": res["count"]}}
        )

    for det in res["detections"]:
        container.db_manager.collection("detection_events").insert_one(
            {
                "event_id": f"dev_{uuid.uuid4().hex[:12]}",
                "session_id": sid,
                "source": "image_upload",
                "filename": file.filename,
                **det,
                "created_at": now,
            }
        )

    return {"session_id": sid, **res}


@router.post("/detection/video")
async def detect_video(
    file: UploadFile = File(...),
    confidence_threshold: Optional[float] = Form(default=None),
    max_frames: int = Form(default=30),
    sample_stride: int = Form(default=5),
    container: AppContainer = Depends(require_db),
):
    if not container.detection_service.loaded:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="YOLOv8 luggage detector is unavailable.",
        )
    raw_bytes, ext = await read_validated_upload(
        file, container.settings.allowed_video_extensions, container.settings.max_upload_mb, "video"
    )
    video_dir = safe_resolve_within(container.settings.resolved_storage_dir, "videos")
    video_dir.mkdir(parents=True, exist_ok=True)
    fname = sanitize_filename(file.filename, fallback_ext=ext)
    vpath = safe_resolve_within(video_dir, fname)
    vpath.write_bytes(raw_bytes)

    runtime_cfg = container.get_runtime_settings()
    conf = confidence_threshold if confidence_threshold is not None else float(
        runtime_cfg["detection"].get("confidence_threshold", 0.25)
    )
    try:
        res = container.detection_service.detect_video_file(
            vpath,
            confidence_threshold=conf,
            max_frames=min(max(max_frames, 1), 120),
            sample_stride=max(sample_stride, 1),
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    now = datetime.now(timezone.utc).isoformat()
    sid = f"det_{uuid.uuid4().hex[:12]}"
    container.db_manager.collection("detection_sessions").insert_one(
        {
            "session_id": sid,
            "source": "video_upload",
            "filename": fname,
            "confidence_threshold": conf,
            "status": "completed",
            "started_at": now,
            "stopped_at": now,
            "total_detections": res["total_detections"],
        }
    )
    for fr in res["frames"]:
        for det in fr["detections"]:
            container.db_manager.collection("detection_events").insert_one(
                {
                    "event_id": f"dev_{uuid.uuid4().hex[:12]}",
                    "session_id": sid,
                    "source": "video_upload",
                    "frame_index": fr["frame_index"],
                    "timestamp_sec": fr["timestamp_sec"],
                    **det,
                    "created_at": now,
                }
            )
    return {"session_id": sid, **res}


# ---------------------------------------------------------------------------
# Identification Endpoints (Modules 2 & 3)
# ---------------------------------------------------------------------------

@router.post("/identification/predict")
async def predict_luggage(
    file: Optional[UploadFile] = File(default=None),
    crop_filename: Optional[str] = Form(default=None),
    tactile_json: Optional[str] = Form(default=None),
    use_multimodal: bool = Form(default=True),
    container: AppContainer = Depends(require_db),
):
    if not container.feature_service.model_loaded:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Visual feature extractor is unavailable.",
        )

    if file is not None:
        raw_bytes, _ = await read_validated_upload(
            file, container.settings.allowed_image_extensions, container.settings.max_upload_mb, "image"
        )
        source_label = file.filename or "uploaded_image"
    elif crop_filename:
        crop_path = safe_resolve_within(container.settings.resolved_storage_dir, "crops", crop_filename)
        if not crop_path.exists() or not crop_path.is_file():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Crop image not found.")
        raw_bytes = crop_path.read_bytes()
        source_label = crop_filename
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide either an uploaded image file or a crop_filename.",
        )

    try:
        query_emb = container.feature_service.extract_visual_embedding_from_bytes(raw_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    tactile_vec = None
    if tactile_json:
        try:
            attrs = TactileAttributes(**json.loads(tactile_json)).model_dump()
            tactile_vec = container.feature_service.encode_tactile(attrs)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid tactile_json: {exc}",
            )

    cfg = container.get_runtime_settings()["identification"]
    gallery = container.get_gallery_records()
    result = container.identification_service.identify(
        query_embedding=query_emb,
        gallery_records=gallery,
        tactile_input=tactile_vec,
        use_multimodal=use_multimodal,
        aggregation=str(cfg.get("aggregation", "max")),
        unknown_threshold=float(cfg.get("unknown_threshold", 0.45)),
        uncertainty_margin=float(cfg.get("uncertainty_margin", 0.03)),
        visual_weight=float(cfg.get("weights", {}).get("visual", 0.8)),
        tactile_weight=float(cfg.get("weights", {}).get("tactile", 0.2)),
    )

    # Enrich top match with registered luggage metadata & images
    matched_luggage = None
    if result["predicted_luggage_id"] not in ("UNKNOWN", "UNCERTAIN"):
        matched_luggage = container.db_manager.collection("luggage").find_one(
            {"luggage_id": result["predicted_luggage_id"]}, {"_id": 0}
        )
        if matched_luggage:
            matched_luggage["images"] = list(
                container.db_manager.collection("luggage_images")
                .find({"luggage_id": result["predicted_luggage_id"]}, {"_id": 0})
            )

    now = datetime.now(timezone.utc).isoformat()
    record = {
        "identification_id": f"idn_{uuid.uuid4().hex[:12]}",
        "source": source_label,
        "predicted_luggage_id": result["predicted_luggage_id"],
        "best_candidate_id": result["best_candidate_id"],
        "status": result["status"],
        "visual_similarity": result["visual_similarity"],
        "tactile_similarity": result["tactile_similarity"],
        "final_similarity": result["final_similarity"],
        "matching_method": result["matching_method"],
        "created_at": now,
    }
    container.db_manager.collection("identification_results").insert_one(record)
    record.pop("_id", None)

    return {
        **record,
        "score_type": result["score_type"],
        "candidates": result["candidates"],
        "matched_luggage": matched_luggage,
    }


@router.post("/identification/compare")
async def compare_with_registered_luggage(
    luggage_id: str = Form(...),
    file: UploadFile = File(...),
    tactile_json: Optional[str] = Form(default=None),
    container: AppContainer = Depends(require_db),
):
    if not container.feature_service.model_loaded:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Visual feature extractor is unavailable.",
        )
    feat_doc = container.db_manager.collection("luggage_features").find_one(
        {"luggage_id": luggage_id}, {"_id": 0}
    )
    if not feat_doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Registered luggage features not found.")

    raw_bytes, _ = await read_validated_upload(
        file, container.settings.allowed_image_extensions, container.settings.max_upload_mb, "image"
    )
    query_emb = container.feature_service.extract_visual_embedding_from_bytes(raw_bytes)
    tactile_vec = None
    if tactile_json:
        attrs = TactileAttributes(**json.loads(tactile_json)).model_dump()
        tactile_vec = container.feature_service.encode_tactile(attrs)

    cfg = container.get_runtime_settings()["identification"]
    target_gallery = [
        {
            "luggage_id": luggage_id,
            "embeddings": [v["embedding"] for v in feat_doc.get("visual_embeddings", []) if v.get("embedding")],
            "representative_embedding": feat_doc.get("representative_embedding") or [],
            "tactile_encoded": feat_doc.get("tactile_encoded"),
        }
    ]
    return container.identification_service.identify(
        query_embedding=query_emb,
        gallery_records=target_gallery,
        tactile_input=tactile_vec,
        use_multimodal=bool(tactile_vec),
        aggregation=str(cfg.get("aggregation", "max")),
        unknown_threshold=float(cfg.get("unknown_threshold", 0.45)),
        uncertainty_margin=0.0,
        visual_weight=float(cfg.get("weights", {}).get("visual", 0.8)),
        tactile_weight=float(cfg.get("weights", {}).get("tactile", 0.2)),
    )


@router.post("/identification/siamese-compare")
async def siamese_compare_images(
    file1: UploadFile = File(...),
    file2: UploadFile = File(...),
    threshold: Optional[float] = Form(default=None),
    container: AppContainer = Depends(require_db),
):
    if not container.siamese_service.loaded:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Siamese network checkpoint is unavailable.",
        )
    b1, _ = await read_validated_upload(
        file1, container.settings.allowed_image_extensions, container.settings.max_upload_mb, "image"
    )
    b2, _ = await read_validated_upload(
        file2, container.settings.allowed_image_extensions, container.settings.max_upload_mb, "image"
    )
    return container.siamese_service.compare_images(b1, b2, threshold=threshold)


# ---------------------------------------------------------------------------
# Tracking Endpoints (Module 5)
# ---------------------------------------------------------------------------

@router.post("/tracking/start")
def start_tracking(
    payload: TrackingStartRequest,
    container: AppContainer = Depends(require_db),
):
    if not container.detection_service.loaded:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="YOLOv8 tracker is unavailable.",
        )
    cfg = container.get_runtime_settings()
    conf = payload.confidence_threshold or float(cfg["detection"].get("confidence_threshold", 0.25))
    id_cfg = cfg["identification"]
    session = container.tracking_service.start_session(
        gallery_records=container.get_gallery_records(),
        target_luggage_id=payload.target_luggage_id,
        confidence_threshold=conf,
        unknown_threshold=float(id_cfg.get("unknown_threshold", 0.45)),
        uncertainty_margin=float(id_cfg.get("uncertainty_margin", 0.03)),
    )
    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "session_id": session.session_id,
        "target_luggage_id": payload.target_luggage_id,
        "status": "active",
        "started_at": now,
        "stopped_at": None,
        "frames_processed": 0,
    }
    container.db_manager.collection("tracking_sessions").insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.post("/tracking/stop")
def stop_tracking(
    payload: TrackingStopRequest,
    container: AppContainer = Depends(require_db),
):
    container.tracking_service.stop_session(payload.session_id)
    now = datetime.now(timezone.utc).isoformat()
    res = container.db_manager.collection("tracking_sessions").update_one(
        {"session_id": payload.session_id},
        {"$set": {"status": "stopped", "stopped_at": now}},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tracking session not found.")
    return {"session_id": payload.session_id, "status": "stopped", "stopped_at": now}


@router.post("/tracking/video")
async def track_video(
    file: UploadFile = File(...),
    target_luggage_id: Optional[str] = Form(default=None),
    confidence_threshold: Optional[float] = Form(default=None),
    max_frames: int = Form(default=40),
    sample_stride: int = Form(default=3),
    container: AppContainer = Depends(require_db),
):
    if not container.detection_service.loaded:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="YOLOv8 tracker is unavailable.",
        )
    raw_bytes, ext = await read_validated_upload(
        file, container.settings.allowed_video_extensions, container.settings.max_upload_mb, "video"
    )
    video_dir = safe_resolve_within(container.settings.resolved_storage_dir, "videos")
    video_dir.mkdir(parents=True, exist_ok=True)
    fname = sanitize_filename(file.filename, fallback_ext=ext)
    vpath = safe_resolve_within(video_dir, fname)
    vpath.write_bytes(raw_bytes)

    cfg = container.get_runtime_settings()
    conf = confidence_threshold if confidence_threshold is not None else float(
        cfg["detection"].get("confidence_threshold", 0.25)
    )
    id_cfg = cfg["identification"]
    res = container.tracking_service.track_video_file(
        video_path=vpath,
        gallery_records=container.get_gallery_records(),
        target_luggage_id=target_luggage_id,
        confidence_threshold=conf,
        unknown_threshold=float(id_cfg.get("unknown_threshold", 0.45)),
        uncertainty_margin=float(id_cfg.get("uncertainty_margin", 0.03)),
        max_frames=min(max(max_frames, 1), 120),
        sample_stride=max(sample_stride, 1),
    )

    now = datetime.now(timezone.utc).isoformat()
    container.db_manager.collection("tracking_sessions").insert_one(
        {
            "session_id": res["session_id"],
            "target_luggage_id": target_luggage_id,
            "filename": fname,
            "status": "completed",
            "started_at": now,
            "stopped_at": now,
            "frames_processed": res["frames_processed"],
            "unique_track_count": res["unique_track_count"],
        }
    )

    events_col = container.db_manager.collection("tracking_events")
    for fr in res["frames"]:
        for trk in fr["tracks"]:
            events_col.insert_one(
                {
                    "event_id": f"tev_{uuid.uuid4().hex[:12]}",
                    "session_id": res["session_id"],
                    "frame_index": fr["frame_index"],
                    "timestamp_sec": fr["timestamp_sec"],
                    **trk,
                    "created_at": now,
                }
            )

    return res


@router.get("/tracking/history")
def tracking_history(
    session_id: Optional[str] = None,
    limit: int = 100,
    container: AppContainer = Depends(require_db),
):
    sess_query = {"session_id": session_id} if session_id else {}
    sessions = list(
        container.db_manager.collection("tracking_sessions")
        .find(sess_query, {"_id": 0})
        .sort("started_at", -1)
        .limit(20)
    )
    events = list(
        container.db_manager.collection("tracking_events")
        .find(sess_query, {"_id": 0})
        .sort("created_at", -1)
        .limit(min(max(limit, 1), 500))
    )
    return {"sessions": sessions, "events": events}
