"""Module 5: Multi-Object Tracking (ByteTrack) and Temporal Re-ID Service."""
from __future__ import annotations

import base64
import logging
import uuid
from collections import defaultdict, deque
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from app.ai.detection.service import DetectionService, compute_horizontal_zone
from app.ai.feature_extraction.service import FeatureExtractionService
from app.ai.identification.service import IdentificationService

logger = logging.getLogger("smart_luggage.ai.tracking")


class LuggageTrackerHistory:
    def __init__(self, history_size: int = 12) -> None:
        self.cx_history: deque[float] = deque(maxlen=history_size)
        self.area_history: deque[float] = deque(maxlen=history_size)
        self.last_bbox: list[int] | None = None
        self.last_seen_frame: int = -1
        self.active: bool = True

    def add(self, bbox: list[int], norm_cx: float, rel_area: float, frame_idx: int) -> None:
        self.cx_history.append(norm_cx)
        self.area_history.append(rel_area)
        self.last_bbox = bbox
        self.last_seen_frame = frame_idx
        self.active = True

    def get_direction(self) -> str:
        if len(self.cx_history) < 3:
            return "STABLE"
        x = np.arange(len(self.cx_history))
        cx_slope, _ = np.polyfit(x, list(self.cx_history), 1)
        area_slope, _ = np.polyfit(x, list(self.area_history), 1)
        if area_slope > 0.004:
            return "APPROACHING"
        if area_slope < -0.004:
            return "MOVING_AWAY"
        if cx_slope > 0.005:
            return "MOVING_RIGHT"
        if cx_slope < -0.005:
            return "MOVING_LEFT"
        return "STABLE"


class TemporalReIDManager:
    def __init__(
        self,
        feature_service: FeatureExtractionService,
        identification_service: IdentificationService,
        gallery_records: list[dict[str, Any]],
        unknown_threshold: float = 0.45,
        uncertainty_margin: float = 0.03,
    ) -> None:
        self.feature_service = feature_service
        self.identification_service = identification_service
        self.gallery_records = gallery_records
        self.unknown_threshold = unknown_threshold
        self.uncertainty_margin = uncertainty_margin
        self.evidence: dict[int, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))

    def update_and_predict(self, track_id: int, crop_bgr: np.ndarray) -> dict[str, Any]:
        if not self.gallery_records or not self.feature_service.model_loaded:
            return {
                "registered_luggage_id": None,
                "identification_status": "UNKNOWN",
                "similarity": 0.0,
            }

        emb = self.feature_service.extract_visual_embedding_from_bgr(crop_bgr)
        res = self.identification_service.identify(
            query_embedding=emb,
            gallery_records=self.gallery_records,
            use_multimodal=False,
            unknown_threshold=self.unknown_threshold,
            uncertainty_margin=self.uncertainty_margin,
        )
        for cand in res.get("candidates", []):
            self.evidence[track_id][cand["luggage_id"]].append(cand["visual_similarity"])

        if not self.evidence[track_id]:
            return {
                "registered_luggage_id": None,
                "identification_status": "UNKNOWN",
                "similarity": 0.0,
            }

        averaged = {
            bag_id: float(np.mean(scores[-5:]))
            for bag_id, scores in self.evidence[track_id].items()
        }
        ranked = sorted(averaged.items(), key=lambda x: x[1], reverse=True)
        best_id, best_score = ranked[0]

        if best_score < self.unknown_threshold:
            return {
                "registered_luggage_id": None,
                "identification_status": "UNKNOWN",
                "similarity": round(best_score, 4),
            }
        if len(ranked) > 1 and (best_score - ranked[1][1]) < self.uncertainty_margin:
            return {
                "registered_luggage_id": None,
                "identification_status": "UNCERTAIN",
                "similarity": round(best_score, 4),
            }
        return {
            "registered_luggage_id": best_id,
            "identification_status": "IDENTIFIED",
            "similarity": round(best_score, 4),
        }


class TrackingSessionState:
    """Maintains per-session ByteTrack & temporal Re-ID state for live frame streaming."""

    def __init__(
        self,
        session_id: str,
        target_luggage_id: str | None,
        detection_service: DetectionService,
        feature_service: FeatureExtractionService,
        identification_service: IdentificationService,
        gallery_records: list[dict[str, Any]],
        confidence_threshold: float = 0.25,
        unknown_threshold: float = 0.45,
        uncertainty_margin: float = 0.03,
    ) -> None:
        self.session_id = session_id
        self.target_luggage_id = target_luggage_id
        self.detection_service = detection_service
        self.confidence_threshold = confidence_threshold
        self.tracker_history: dict[int, LuggageTrackerHistory] = {}
        self.reid = TemporalReIDManager(
            feature_service=feature_service,
            identification_service=identification_service,
            gallery_records=gallery_records,
            unknown_threshold=unknown_threshold,
            uncertainty_margin=uncertainty_margin,
        )
        self.frame_index = 0
        self.seen_before: set[int] = set()
        self.lost_tracks: set[int] = set()

    def process_frame(
        self,
        frame_bgr: np.ndarray,
        timestamp_sec: float | None = None,
        include_annotated: bool = True,
    ) -> dict[str, Any]:
        if not self.detection_service.loaded or self.detection_service.model is None:
            raise RuntimeError(self.detection_service.load_error or "YOLO model unavailable.")

        h, w = frame_bgr.shape[:2]
        result = self.detection_service.model.track(
            frame_bgr,
            persist=True,
            tracker="bytetrack.yaml",
            conf=self.confidence_threshold,
            verbose=False,
        )[0]

        annotated = frame_bgr.copy()
        active_ids: set[int] = set()
        tracks_out: list[dict[str, Any]] = []
        lifecycle_events: list[dict[str, Any]] = []

        if result.boxes is not None:
            boxes = result.boxes.xyxy.cpu().numpy().astype(int)
            confs = result.boxes.conf.cpu().numpy()
            clss = result.boxes.cls.cpu().numpy().astype(int)
            ids = (
                result.boxes.id.cpu().numpy().astype(int)
                if result.boxes.id is not None
                else np.arange(1, len(boxes) + 1)
            )

            for box, raw_tid, conf, cls_id in zip(boxes, ids, confs, clss):
                if cls_id not in self.detection_service.target_class_ids:
                    continue
                tid = int(raw_tid)
                x1, y1, x2, y2 = [int(v) for v in box]
                x1, y1 = max(0, x1), max(0, y1)
                x2, y2 = min(w, max(x1 + 1, x2)), min(h, max(y1 + 1, y2))
                cx, norm_cx, zone = compute_horizontal_zone(x1, x2, w)
                rel_area = float((x2 - x1) * (y2 - y1)) / float(max(w * h, 1))

                if tid not in self.tracker_history:
                    self.tracker_history[tid] = LuggageTrackerHistory()
                elif tid in self.lost_tracks:
                    self.lost_tracks.discard(tid)
                    lifecycle_events.append({"track_label": f"TRACK_{tid:03d}", "event": "REAPPEARED"})

                self.tracker_history[tid].add([x1, y1, x2, y2], norm_cx, rel_area, self.frame_index)
                direction = self.tracker_history[tid].get_direction()
                active_ids.add(tid)
                self.seen_before.add(tid)

                crop = frame_bgr[y1:y2, x1:x2]
                reid_res = self.reid.update_and_predict(tid, crop) if crop.size > 0 else {
                    "registered_luggage_id": None,
                    "identification_status": "UNKNOWN",
                    "similarity": 0.0,
                }
                reg_id = reid_res["registered_luggage_id"]
                is_target = bool(self.target_luggage_id and reg_id == self.target_luggage_id)
                track_label = f"TRACK_{tid:03d}"

                color = (16, 185, 129) if is_target else (59, 130, 246) if reg_id else (245, 158, 11)
                cv2.rectangle(annotated, (x1, y1), (x2, y2), color, 2)
                id_text = reg_id if reg_id else reid_res["identification_status"]
                cv2.putText(
                    annotated,
                    f"{track_label} -> {id_text} ({reid_res['similarity']:.2f}) | {zone} | {direction}",
                    (x1, max(20, y1 - 8)),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.5,
                    color,
                    2,
                )

                tracks_out.append(
                    {
                        "track_id": tid,
                        "track_label": track_label,
                        "registered_luggage_id": reg_id,
                        "identification_status": reid_res["identification_status"],
                        "similarity": reid_res["similarity"],
                        "is_registered_luggage": reid_res["identification_status"] == "IDENTIFIED",
                        "is_target_luggage": is_target,
                        "class_label": self.detection_service.target_class_ids[cls_id],
                        "confidence": round(float(conf), 4),
                        "bbox": [x1, y1, x2, y2],
                        "position": zone,
                        "normalized_cx": round(norm_cx, 4),
                        "direction": direction,
                    }
                )

        # Detect tracks lost for >= 3 consecutive frames
        for tid, hist in self.tracker_history.items():
            if tid not in active_ids and hist.active and (self.frame_index - hist.last_seen_frame) >= 3:
                hist.active = False
                self.lost_tracks.add(tid)
                lifecycle_events.append({"track_label": f"TRACK_{tid:03d}", "event": "LOST"})

        annotated_b64 = None
        if include_annotated:
            ok, buf = cv2.imencode(".jpg", annotated)
            if ok:
                annotated_b64 = "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")

        ts = timestamp_sec if timestamp_sec is not None else round(self.frame_index * 0.1, 3)
        out = {
            "session_id": self.session_id,
            "frame_index": self.frame_index,
            "timestamp_sec": ts,
            "tracks": tracks_out,
            "lifecycle_events": lifecycle_events,
            "annotated_image_base64": annotated_b64,
        }
        self.frame_index += 1
        return out


class TrackingService:
    def __init__(
        self,
        detection_service: DetectionService,
        feature_service: FeatureExtractionService,
        identification_service: IdentificationService,
    ) -> None:
        self.detection_service = detection_service
        self.feature_service = feature_service
        self.identification_service = identification_service
        self.sessions: dict[str, TrackingSessionState] = {}

    def start_session(
        self,
        gallery_records: list[dict[str, Any]],
        target_luggage_id: str | None = None,
        confidence_threshold: float = 0.25,
        unknown_threshold: float = 0.45,
        uncertainty_margin: float = 0.03,
    ) -> TrackingSessionState:
        # Reset YOLO predictor trackers so each new video/session begins with clean ByteTrack state
        model = self.detection_service.model
        if model is not None and getattr(model, "predictor", None) is not None:
            if hasattr(model.predictor, "trackers"):
                model.predictor.trackers = []

        sid = f"trk_{uuid.uuid4().hex[:12]}"
        state = TrackingSessionState(
            session_id=sid,
            target_luggage_id=target_luggage_id,
            detection_service=self.detection_service,
            feature_service=self.feature_service,
            identification_service=self.identification_service,
            gallery_records=gallery_records,
            confidence_threshold=confidence_threshold,
            unknown_threshold=unknown_threshold,
            uncertainty_margin=uncertainty_margin,
        )
        self.sessions[sid] = state
        return state

    def stop_session(self, session_id: str) -> bool:
        return self.sessions.pop(session_id, None) is not None

    def track_video_file(
        self,
        video_path: Path,
        gallery_records: list[dict[str, Any]],
        target_luggage_id: str | None = None,
        confidence_threshold: float = 0.25,
        unknown_threshold: float = 0.45,
        uncertainty_margin: float = 0.03,
        max_frames: int = 80,
        sample_stride: int | None = None,
    ) -> dict[str, Any]:
        session = self.start_session(
            gallery_records=gallery_records,
            target_luggage_id=target_luggage_id,
            confidence_threshold=confidence_threshold,
            unknown_threshold=unknown_threshold,
            uncertainty_margin=uncertainty_margin,
        )
        cap = cv2.VideoCapture(str(video_path))
        if not cap.isOpened():
            self.stop_session(session.session_id)
            raise ValueError("Unable to open uploaded video file for tracking.")

        fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        effective_stride = sample_stride
        if effective_stride is None or effective_stride <= 0:
            effective_stride = max(1, total_frames // max(max_frames, 1)) if total_frames > 0 else 3

        frames_out = []
        raw_idx = 0
        processed = 0
        try:
            while processed < max_frames:
                ret, frame = cap.read()
                if not ret:
                    break
                if width == 0 or height == 0:
                    height, width = frame.shape[:2]
                if raw_idx % effective_stride == 0:
                    frame_res = session.process_frame(
                        frame,
                        timestamp_sec=round(raw_idx / max(fps, 1.0), 3),
                        include_annotated=False,
                    )
                    frames_out.append(frame_res)
                    processed += 1
                raw_idx += 1
        finally:
            cap.release()

        duration_sec = round(total_frames / max(fps, 1.0), 2) if total_frames > 0 else (
            frames_out[-1]["timestamp_sec"] if frames_out else 0.0
        )
        return {
            "session_id": session.session_id,
            "fps": round(fps, 2),
            "frame_width": width,
            "frame_height": height,
            "total_frames": total_frames,
            "duration_sec": duration_sec,
            "sample_stride": effective_stride,
            "frames_processed": processed,
            "unique_track_count": len(session.seen_before),
            "frames": frames_out,
        }
