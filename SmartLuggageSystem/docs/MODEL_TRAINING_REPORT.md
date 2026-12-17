# Model Training & Feature Extraction Report

## 1. Existing Models Reused
1. **ResNet50 Visual Extractor (`ResNet50_Weights.DEFAULT`)**:
   - Loaded via `torchvision.models.resnet50`, classification head removed, outputs L2-normalized `2048-D` embeddings.
2. **Siamese Verification Network (`Module3/models/siamese_best.pth`)**:
   - Pre-trained `SiameseResNet50` checkpoint (ResNet50 backbone + `2048 -> 512 -> 256` projection head, L2-normalized).
   - Verified `load_state_dict(..., strict=True)` in local `.venv`.
   - Not retrained locally because the original raw `bag_images/` directory is not present in the local workspace.
3. **YOLOv8n Object Detector (`../yolov8n.pt`)**:
   - Pre-trained COCO detector (`6.55 MB`), filtered to `backpack` (class `24`) and `suitcase` (class `28`), paired with Ultralytics ByteTrack (`bytetrack.yaml`).
   - Not retrained locally because no bounding-box annotated conveyor dataset is present in the workspace.

## 2. Generated Artifacts from Real Existing Embeddings (`scripts/generate_artifacts_and_evaluate.py`)
Using the 88 real L2-normalized `2048-D` embeddings and `12-D` tactile encodings in `bag_signatures_db.json`:
- Saved `artifacts/embeddings/representative_embeddings.json` (7 bag centroids).
- Saved 88×88 `artifacts/similarity_matrices/{visual,tactile,multimodal}_similarity.npy`.
- Saved `artifacts/reports/module2_evaluation.json`.

### Observed Modality Discrimination (88 Real Embeddings)
| Modality | Intra-Class Mean | Inter-Class Mean | Discrimination Gap |
|---|---:|---:|---:|
| Visual-Only (ResNet50) | 0.5361 | 0.4350 | 0.1011 |
| Tactile-Only (Deterministic 12-D) | 1.0000 | 0.4405 | 0.5595 |
| Multimodal Fusion (`0.8 * Vis + 0.2 * Tac`) | 0.6289 | 0.4361 | 0.1928 |

### Leakage-Free Evaluation Results (`unknown_threshold=0.45`, `uncertainty_margin=0.03`)
- **Held-out Last-Image Split (7 queries across 7 suitcases)**:
  - Visual-Only: **5 / 7** correct
  - Multimodal Fusion: **6 / 7** correct
- **Leave-One-Out Cross-Validation (all 88 embeddings)**:
  - Visual-Only: **65 / 88** (`73.86%`, 11 marked `UNCERTAIN`)
  - Multimodal Fusion: **85 / 88** (`96.59%`, 3 marked `UNCERTAIN`)

*Note: Because `suitcase_001` through `suitcase_007` is a 7-bag reference collection, results characterize performance on this reference gallery rather than broad real-world airport generalization.*
