"""Module 1: Multimodal Visual (OpenCV + ResNet50) and Tactile Feature Extraction Service."""
from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import cv2
import joblib
import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from torchvision import models

logger = logging.getLogger("smart_luggage.ai.feature_extraction")


class FeatureExtractionService:
    def __init__(self, tactile_encoder_path: Path) -> None:
        self.tactile_encoder_path = tactile_encoder_path
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.visual_extractor: nn.Module | None = None
        self.preprocess = None
        self.categorical_mappings: dict[str, dict[str, list[int]]] = {}
        self.model_loaded = False
        self.encoder_loaded = False
        self.load_error: str | None = None

    def load(self) -> None:
        # Load deterministic tactile mappings
        if self.tactile_encoder_path.exists():
            try:
                self.categorical_mappings = joblib.load(self.tactile_encoder_path)
                self.encoder_loaded = True
            except Exception as exc:
                logger.error("Failed to load tactile encoder: %s", exc)
                self.load_error = f"Tactile encoder error: {exc}"
        else:
            self.load_error = f"Tactile encoder missing: {self.tactile_encoder_path}"

        # Load pretrained ResNet50 visual backbone
        try:
            weights = models.ResNet50_Weights.DEFAULT
            resnet = models.resnet50(weights=weights)
            self.visual_extractor = nn.Sequential(*list(resnet.children())[:-1]).to(self.device)
            self.visual_extractor.eval()
            self.preprocess = weights.transforms()
            self.model_loaded = True
            logger.info("ResNet50 visual feature extractor loaded on %s", self.device)
        except Exception as exc:
            logger.error("Failed to load ResNet50: %s", exc)
            self.model_loaded = False
            self.load_error = f"ResNet50 error: {exc}"

    @staticmethod
    def l2_normalize(vec: np.ndarray) -> np.ndarray:
        norm = float(np.linalg.norm(vec))
        return vec / norm if norm > 0 else vec

    @staticmethod
    def decode_image_bgr(image_bytes: bytes) -> np.ndarray:
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("Unable to decode uploaded image bytes using OpenCV.")
        return img

    def extract_visual_embedding_from_bgr(self, img_bgr: np.ndarray) -> np.ndarray:
        if not self.model_loaded or self.visual_extractor is None or self.preprocess is None:
            raise RuntimeError("ResNet50 feature extractor is not loaded.")
        img_rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
        pil_img = Image.fromarray(img_rgb)
        tensor = self.preprocess(pil_img).unsqueeze(0).to(self.device)
        with torch.no_grad():
            feats = self.visual_extractor(tensor)
        vec = feats.squeeze().cpu().numpy().astype(np.float64)
        return self.l2_normalize(vec)

    def extract_visual_embedding_from_bytes(self, image_bytes: bytes) -> np.ndarray:
        img_bgr = self.decode_image_bgr(image_bytes)
        return self.extract_visual_embedding_from_bgr(img_bgr)

    def extract_visual_embedding_from_path(self, image_path: Path) -> np.ndarray:
        img_bgr = cv2.imread(str(image_path), cv2.IMREAD_COLOR)
        if img_bgr is None:
            raise ValueError(f"Unable to read image at {image_path}")
        return self.extract_visual_embedding_from_bgr(img_bgr)

    def compute_representative_embedding(self, embeddings: list[list[float]]) -> list[float]:
        if not embeddings:
            return []
        mat = np.array(embeddings, dtype=np.float64)
        mean_vec = np.mean(mat, axis=0)
        return self.l2_normalize(mean_vec).tolist()

    def encode_tactile(self, attributes: dict[str, Any] | None) -> list[float] | None:
        """Deterministically encodes user-supplied tactile attributes.
        Returns None if no encodable tactile fields were supplied (never invents attributes).
        """
        if not attributes:
            return None

        mappings = self.categorical_mappings or {
            "material": {"fabric": [1, 0, 0], "leather": [0, 1, 0], "plastic": [0, 0, 1]},
            "surface": {"smooth": [1, 0], "rough": [0, 1]},
            "handle_type": {"soft": [1, 0, 0], "rigid": [0, 1, 0], "telescopic": [0, 0, 1]},
            "shape": {"rectangular": [1, 0], "curved": [0, 1]},
            "strap": {"no": [0], "yes": [1]},
        }

        has_any = False
        encoded: list[float] = []

        # Map UI aliases (e.g., texture -> surface, handle -> handle_type)
        normalized_attrs = {
            "material": attributes.get("material"),
            "surface": attributes.get("surface") or attributes.get("texture"),
            "handle_type": attributes.get("handle_type") or attributes.get("handle"),
            "shape": attributes.get("shape"),
            "strap": attributes.get("strap"),
            "wheels": attributes.get("wheels"),
        }

        for key in ("material", "surface", "handle_type", "shape", "strap"):
            cat_map = mappings.get(key, {})
            val = normalized_attrs.get(key)
            width = len(next(iter(cat_map.values()))) if cat_map else 0
            if val is not None and str(val).strip().lower() in cat_map:
                has_any = True
                encoded.extend([float(x) for x in cat_map[str(val).strip().lower()]])
            else:
                encoded.extend([0.0] * width)

        wheels_val = normalized_attrs.get("wheels")
        if wheels_val is not None and str(wheels_val).strip() != "":
            try:
                num_wheels = float(wheels_val)
                has_any = True
                encoded.append(min(max(num_wheels, 0.0), 8.0) / 4.0)
            except (TypeError, ValueError):
                encoded.append(0.0)
        else:
            encoded.append(0.0)

        return encoded if has_any else None
