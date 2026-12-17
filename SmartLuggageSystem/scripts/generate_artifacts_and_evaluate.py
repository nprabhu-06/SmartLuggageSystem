"""Generate Module 1 similarity/representative artifacts and Module 2 leakage-free evaluation
from the verified real embeddings in bag_signatures_db.json.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import numpy as np
from sklearn.metrics.pairwise import cosine_similarity

ROOT = Path(__file__).resolve().parents[1]
DB_PATH = ROOT / "Module_1_Feature_Extraction" / "bag_signatures" / "bag_signatures_db.json"
CFG_PATH = ROOT / "Module_2_Luggage_Identification" / "configuration" / "identification_config.json"

EMB_OUT_DIR = ROOT / "artifacts" / "embeddings"
SIM_OUT_DIR = ROOT / "artifacts" / "similarity_matrices"
REP_OUT_DIR = ROOT / "artifacts" / "reports"
for d in (EMB_OUT_DIR, SIM_OUT_DIR, REP_OUT_DIR):
    d.mkdir(parents=True, exist_ok=True)


def l2_normalize(vec: np.ndarray) -> np.ndarray:
    norm = float(np.linalg.norm(vec))
    return vec / norm if norm > 0 else vec


def identify_against_gallery(
    query_emb: np.ndarray,
    gallery: dict[str, dict],
    tactile_input: np.ndarray | None = None,
    use_multimodal: bool = False,
    aggregation: str = "max",
    unknown_threshold: float = 0.45,
    uncertainty_margin: float = 0.03,
    visual_weight: float = 0.8,
    tactile_weight: float = 0.2,
) -> dict:
    visual_scores: dict[str, float] = {}
    tactile_scores: dict[str, float] = {}
    final_scores: dict[str, float] = {}

    for bag_id, ref in gallery.items():
        sims = [float(np.dot(query_emb, r_emb)) for r_emb in ref["embeddings"]]
        if aggregation == "max":
            vis_score = max(sims)
        elif aggregation == "mean_top_k":
            k = min(3, len(sims))
            vis_score = float(np.mean(sorted(sims, reverse=True)[:k]))
        else:
            vis_score = float(np.mean(sims))
        visual_scores[bag_id] = vis_score

        tac_score = 0.0
        if use_multimodal and tactile_input is not None:
            ref_tac = ref["tactile_encoded"]
            nq = float(np.linalg.norm(tactile_input))
            nr = float(np.linalg.norm(ref_tac))
            if nq > 0 and nr > 0:
                tac_score = float(np.dot(tactile_input, ref_tac) / (nq * nr))
        tactile_scores[bag_id] = tac_score

        if use_multimodal and tactile_input is not None:
            final_scores[bag_id] = visual_weight * vis_score + tactile_weight * tac_score
        else:
            final_scores[bag_id] = vis_score

    ranked = sorted(final_scores.items(), key=lambda x: x[1], reverse=True)
    best_id, best_score = ranked[0]
    status = "IDENTIFIED"
    predicted_id = best_id

    if best_score < unknown_threshold:
        status = "UNKNOWN"
        predicted_id = "UNKNOWN"
    elif len(ranked) > 1 and (best_score - ranked[1][1]) < uncertainty_margin:
        status = "UNCERTAIN"
        predicted_id = "UNCERTAIN"

    return {
        "predicted_id": predicted_id,
        "status": status,
        "best_candidate_id": best_id,
        "visual_similarity": visual_scores[best_id],
        "tactile_similarity": tactile_scores[best_id] if use_multimodal else None,
        "final_similarity": best_score,
    }


def main() -> None:
    with DB_PATH.open("r", encoding="utf-8") as f:
        bag_db = json.load(f)
    with CFG_PATH.open("r", encoding="utf-8") as f:
        cfg = json.load(f)

    vis_weight = float(cfg["weights"]["visual"])
    tac_weight = float(cfg["weights"]["tactile"])
    unknown_threshold = float(cfg["unknown_threshold"])
    uncertainty_margin = float(cfg["uncertainty_margin"])
    aggregation = str(cfg["aggregation"])

    # 1. Build representative luggage embeddings & flat sample arrays
    representative: dict[str, dict] = {}
    visual_rows = []
    tactile_rows = []
    sample_labels = []

    for bag_id in sorted(bag_db.keys()):
        entry = bag_db[bag_id]
        embs = [l2_normalize(np.array(img["embedding"], dtype=np.float64)) for img in entry["images"]]
        centroid = l2_normalize(np.mean(np.stack(embs, axis=0), axis=0))
        tac_vec = np.array(entry["tactile_encoded"], dtype=np.float64)

        representative[bag_id] = {
            "bag_id": bag_id,
            "image_count": len(embs),
            "embedding_dim": int(centroid.shape[0]),
            "tactile_raw": entry["tactile_raw"],
            "tactile_encoded": entry["tactile_encoded"],
            "representative_embedding": centroid.tolist(),
        }

        for img, emb in zip(entry["images"], embs):
            visual_rows.append(emb)
            tactile_rows.append(tac_vec)
            sample_labels.append({"bag_id": bag_id, "img_name": img["img_name"]})

    with (EMB_OUT_DIR / "representative_embeddings.json").open("w", encoding="utf-8") as f:
        json.dump(representative, f, indent=2)

    # 2. Compute 88x88 similarity matrices
    visual_matrix = np.stack(visual_rows, axis=0)
    tactile_matrix = np.stack(tactile_rows, axis=0)
    vis_sim = cosine_similarity(visual_matrix)
    tac_sim = cosine_similarity(tactile_matrix)
    multi_sim = vis_weight * vis_sim + tac_weight * tac_sim

    np.save(SIM_OUT_DIR / "visual_similarity.npy", vis_sim)
    np.save(SIM_OUT_DIR / "tactile_similarity.npy", tac_sim)
    np.save(SIM_OUT_DIR / "multimodal_similarity.npy", multi_sim)

    # Intra vs Inter discrimination gap
    n = len(sample_labels)
    def gap_stats(mat: np.ndarray) -> dict[str, float]:
        intra, inter = [], []
        for i in range(n):
            for j in range(i + 1, n):
                if sample_labels[i]["bag_id"] == sample_labels[j]["bag_id"]:
                    intra.append(float(mat[i, j]))
                else:
                    inter.append(float(mat[i, j]))
        return {
            "intra_mean": float(np.mean(intra)),
            "inter_mean": float(np.mean(inter)),
            "discrimination_gap": float(np.mean(intra) - np.mean(inter)),
        }

    # 3. Leakage-free N-1 Reference / Held-out Last-1 Query evaluation (matches notebook Module 2)
    ref_gallery = {}
    heldout_queries = []
    for bag_id in sorted(bag_db.keys()):
        imgs = bag_db[bag_id]["images"]
        ref_imgs = imgs[:-1]
        test_img = imgs[-1]
        ref_gallery[bag_id] = {
            "tactile_encoded": np.array(bag_db[bag_id]["tactile_encoded"], dtype=np.float64),
            "embeddings": [l2_normalize(np.array(im["embedding"], dtype=np.float64)) for im in ref_imgs],
        }
        heldout_queries.append({
            "true_id": bag_id,
            "img_name": test_img["img_name"],
            "embedding": l2_normalize(np.array(test_img["embedding"], dtype=np.float64)),
            "tactile": np.array(bag_db[bag_id]["tactile_encoded"], dtype=np.float64),
        })

    heldout_vis = []
    heldout_multi = []
    for q in heldout_queries:
        pv = identify_against_gallery(
            q["embedding"], ref_gallery, use_multimodal=False,
            aggregation=aggregation, unknown_threshold=unknown_threshold,
            uncertainty_margin=uncertainty_margin, visual_weight=vis_weight, tactile_weight=tac_weight
        )
        pm = identify_against_gallery(
            q["embedding"], ref_gallery, tactile_input=q["tactile"], use_multimodal=True,
            aggregation=aggregation, unknown_threshold=unknown_threshold,
            uncertainty_margin=uncertainty_margin, visual_weight=vis_weight, tactile_weight=tac_weight
        )
        heldout_vis.append({"true_id": q["true_id"], "img_name": q["img_name"], **pv})
        heldout_multi.append({"true_id": q["true_id"], "img_name": q["img_name"], **pm})

    # 4. Leave-One-Out Cross-Validation across all 88 embeddings
    loo_vis_correct = 0
    loo_multi_correct = 0
    loo_vis_uncertain = 0
    loo_multi_uncertain = 0
    for bag_id in sorted(bag_db.keys()):
        imgs = bag_db[bag_id]["images"]
        for idx, q_img in enumerate(imgs):
            q_emb = l2_normalize(np.array(q_img["embedding"], dtype=np.float64))
            q_tac = np.array(bag_db[bag_id]["tactile_encoded"], dtype=np.float64)
            loo_gallery = {}
            for b2 in sorted(bag_db.keys()):
                b2_imgs = [im for j, im in enumerate(bag_db[b2]["images"]) if not (b2 == bag_id and j == idx)]
                loo_gallery[b2] = {
                    "tactile_encoded": np.array(bag_db[b2]["tactile_encoded"], dtype=np.float64),
                    "embeddings": [l2_normalize(np.array(im["embedding"], dtype=np.float64)) for im in b2_imgs],
                }
            pv = identify_against_gallery(
                q_emb, loo_gallery, use_multimodal=False,
                aggregation=aggregation, unknown_threshold=unknown_threshold,
                uncertainty_margin=uncertainty_margin, visual_weight=vis_weight, tactile_weight=tac_weight
            )
            pm = identify_against_gallery(
                q_emb, loo_gallery, tactile_input=q_tac, use_multimodal=True,
                aggregation=aggregation, unknown_threshold=unknown_threshold,
                uncertainty_margin=uncertainty_margin, visual_weight=vis_weight, tactile_weight=tac_weight
            )
            if pv["predicted_id"] == bag_id:
                loo_vis_correct += 1
            elif pv["status"] == "UNCERTAIN":
                loo_vis_uncertain += 1
            if pm["predicted_id"] == bag_id:
                loo_multi_correct += 1
            elif pm["status"] == "UNCERTAIN":
                loo_multi_uncertain += 1

    report = {
        "dataset_summary": {
            "total_bags": len(bag_db),
            "total_embeddings": n,
            "embedding_dim": 2048,
        },
        "config": cfg,
        "modality_discrimination": {
            "visual_only": gap_stats(vis_sim),
            "tactile_only": gap_stats(tac_sim),
            "multimodal": gap_stats(multi_sim),
        },
        "heldout_last_image_split": {
            "total_queries": len(heldout_queries),
            "visual_only_correct": sum(1 for r in heldout_vis if r["predicted_id"] == r["true_id"]),
            "multimodal_correct": sum(1 for r in heldout_multi if r["predicted_id"] == r["true_id"]),
            "visual_only_predictions": heldout_vis,
            "multimodal_predictions": heldout_multi,
        },
        "leave_one_out_88": {
            "total_queries": n,
            "visual_only_correct": loo_vis_correct,
            "visual_only_uncertain": loo_vis_uncertain,
            "visual_only_accuracy": round(loo_vis_correct / n, 4),
            "multimodal_correct": loo_multi_correct,
            "multimodal_uncertain": loo_multi_uncertain,
            "multimodal_accuracy": round(loo_multi_correct / n, 4),
        },
    }

    with (REP_OUT_DIR / "module2_evaluation.json").open("w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)

    print(json.dumps({
        "representative_bags": len(representative),
        "similarity_shape": vis_sim.shape,
        "modality_discrimination": report["modality_discrimination"],
        "heldout_visual_correct": report["heldout_last_image_split"]["visual_only_correct"],
        "heldout_multimodal_correct": report["heldout_last_image_split"]["multimodal_correct"],
        "loo_88": report["leave_one_out_88"],
    }, indent=2))


if __name__ == "__main__":
    main()
