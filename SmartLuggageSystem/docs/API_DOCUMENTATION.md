# API Documentation

Base URL: `http://127.0.0.1:8000`

## System & Settings
- `GET /api/health` — Returns service health, timestamp, database connectivity, and active DB mode (`mongodb` or `mongomock_in_memory`).
- `GET /api/models/status` — Returns loading status, embedding dimensions, device, and target classes for ResNet50, SiameseResNet50, YOLOv8n, ByteTrack, and TTS.
- `GET /api/system/status` — Returns database status, model status, and live collection counts.
- `GET /api/settings` — Retrieves persisted `identification`, `detection`, `audio`, and `accessibility` configuration.
- `PUT /api/settings` — Updates runtime thresholds, fusion weights, audio, and accessibility preferences.
- `POST /api/auth/session` — Records lightweight traveler/operator session in `users` collection.

## Luggage Registration & Management
- `POST /api/luggage/register` — Multipart form registration (`luggage_id`, `name`, `description`, `attributes_json`, `views_json`, `files[]`) with automatic feature extraction.
- `POST /api/luggage/register-json` — JSON registration without initial files.
- `GET /api/luggage?search=&material=&feature_status=` — Lists registered luggage with feature summaries and image references.
- `GET /api/luggage/{luggage_id}` — Retrieves full profile, images, and tactile/visual feature summary.
- `PUT /api/luggage/{luggage_id}` — Updates name, description, and tactile attributes and recomputes tactile encoding.
- `DELETE /api/luggage/{luggage_id}` — Removes luggage, images, and feature records.
- `POST /api/luggage/{luggage_id}/images` — Uploads additional images and triggers feature re-extraction.
- `PUT /api/luggage/{luggage_id}/images/{image_id}` — Replaces an image and recomputes embeddings.
- `DELETE /api/luggage/{luggage_id}/images/{image_id}` — Deletes an image and recomputes embeddings.
- `POST /api/luggage/{luggage_id}/extract-features` — Re-extracts visual and tactile features.

## Detection, Identification & Tracking
- `POST /api/detection/start` / `POST /api/detection/stop` — Starts or stops a detection session.
- `POST /api/detection/image` — Runs YOLOv8n detection on an uploaded image; returns bounding boxes, zones (`LEFT`/`CENTER`/`RIGHT`), crops, and annotated JPEG preview.
- `POST /api/detection/video` — Runs frame-sampled YOLOv8n detection on an uploaded video.
- `POST /api/identification/predict` — Identifies an uploaded image or `crop_filename` with optional `tactile_json` and `use_multimodal`; returns `IDENTIFIED`, `UNKNOWN`, or `UNCERTAIN` plus ranked candidates.
- `POST /api/identification/compare` — Compares an uploaded image against a specific `luggage_id`.
- `POST /api/identification/siamese-compare` — Pairwise 256-D SiameseResNet50 distance & similarity comparison between `file1` and `file2`.
- `POST /api/tracking/start` / `POST /api/tracking/stop` — Manages live ByteTrack tracking sessions.
- `POST /api/tracking/video` — Runs ByteTrack + Temporal Re-ID across uploaded video frames.
- `GET /api/tracking/history?session_id=&limit=` — Retrieves persisted tracking sessions and events.

## Audio, Reports & Storage
- `POST /api/audio/generate` — Generates spoken message and real `.mp3`/`.wav` file subject to cooldown rules (`bypass_cooldown` optional).
- `GET /api/audio/history` — Lists logged audio guidance events.
- `GET /api/audio/files/{filename}` — Streams generated audio file.
- `GET /api/reports/summary` — Dashboard totals and recent activity.
- `GET /api/reports/detections` — Date-filtered detection events.
- `GET /api/reports/identifications` — Date- and status-filtered identification events.
- `GET /api/reports/evaluation` — Returns Module 2 leakage-free evaluation metrics.
- `GET /api/reports/export?category=identifications|registrations|detections|tracking|audio` — Downloads CSV report.
- `WebSocket /ws/live` — Accepts `{ mode: "detect"|"track", frame_base64, target_luggage_id, confidence_threshold }` and streams real-time annotated frames, tracks, and cooldown-filtered audio alerts.
