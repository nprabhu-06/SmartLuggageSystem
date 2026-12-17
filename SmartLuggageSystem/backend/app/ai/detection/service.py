"""Module 4: YOLOv8 Luggage Object Detection Service."""
from __future__ import annotations

import base64
import logging
import uuid
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from ultralytics import YOLO

logger = logging.getLogger("smart_luggage.ai.detection")


def compute_horizontal_zone(xmin: int, xmax: int, frame_width: int) -> tuple[float, float, str]:
    cx = (xmin + xmax) / 2.0
    norm_cx = cx / max(frame_width, 1)
    if norm_cx < 0.33:
        zone = "LEFT"
    elif norm_cx < 0.66:
        zone = "CENTER"
    else:
        zone = "RIGHT"
    return cx, norm_cx, zone


class DetectionService:
    TARGET_LABELS = {"suitcase", "backpack"}

    def __init__(self, model_path: Path, crops_dir: Path) -> None:
        self.model_path = model_path
        self.crops_dir = crops_dir
        self.crops_dir.mkdir(parents=True, exist_ok=True)
        self.model: YOLO | None = None
        self.loaded = False
        self.load_error: str | None = None
        self.target_class_ids: dict[int, str] = {}

    def load(self) -> None:
        if not self.model_path.exists():
            self.load_error = f"YOLO weights not found: {self.model_path}"
            self.loaded = False
            return
        try:
            model = YOLO(str(self.model_path))
            names = model.names or {}
            self.target_class_ids = {
                int(cid): str(name)
                for cid, name in names.items()
                if str(name).lower() in self.TARGET_LABELS
            }
            self.model = model
            self.loaded = True
            self.load_error = None
            logger.info("YOLOv8n loaded cleanly with target classes: %s", self.target_class_ids)
        except Exception as exc:
            self.loaded = False
            self.load_error = str(exc)
            logger.error("Failed to load YOLO detector: %s", exc)

    def detect_frame_bgr(
        self,
        frame_bgr: np.ndarray,
        confidence_threshold: float = 0.25,
        save_crops: bool = True,
        annotate: bool = True,
    ) -> dict[str, Any]:
        if not self.loaded or self.model is None:
            raise RuntimeError(self.load_error or "Object detection model is unavailable.")

        height, width = frame_bgr.shape[:2]
        result = self.model(frame_bgr, conf=confidence_threshold, verbose=False)[0]
        detections: list[dict[str, Any]] = []
        annotated = frame_bgr.copy() if annotate else None

        if result.boxes is not None:
            for idx, box in enumerate(result.boxes):
                cls_id = int(box.cls[0].item())
                if cls_id not in self.target_class_ids:
                    continue
                conf = float(box.conf[0].item())
                if conf < confidence_threshold:
                    continue
                x1, y1, x2, y2 = [int(v) for v in box.xyxy[0].cpu().numpy().tolist()]
                x1 = max(0, min(x1, width - 1))
                y1 = max(0, min(y1, height - 1))
                x2 = max(x1 + 1, min(x2, width))
                y2 = max(y1 + 1, min(y2, height))

                cx, norm_cx, zone = compute_horizontal_zone(x1, x2, width)
                cy = (y1 + y2) / 2.0
                rel_area = float((x2 - x1) * (y2 - y1)) / float(max(width * height, 1))
                class_label = self.target_class_ids[cls_id]

                crop_filename = None
                if save_crops:
                    crop_bgr = frame_bgr[y1:y2, x1:x2]
                    if crop_bgr.size > 0:
                        crop_filename = f"crop_{uuid.uuid4().hex[:12]}.png"
                        cv2.imwrite(str(self.crops_dir / crop_filename), crop_bgr)

                detections.append(
                    {
                        "detection_index": len(detections),
                        "bbox": [x1, y1, x2, y2],
                        "confidence": round(conf, 4),
                        "class_id": cls_id,
                        "class_label": class_label,
                        "center": [round(cx, 2), round(cy, 2)],
                        "normalized_cx": round(norm_cx, 4),
                        "position": zone,
                        "relative_area": round(rel_area, 4),
                        "crop_filename": crop_filename,
                        "crop_url": f"/api/storage/crops/{crop_filename}" if crop_filename else None,
                    }
                )

                if annotated is not None:
                    color = (16, 185, 129) if class_label == "suitcase" else (14, 165, 233)
                    cv2.rectangle(annotated, (x1, y1), (x2, y2), color, 2)
                    label = f"{class_label} {conf:.2f} | {zone}"
                    cv2.putText(
                        annotated,
                        label,
                        (x1, max(20, y1 - 8)),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.55,
                        color,
                        2,
                    )

        annotated_b64 = None
        if annotated is not None:
            ok, buf = cv2.imencode(".jpg", annotated)
            if ok:
                annotated_b64 = "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")

        return {
            "frame_width": width,
            "frame_height": height,
            "count": len(detections),
            "detections": detections,
            "annotated_image_base64": annotated_b64,
        }

    def detect_image_bytes(
        self, image_bytes: bytes, confidence_threshold: float = 0.25
    ) -> dict[str, Any]:
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if bgr is None:
            raise ValueError("Unable to decode uploaded image.")
        return self.detect_frame_bgr(bgr, confidence_threshold=confidence_threshold)

    def detect_video_file(
        self,
        video_path: Path,
        confidence_threshold: float = 0.25,
        max_frames: int = 60,
        sample_stride: int | None = None,
        feature_service: Any = None,
        identification_service: Any = None,
        gallery_records: list[dict[str, Any]] | None = None,
        unknown_threshold: float = 0.45,
        uncertainty_margin: float = 0.03,
    ) -> dict[str, Any]:
        if not self.loaded or self.model is None:
            raise RuntimeError(self.load_error or "Object detection model is unavailable.")
        cap = cv2.VideoCapture(str(video_path))
        if not cap.isOpened():
            raise ValueError("Unable to open uploaded video file.")

        fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)

        effective_stride = sample_stride
        if effective_stride is None or effective_stride <= 0:
            effective_stride = max(1, total_frames // max(max_frames, 1)) if total_frames > 0 else 4

        frames_analyzed = []
        frame_idx = 0
        processed = 0
        total_detections = 0

        try:
            while processed < max_frames:
                ret, frame = cap.read()
                if not ret:
                    break
                if width == 0 or height == 0:
                    height, width = frame.shape[:2]
                if frame_idx % effective_stride == 0:
                    res = self.detect_frame_bgr(
                        frame,
                        confidence_threshold=confidence_threshold,
                        save_crops=True,
                        annotate=False,
                    )
                    # Identify each detected crop against registered luggage when gallery is available
                    if (
                        feature_service is not None
                        and identification_service is not None
                        and feature_service.model_loaded
                        and gallery_records
                    ):
                        for det in res["detections"]:
                            x1, y1, x2, y2 = det["bbox"]
                            crop = frame[y1:y2, x1:x2]
                            if crop.size > 0:
                                emb = feature_service.extract_visual_embedding_from_bgr(crop)
                                id_res = identification_service.identify(
                                    query_embedding=emb,
                                    gallery_records=gallery_records,
                                    use_multimodal=False,
                                    unknown_threshold=unknown_threshold,
                                    uncertainty_margin=uncertainty_margin,
                                )
                                det["predicted_luggage_id"] = id_res["predicted_luggage_id"]
                                det["identification_status"] = id_res["status"]
                                det["similarity"] = id_res["final_similarity"]
                                det["is_registered"] = id_res["status"] == "IDENTIFIED"
                            else:
                                det["predicted_luggage_id"] = "UNKNOWN"
                                det["identification_status"] = "UNKNOWN"
                                det["similarity"] = 0.0
                                det["is_registered"] = False

                    total_detections += res["count"]
                    frames_analyzed.append(
                        {
                            "frame_index": frame_idx,
                            "timestamp_sec": round(frame_idx / max(fps, 1.0), 3),
                            "count": res["count"],
                            "detections": res["detections"],
                        }
                    )
                    processed += 1
                frame_idx += 1
        finally:
            cap.release()

        duration_sec = round(total_frames / max(fps, 1.0), 2) if total_frames > 0 else (
            frames_analyzed[-1]["timestamp_sec"] if frames_analyzed else 0.0
        )
        return {
            "fps": round(fps, 2),
            "frame_width": width,
            "frame_height": height,
            "total_frames": total_frames,
            "duration_sec": duration_sec,
            "sample_stride": effective_stride,
            "frames_processed": processed,
            "total_detections": total_detections,
            "frames": frames_analyzed,
        }
