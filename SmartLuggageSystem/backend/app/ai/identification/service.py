"""Module 2: Multimodal Luggage Identification Service."""
from __future__ import annotations

from typing import Any

import numpy as np


class IdentificationService:
    """Compares query embeddings and optional tactile encodings against registered luggage."""

    def identify(
        self,
        query_embedding: np.ndarray,
        gallery_records: list[dict[str, Any]],
        tactile_input: list[float] | None = None,
        use_multimodal: bool = True,
        aggregation: str = "max",
        unknown_threshold: float = 0.45,
        uncertainty_margin: float = 0.03,
        visual_weight: float = 0.8,
        tactile_weight: float = 0.2,
    ) -> dict[str, Any]:
        if not gallery_records:
            return {
                "predicted_luggage_id": "UNKNOWN",
                "status": "UNKNOWN",
                "best_candidate_id": None,
                "visual_similarity": 0.0,
                "tactile_similarity": None,
                "final_similarity": 0.0,
                "matching_method": "no_registered_luggage",
                "score_type": "cosine_similarity",
                "candidates": [],
            }

        query_norm = float(np.linalg.norm(query_embedding))
        q_vec = query_embedding / query_norm if query_norm > 0 else query_embedding

        q_tac = np.array(tactile_input, dtype=np.float64) if tactile_input else None
        q_tac_norm = float(np.linalg.norm(q_tac)) if q_tac is not None else 0.0

        candidates: list[dict[str, Any]] = []
        used_tactile_overall = False

        for rec in gallery_records:
            bag_id = rec["luggage_id"]
            embs = rec.get("embeddings", [])
            if not embs and rec.get("representative_embedding"):
                embs = [rec["representative_embedding"]]
            if not embs:
                continue

            sims = []
            for ref in embs:
                r_vec = np.array(ref, dtype=np.float64)
                r_norm = float(np.linalg.norm(r_vec))
                if r_norm > 0:
                    r_vec = r_vec / r_norm
                sims.append(float(np.dot(q_vec, r_vec)))

            if aggregation == "mean_top_k":
                k = min(3, len(sims))
                vis_score = float(np.mean(sorted(sims, reverse=True)[:k]))
            elif aggregation == "mean":
                vis_score = float(np.mean(sims))
            elif aggregation == "representative" and rec.get("representative_embedding"):
                rep = np.array(rec["representative_embedding"], dtype=np.float64)
                rep_n = float(np.linalg.norm(rep))
                vis_score = float(np.dot(q_vec, rep / rep_n if rep_n > 0 else rep))
            else:
                vis_score = float(max(sims))

            tac_score: float | None = None
            ref_tac_list = rec.get("tactile_encoded")
            if use_multimodal and q_tac is not None and q_tac_norm > 0 and ref_tac_list:
                r_tac = np.array(ref_tac_list, dtype=np.float64)
                r_tac_norm = float(np.linalg.norm(r_tac))
                if r_tac_norm > 0 and len(r_tac) == len(q_tac):
                    tac_score = float(np.dot(q_tac, r_tac) / (q_tac_norm * r_tac_norm))
                    used_tactile_overall = True

            if tac_score is not None:
                total_w = visual_weight + tactile_weight
                vw = visual_weight / total_w if total_w > 0 else 0.8
                tw = tactile_weight / total_w if total_w > 0 else 0.2
                final_score = vw * vis_score + tw * tac_score
            else:
                final_score = vis_score

            candidates.append(
                {
                    "luggage_id": bag_id,
                    "visual_similarity": round(vis_score, 4),
                    "tactile_similarity": round(tac_score, 4) if tac_score is not None else None,
                    "final_similarity": round(final_score, 4),
                }
            )

        if not candidates:
            return {
                "predicted_luggage_id": "UNKNOWN",
                "status": "UNKNOWN",
                "best_candidate_id": None,
                "visual_similarity": 0.0,
                "tactile_similarity": None,
                "final_similarity": 0.0,
                "matching_method": "no_extracted_features",
                "score_type": "cosine_similarity",
                "candidates": [],
            }

        candidates.sort(key=lambda c: c["final_similarity"], reverse=True)
        top = candidates[0]
        best_score = top["final_similarity"]
        predicted_id = top["luggage_id"]
        status = "IDENTIFIED"

        if best_score < unknown_threshold:
            status = "UNKNOWN"
            predicted_id = "UNKNOWN"
        elif len(candidates) > 1 and (best_score - candidates[1]["final_similarity"]) < uncertainty_margin:
            status = "UNCERTAIN"
            predicted_id = "UNCERTAIN"

        return {
            "predicted_luggage_id": predicted_id,
            "status": status,
            "best_candidate_id": top["luggage_id"],
            "visual_similarity": top["visual_similarity"],
            "tactile_similarity": top["tactile_similarity"],
            "final_similarity": best_score,
            "matching_method": "multimodal" if used_tactile_overall else "visual_only",
            "score_type": "cosine_similarity_not_calibrated_probability",
            "candidates": candidates[:5],
        }
