"""WebSocket endpoint for real-time webcam/frame detection, tracking, and audio guidance."""
from __future__ import annotations

import base64
import logging
import uuid
from datetime import datetime, timezone

import cv2
import numpy as np
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter(tags=["Live WebSocket"])
logger = logging.getLogger("smart_luggage.ws")


@router.websocket("/ws/live")
async def live_vision_websocket(websocket: WebSocket):
    await websocket.accept()
    container = websocket.app.state.container
    tracking_session = None

    try:
        while True:
            payload = await websocket.receive_json()
            mode = payload.get("mode", "detect")
            target_luggage_id = payload.get("target_luggage_id")
            frame_b64 = payload.get("frame_base64", "")
            confidence = float(payload.get("confidence_threshold", 0.25))

            if not frame_b64:
                await websocket.send_json({"error": "Missing frame_base64 payload."})
                continue

            if "," in frame_b64:
                frame_b64 = frame_b64.split(",", 1)[1]
            try:
                raw_bytes = base64.b64decode(frame_b64)
                arr = np.frombuffer(raw_bytes, dtype=np.uint8)
                frame_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
                if frame_bgr is None:
                    await websocket.send_json({"error": "Invalid frame image encoding."})
                    continue
            except Exception:
                await websocket.send_json({"error": "Failed to decode frame_base64."})
                continue

            if not container.detection_service.loaded:
                await websocket.send_json(
                    {"error": "YOLOv8 detector unavailable.", "model_available": False}
                )
                continue

            if mode == "track":
                if tracking_session is None or tracking_session.target_luggage_id != target_luggage_id:
                    cfg = container.get_runtime_settings()["identification"]
                    tracking_session = container.tracking_service.start_session(
                        gallery_records=container.get_gallery_records(),
                        target_luggage_id=target_luggage_id,
                        confidence_threshold=confidence,
                        unknown_threshold=float(cfg.get("unknown_threshold", 0.45)),
                        uncertainty_margin=float(cfg.get("uncertainty_margin", 0.03)),
                    )
                res = tracking_session.process_frame(frame_bgr)
                audio_alert = None

                # Generate audio guidance for target or unknown/lost events with cooldown
                tracks = res.get("tracks", [])
                target_track = next((t for t in tracks if t.get("is_target_luggage")), None)
                if target_track:
                    msg, prio = container.audio_service.build_message(
                        event_type=target_track["position"].lower(),
                        position=target_track["position"],
                        direction=target_track["direction"],
                    )
                    sk = ("track_target", target_track["position"], target_track["direction"])
                    ok, reason = container.audio_service.controller.should_announce(msg, sk, prio)
                    if ok:
                        tts = container.audio_service.synthesize_audio(msg)
                        container.audio_service.controller.record(msg, sk)
                        audio_alert = {"message": msg, "audio_url": tts.get("audio_url"), "reason": reason}
                        if container.db_manager.is_connected:
                            container.db_manager.collection("audio_events").insert_one(
                                {
                                    "audio_event_id": f"aud_{uuid.uuid4().hex[:12]}",
                                    "event_type": target_track["position"].lower(),
                                    "luggage_id": target_luggage_id,
                                    "position": target_track["position"],
                                    "direction": target_track["direction"],
                                    "message": msg,
                                    "priority": prio,
                                    "announced": bool(tts.get("generated")),
                                    "trigger_reason": reason,
                                    "engine_used": tts.get("engine_used"),
                                    "audio_url": tts.get("audio_url"),
                                    "format": tts.get("format"),
                                    "created_at": datetime.now(timezone.utc).isoformat(),
                                }
                            )
                await websocket.send_json({"mode": "track", **res, "audio_alert": audio_alert})
            else:
                res = container.detection_service.detect_frame_bgr(
                    frame_bgr, confidence_threshold=confidence, save_crops=True, annotate=True
                )
                await websocket.send_json({"mode": "detect", **res})
    except WebSocketDisconnect:
        if tracking_session is not None:
            container.tracking_service.stop_session(tracking_session.session_id)
        logger.info("Live WebSocket disconnected.")
