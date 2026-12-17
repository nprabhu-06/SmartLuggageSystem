"""Comprehensive unit & integration tests for AI modules and FastAPI backend."""
from __future__ import annotations

import io
import json
from pathlib import Path

import cv2
import mongomock
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.ai.audio.service import AudioAnnouncementController, AudioGuidanceService
from app.ai.detection.service import compute_horizontal_zone
from app.ai.tracking.service import LuggageTrackerHistory
from app.core.config import Settings
from app.database.seed import seed_database_from_artifacts
from app.main import create_app


def make_test_png_bytes(color_bgr=(40, 80, 160), size=(320, 320)) -> bytes:
    img = np.full((size[1], size[0], 3), color_bgr, dtype=np.uint8)
    cv2.rectangle(img, (60, 50), (260, 270), (220, 220, 220), 4)
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


def make_test_video_bytes(num_frames: int = 8, size=(320, 240)) -> bytes:
    import tempfile

    with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tmp:
        tmp_path = Path(tmp.name)
    try:
        fourcc = cv2.VideoWriter_fourcc(*"mp4v")
        writer = cv2.VideoWriter(str(tmp_path), fourcc, 10.0, size)
        for i in range(num_frames):
            frame = np.zeros((size[1], size[0], 3), dtype=np.uint8)
            x = 20 + i * 25
            cv2.rectangle(frame, (x, 40), (x + 90, 190), (200, 150, 90), -1)
            writer.write(frame)
        writer.release()
        return tmp_path.read_bytes()
    finally:
        tmp_path.unlink(missing_ok=True)


@pytest.fixture(scope="module")
def client_and_app(tmp_path_factory):
    tmp_dir = tmp_path_factory.mktemp("luggage_test_data")
    cfg = Settings(
        storage_dir=str(tmp_dir / "storage"),
        artifacts_dir=str(tmp_dir / "artifacts"),
        allow_mongomock_fallback=True,
    )
    app = create_app(settings=cfg, load_models=True, connect_db=False)
    with TestClient(app) as client:
        container = app.state.container
        container.db_manager.connect_with_client(mongomock.MongoClient(), mode="mongomock_test")
        seed_database_from_artifacts(container.db_manager, cfg)
        yield client, container


def test_models_loaded_and_dimensions(client_and_app):
    client, container = client_and_app
    res = client.get("/api/models/status")
    assert res.status_code == 200
    data = res.json()
    assert data["feature_extractor"]["loaded"] is True
    assert data["feature_extractor"]["embedding_dim"] == 2048
    assert data["siamese_network"]["loaded"] is True
    assert data["siamese_network"]["embedding_dim"] == 256
    assert data["object_detector"]["loaded"] is True
    assert "suitcase" in data["object_detector"]["target_classes"]

    # Check visual embedding dimension and L2 normalization
    emb = container.feature_service.extract_visual_embedding_from_bytes(make_test_png_bytes())
    assert emb.shape == (2048,)
    assert abs(float(np.linalg.norm(emb)) - 1.0) < 1e-4

    # Check Siamese embedding dimension and L2 normalization
    s_emb = container.siamese_service.embed_bytes(make_test_png_bytes())
    assert s_emb.shape == (256,)
    assert abs(float(np.linalg.norm(s_emb)) - 1.0) < 1e-4


def test_identification_unknown_and_tactile_encoding(client_and_app):
    _, container = client_and_app
    # Deterministic tactile encoding without inventing fields
    assert container.feature_service.encode_tactile({}) is None
    vec = container.feature_service.encode_tactile(
        {"material": "fabric", "surface": "rough", "handle_type": "telescopic", "wheels": 4, "shape": "rectangular", "strap": "yes"}
    )
    assert vec is not None and len(vec) == 12
    assert vec == [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0, 1.0, 1.0]

    # Orthogonal embedding should be rejected as UNKNOWN
    gallery = container.get_gallery_records()
    assert len(gallery) >= 7
    fake_emb = np.zeros(2048, dtype=np.float64)
    pred = container.identification_service.identify(
        query_embedding=fake_emb,
        gallery_records=gallery,
        use_multimodal=False,
        unknown_threshold=0.45,
    )
    assert pred["status"] == "UNKNOWN"
    assert pred["predicted_luggage_id"] == "UNKNOWN"


def test_horizontal_zones_and_tracker_history():
    assert compute_horizontal_zone(10, 50, 300)[2] == "LEFT"
    assert compute_horizontal_zone(120, 180, 300)[2] == "CENTER"
    assert compute_horizontal_zone(240, 290, 300)[2] == "RIGHT"

    hist = LuggageTrackerHistory()
    for i in range(5):
        hist.add([10 + i * 20, 10, 60 + i * 20, 60], 0.1 + i * 0.1, 0.05, i)
    assert hist.get_direction() == "MOVING_RIGHT"

    hist_app = LuggageTrackerHistory()
    for i in range(5):
        hist_app.add([100, 10, 180, 80], 0.45, 0.05 + i * 0.02, i)
    assert hist_app.get_direction() == "APPROACHING"


def test_audio_controller_and_synthesis(tmp_path):
    ctrl = AudioAnnouncementController(cooldown_seconds=4.0)
    ok, _ = ctrl.should_announce("Msg 1", ("LEFT",), "normal", now_ts=10.0)
    assert ok is True
    ctrl.record("Msg 1", ("LEFT",), now_ts=10.0)

    ok_repeat, reason = ctrl.should_announce("Msg 1", ("LEFT",), "normal", now_ts=11.0)
    assert ok_repeat is False and reason == "cooldown_suppressed"

    ok_after, _ = ctrl.should_announce("Msg 1", ("LEFT",), "normal", now_ts=15.0)
    assert ok_after is True

    audio_svc = AudioGuidanceService(audio_dir=tmp_path / "audio")
    msg, prio = audio_svc.build_message("unknown")
    assert "unidentified" in msg.lower() and prio == "high"
    # Test offline pyttsx3 synthesis directly
    res = audio_svc.synthesize_audio("Test luggage guidance.", engine="pyttsx3")
    assert res["generated"] is True
    assert (tmp_path / "audio" / res["filename"]).exists()


def test_full_api_workflow(client_and_app):
    client, _ = client_and_app
    png1 = make_test_png_bytes((20, 40, 200))
    png2 = make_test_png_bytes((200, 40, 20))

    # 1. Health & System Status
    assert client.get("/api/health").json()["database_connected"] is True
    sys_status = client.get("/api/system/status").json()
    assert sys_status["counts"]["registered_luggage"] == 7

    # 2. Register new luggage with image & tactile attributes
    attrs = {"color": "Navy", "material": "fabric", "surface": "rough", "handle_type": "telescopic", "wheels": 4, "shape": "rectangular", "strap": "yes"}
    reg = client.post(
        "/api/luggage/register",
        data={
            "luggage_id": "BAG_TEST_01",
            "name": "Test Navy Suitcase",
            "description": "E2E test luggage",
            "attributes_json": json.dumps(attrs),
            "views_json": json.dumps(["front"]),
        },
        files=[("files", ("front.png", io.BytesIO(png1), "image/png"))],
    )
    assert reg.status_code == 201, reg.text
    reg_body = reg.json()
    assert reg_body["luggage_id"] == "BAG_TEST_01"
    assert reg_body["feature_status"] == "extracted"
    assert len(reg_body["images"]) == 1
    img_id = reg_body["images"][0]["image_id"]

    # 3. Identification should match BAG_TEST_01 against identical image + attributes
    pred = client.post(
        "/api/identification/predict",
        data={"tactile_json": json.dumps(attrs), "use_multimodal": "true"},
        files={"file": ("query.png", io.BytesIO(png1), "image/png")},
    )
    assert pred.status_code == 200, pred.text
    assert pred.json()["predicted_luggage_id"] == "BAG_TEST_01"
    assert pred.json()["status"] == "IDENTIFIED"

    # 4. Siamese comparison
    siam = client.post(
        "/api/identification/siamese-compare",
        files=[
            ("file1", ("a.png", io.BytesIO(png1), "image/png")),
            ("file2", ("b.png", io.BytesIO(png1), "image/png")),
        ],
    )
    assert siam.status_code == 200
    assert siam.json()["euclidean_distance"] < 0.01
    assert siam.json()["is_same_luggage"] is True

    # 5. Detection endpoints
    start_det = client.post("/api/detection/start", json={"source": "test_upload"})
    assert start_det.status_code == 200
    det_sid = start_det.json()["session_id"]

    det_img = client.post(
        "/api/detection/image",
        data={"session_id": det_sid},
        files={"file": ("frame.png", io.BytesIO(png1), "image/png")},
    )
    assert det_img.status_code == 200
    assert "detections" in det_img.json()
    assert client.post("/api/detection/stop", json={"session_id": det_sid}).status_code == 200

    # 6. Tracking endpoints (video)
    vid_bytes = make_test_video_bytes()
    trk_vid = client.post(
        "/api/tracking/video",
        data={"target_luggage_id": "BAG_TEST_01", "max_frames": "5", "sample_stride": "1"},
        files={"file": ("sample.mp4", io.BytesIO(vid_bytes), "video/mp4")},
    )
    assert trk_vid.status_code == 200, trk_vid.text
    assert trk_vid.json()["frames_processed"] > 0
    assert client.get("/api/tracking/history").status_code == 200

    # 7. Audio generation & serving
    aud = client.post(
        "/api/audio/generate",
        json={"event_type": "identified", "luggage_id": "BAG_TEST_01", "position": "CENTER", "bypass_cooldown": True},
    )
    assert aud.status_code == 200
    aud_body = aud.json()
    assert aud_body["announced"] is True
    assert client.get(aud_body["audio_url"]).status_code == 200

    # 8. Reports & CSV export
    assert client.get("/api/reports/summary").status_code == 200
    exp = client.get("/api/reports/export?category=identifications")
    assert exp.status_code == 200
    assert "text/csv" in exp.headers["content-type"]

    # 9. Image replace & delete, then luggage delete
    rep = client.put(
        f"/api/luggage/BAG_TEST_01/images/{img_id}",
        files={"file": ("replaced.png", io.BytesIO(png2), "image/png")},
    )
    assert rep.status_code == 200
    assert client.delete(f"/api/luggage/BAG_TEST_01/images/{img_id}").status_code == 200
    assert client.delete("/api/luggage/BAG_TEST_01").status_code == 200

    # 10. Path traversal check
    trav = client.get("/api/storage/crops/..%2F..%2F.env")
    assert trav.status_code in (400, 404)

    # 11. Live WebSocket detection & tracking frame test
    import base64

    frame_b64 = base64.b64encode(png1).decode("ascii")
    with client.websocket_connect("/ws/live") as ws:
        ws.send_json({"mode": "detect", "frame_base64": frame_b64, "confidence_threshold": 0.25})
        det_msg = ws.receive_json()
        assert det_msg["mode"] == "detect"
        assert "detections" in det_msg

        ws.send_json({"mode": "track", "target_luggage_id": "suitcase_001", "frame_base64": frame_b64})
        trk_msg = ws.receive_json()
        assert trk_msg["mode"] == "track"
        assert "tracks" in trk_msg


def test_mongodb_strict_startup_validation_fails_without_fallback(tmp_path):
    from app.database.connection import DatabaseManager

    cfg = Settings(
        mongodb_uri="mongodb://127.0.0.1:27999",
        mongodb_db_name="smart_luggage",
        allow_mongomock_fallback=False,
        storage_dir=str(tmp_path / "storage"),
        artifacts_dir=str(tmp_path / "artifacts"),
    )
    mgr = DatabaseManager(cfg)
    with pytest.raises(RuntimeError) as exc_info:
        mgr.connect()
    assert "ALLOW_MONGOMOCK_FALLBACK=false" in str(exc_info.value)
    assert mgr.backend_mode == "unavailable"
    assert mgr.is_connected is False
