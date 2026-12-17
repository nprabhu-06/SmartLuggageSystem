# System Architecture

## 1. High-Level Flow
1. **Frontend (React + TypeScript + Vite)** communicates with FastAPI via REST (`/api/*`) and live streaming frames via WebSocket (`/ws/live`).
2. **Backend (`app/main.py`)** initializes `AppContainer`, connects to MongoDB (`DatabaseManager`), seeds pre-extracted embeddings (`bag_signatures_db.json`) if empty, and loads AI services (`FeatureExtractionService`, `SiameseService`, `DetectionService`, `TrackingService`, `AudioGuidanceService`).
3. **Database Layer (`pymongo`)** manages 11 indexed collections: `users`, `luggage`, `luggage_images`, `luggage_features`, `detection_sessions`, `detection_events`, `identification_results`, `tracking_sessions`, `tracking_events`, `audio_events`, and `system_settings`.

## 2. AI Pipeline Integration
- **Registration & Extraction**: Uploaded multi-view images are validated (extension, size, safe path resolution), saved under `storage/images/{luggage_id}/`, decoded with OpenCV, passed through ResNet50 (`2048-D` L2-normalized), averaged into a representative centroid embedding, and fused with deterministic `12-D` tactile encoding.
- **Detection & Cropping**: `DetectionService` runs YOLOv8n (`suitcase`, `backpack`), extracts bounding boxes + `LEFT`/`CENTER`/`RIGHT` zones, and saves cropped ROIs under `storage/crops/`.
- **Tracking & Temporal Re-ID**: `TrackingService` runs Ultralytics ByteTrack (`bytetrack.yaml`), maintains `TRACK_XXX` IDs separately from `luggage_id`, tracks horizontal/area motion (`MOVING_LEFT`, `MOVING_RIGHT`, `APPROACHING`, `MOVING_AWAY`, `STABLE`), detects lost/reappeared tracks, and updates `TemporalReIDManager` before assigning a registered `luggage_id`.
- **Identification**: `IdentificationService` computes visual, tactile, and weighted multimodal cosine similarity scores and enforces `UNKNOWN` (`< 0.45`) and `UNCERTAIN` (`margin < 0.03`) rejection thresholds. `SiameseService` provides 256-D pairwise verification via `siamese_best.pth`.
- **Audio Guidance**: `AudioGuidanceService` builds natural accessible alerts, filters duplicates via `AudioAnnouncementController`, and synthesizes real `.mp3` (`gTTS`) or `.wav` (`pyttsx3`) audio files served at `/api/audio/files/{filename}`.
