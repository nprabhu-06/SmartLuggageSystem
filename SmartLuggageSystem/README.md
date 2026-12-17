# Smart Luggage Verification and Multimodal Similarity System for Visually Impaired People

An end-to-end accessible AI web application that helps visually impaired travelers register, detect, track, verify, and locate their luggage on airport conveyor belts using multimodal computer vision, tactile descriptors, and spoken audio guidance.

---

## 1. Problem Statement
Airport baggage carousels carry many visually similar suitcases moving continuously across crowded belts. Visually impaired travelers face difficulty confirming whether an approaching suitcase matches their own and knowing where it is located. This system solves that problem by combining visual embeddings, user-supplied tactile attributes, real-time object detection and tracking, unknown/uncertain safeguards, and clear spoken navigation instructions.

---

## 2. Key Features
- **Accessible SaaS UI**: High-contrast mode, simplified navigation mode, keyboard accessibility, visible focus outlines, `aria-live` screen-reader regions, and spoken action feedback.
- **Multimodal Luggage Registration (Module 1)**: Multi-view image upload (`front`, `back`, `left`, `right`, `top`, `additional`) with OpenCV + ResNet50 (`2048-D` L2-normalized) feature extraction and deterministic `12-D` tactile encoding (material, surface, handle type, shape, strap, wheels) without fabricating missing fields.
- **Multimodal Identification & Unknown Rejection (Module 2)**: Weighted visual + tactile cosine similarity matching with configurable `UNKNOWN` threshold (`0.45`) and `UNCERTAIN` margin (`0.03`).
- **Siamese Verification (Module 3)**: Pre-trained `SiameseResNet50` (`siamese_best.pth`, `256-D` L2-normalized projection) for direct pair comparison.
- **YOLOv8 Suitcase Detection (Module 4)**: Pre-trained `yolov8n.pt` detecting `suitcase` and `backpack` items across images, video, and live webcam streams with `LEFT` / `CENTER` / `RIGHT` horizontal zone mapping and ROI cropping.
- **ByteTrack Multi-Object Tracking (Module 5)**: Assigns temporary `TRACK_XXX` IDs distinct from registered `luggage_id`, tracks motion direction (`MOVING_LEFT`, `MOVING_RIGHT`, `APPROACHING`, `MOVING_AWAY`, `STABLE`), detects lost/reappeared tracks, and aggregates temporal Re-ID evidence.
- **Spoken Audio Guidance (Module 6)**: Generates real `.mp3` (`gTTS`) or offline `.wav` (`pyttsx3`) audio instructions with cooldown suppression, priority alerts, mute/volume controls, and replay.
- **MongoDB Persistence & CSV Reporting**: Stores luggage profiles, extracted features, sessions, events, and audio logs across 11 indexed collections with date-filtered CSV export.

---

## 3. System Architecture & Technology Stack
- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS v4, React Router, Axios, Socket.IO Client, Lucide React icons.
- **Backend**: Python 3.12, FastAPI, Pydantic v2, Uvicorn, WebSockets, OpenCV, PyTorch, TorchVision, Ultralytics YOLOv8 + ByteTrack, NumPy, Pandas, Scikit-learn, gTTS, pyttsx3.
- **Database**: MongoDB (`pymongo`) with 11 collections and indexes; optional explicit in-memory `mongomock` fallback for isolated offline testing.

---

## 4. Project Structure
```text
SmartLuggageSystem/
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── api/            # system, luggage, vision, audio_reports, ws_live
│   │   ├── core/           # config, logging
│   │   ├── database/       # connection, indexes, artifact seeding
│   │   ├── schemas/        # Pydantic models
│   │   ├── services/       # AppContainer
│   │   ├── ai/             # feature_extraction, identification, siamese, detection, tracking, audio
│   │   └── utils/          # file security & validation
│   ├── tests/              # pytest unit & integration suite
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── context/        # AccessibilityContext
│   │   ├── layouts/        # AppLayout
│   │   ├── pages/          # 10 application pages
│   │   ├── services/       # Axios & WebSocket helpers
│   │   └── types/
│   └── package.json
├── Module_1_Feature_Extraction/
│   ├── bag_signatures/bag_signatures_db.json
│   └── encoders/tactile_categorical_mappings.pkl
├── Module_2_Luggage_Identification/
│   └── configuration/identification_config.json
├── Module3/models/siamese_best.pth
├── artifacts/
│   ├── embeddings/representative_embeddings.json
│   ├── similarity_matrices/*.npy
│   ├── reports/module2_evaluation.json
│   └── audio/
├── docs/
├── scripts/
├── docker-compose.yml
├── .env.example
└── README.md
```

---

## 5. Dataset & Model Requirements
- **Pre-extracted Multimodal Database**: `Module_1_Feature_Extraction/bag_signatures/bag_signatures_db.json` (88 L2-normalized ResNet50 embeddings across `suitcase_001`–`suitcase_007`).
- **Tactile Encoder**: `Module_1_Feature_Extraction/encoders/tactile_categorical_mappings.pkl`.
- **Siamese Checkpoint**: `Module3/models/siamese_best.pth` (`SiameseResNet50`, 256-D output).
- **YOLO Detector**: `../yolov8n.pt` (COCO classes `24: backpack`, `28: suitcase`).

---

## 6. Installation & Setup

### A. Environment Configuration
1. Copy `.env.example` to `.env` inside `SmartLuggageSystem/` and adjust paths or MongoDB URI as needed.

### B. MongoDB Setup (Windows / Docker)
Option 1 (Local Windows MongoDB Community Binary — configured in this workspace):
Start the persistent local MongoDB `8.0.40` instance using the helper script:
```powershell
powershell -ExecutionPolicy Bypass -File SmartLuggageSystem\scripts\start_mongodb.ps1
```
Or start `mongod.exe` directly with a persistent `--dbpath`:
```powershell
& "C:\Users\Prabhu Kiran\mongodb\mongodb-win32-x86_64-windows-8.0.40\bin\mongod.exe" --dbpath "C:\Users\Prabhu Kiran\mongodb\data\db" --bind_ip 127.0.0.1 --port 27017
```

Option 2 (Docker):
```bash
cd SmartLuggageSystem
docker compose up -d mongodb
```
Option 3 (MongoDB Community Service / Atlas):
Set `MONGODB_URI` and `MONGODB_DB_NAME=smart_luggage` in `.env` with `ALLOW_MONGOMOCK_FALLBACK=false`.

### C. Backend Execution
```bash
cd SmartLuggageSystem/backend
..\..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### D. Frontend Execution
```bash
cd SmartLuggageSystem/frontend
npm install
npm run dev
```
Open `http://localhost:5173`.

### E. Regenerate Module 1 & 2 Artifacts
```bash
..\..\.venv\Scripts\python.exe SmartLuggageSystem/scripts/generate_artifacts_and_evaluate.py
```

---

## 7. Testing Instructions
Backend & AI tests:
```powershell
$env:PYTHONPATH = "d:\smartluggageapp\SmartLuggageSystem\backend"
d:\smartluggageapp\.venv\Scripts\python.exe -m pytest d:\smartluggageapp\SmartLuggageSystem\backend\tests -v
```
Frontend build & type check:
```powershell
cd d:\smartluggageapp\SmartLuggageSystem\frontend
npm run build
```

---

## 8. Known Limitations
- Raw `bag_images/` JPEGs and custom annotated conveyor-belt bounding-box datasets are not present in the local workspace; pretrained `yolov8n.pt` and pre-trained `siamese_best.pth` are reused directly.
- Without a running MongoDB server (`localhost:27017`), `ALLOW_MONGOMOCK_FALLBACK=true` uses in-memory storage that does not persist across backend restarts.
- Pretrained COCO `yolov8n.pt` detects generic suitcases/backpacks; cluttered overlapping airport belts may benefit from future domain-specific fine-tuning.

---

## 9. Future Enhancements
- Collect and annotate real airport conveyor-belt video datasets for custom YOLOv8 fine-tuning.
- Add Haptic/Vibration feedback via mobile Web Vibration API alongside spoken cues.
- Deploy with HTTPS/WSS behind a reverse proxy for production camera streaming.
