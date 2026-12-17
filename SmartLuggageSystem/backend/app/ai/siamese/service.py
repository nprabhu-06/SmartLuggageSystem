"""Module 3: Siamese ResNet50 Verification Service."""
from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image
from torchvision import models, transforms

logger = logging.getLogger("smart_luggage.ai.siamese")


class SiameseResNet50(nn.Module):
    def __init__(self, embedding_dim: int = 256) -> None:
        super().__init__()
        self.backbone = models.resnet50(weights=None)
        num_features = self.backbone.fc.in_features
        self.backbone.fc = nn.Identity()
        self.projection = nn.Sequential(
            nn.Linear(num_features, 512),
            nn.ReLU(),
            nn.Linear(512, embedding_dim),
        )

    def forward_once(self, x: torch.Tensor) -> torch.Tensor:
        feat = self.backbone(x)
        proj = self.projection(feat)
        return F.normalize(proj, p=2, dim=1)

    def forward(self, x1: torch.Tensor, x2: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        return self.forward_once(x1), self.forward_once(x2)


class SiameseService:
    def __init__(self, checkpoint_path: Path, distance_threshold: float = 0.70) -> None:
        self.checkpoint_path = checkpoint_path
        self.distance_threshold = distance_threshold
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.model: SiameseResNet50 | None = None
        self.loaded = False
        self.load_error: str | None = None
        self.transform = transforms.Compose(
            [
                transforms.Resize((224, 224)),
                transforms.ToTensor(),
                transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
            ]
        )

    def load(self) -> None:
        if not self.checkpoint_path.exists():
            self.load_error = f"Checkpoint not found: {self.checkpoint_path}"
            self.loaded = False
            return
        try:
            model = SiameseResNet50(embedding_dim=256).to(self.device)
            state_dict = torch.load(str(self.checkpoint_path), map_location=self.device, weights_only=True)
            model.load_state_dict(state_dict, strict=True)
            model.eval()
            self.model = model
            self.loaded = True
            self.load_error = None
            logger.info("SiameseResNet50 checkpoint loaded cleanly from %s", self.checkpoint_path.name)
        except Exception as exc:
            self.loaded = False
            self.load_error = str(exc)
            logger.error("Failed to load Siamese checkpoint: %s", exc)

    def _bytes_to_tensor(self, image_bytes: bytes) -> torch.Tensor:
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if bgr is None:
            raise ValueError("Unable to decode image for Siamese inference.")
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        pil_img = Image.fromarray(rgb)
        return self.transform(pil_img).unsqueeze(0).to(self.device)

    def embed_bytes(self, image_bytes: bytes) -> np.ndarray:
        if not self.loaded or self.model is None:
            raise RuntimeError("Siamese model is not loaded.")
        tensor = self._bytes_to_tensor(image_bytes)
        with torch.no_grad():
            emb = self.model.forward_once(tensor)
        return emb.squeeze(0).cpu().numpy().astype(np.float64)

    def compare_images(
        self, image1_bytes: bytes, image2_bytes: bytes, threshold: float | None = None
    ) -> dict[str, Any]:
        if not self.loaded or self.model is None:
            raise RuntimeError("Siamese model is not loaded.")
        t1 = self._bytes_to_tensor(image1_bytes)
        t2 = self._bytes_to_tensor(image2_bytes)
        with torch.no_grad():
            emb1, emb2 = self.model(t1, t2)
            dist = float(F.pairwise_distance(emb1, emb2).item())
            cos_sim = float(F.cosine_similarity(emb1, emb2).item())
        thresh = threshold if threshold is not None else self.distance_threshold
        return {
            "embedding_dim": 256,
            "euclidean_distance": round(dist, 4),
            "cosine_similarity": round(cos_sim, 4),
            "distance_threshold": thresh,
            "is_same_luggage": dist < thresh,
            "verdict": "MATCH" if dist < thresh else "DIFFERENT",
        }
