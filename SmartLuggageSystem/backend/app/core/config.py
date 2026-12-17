"""Application configuration via environment variables."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    app_host: str = "0.0.0.0"
    app_port: int = 8000
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    mongodb_uri: str = "mongodb://localhost:27017"
    mongodb_db_name: str = "smart_luggage"
    allow_mongomock_fallback: bool = False

    yolo_model_path: str = "../yolov8n.pt"
    siamese_model_path: str = "./Module3/models/siamese_best.pth"
    bag_signatures_db_path: str = "./Module_1_Feature_Extraction/bag_signatures/bag_signatures_db.json"
    tactile_encoder_path: str = "./Module_1_Feature_Extraction/encoders/tactile_categorical_mappings.pkl"
    identification_config_path: str = "./Module_2_Luggage_Identification/configuration/identification_config.json"

    storage_dir: str = "./storage"
    artifacts_dir: str = "./artifacts"
    max_upload_mb: int = 50

    tts_engine: str = "auto"
    audio_cooldown_seconds: float = 4.0

    allowed_image_extensions: List[str] = Field(
        default_factory=lambda: [".jpg", ".jpeg", ".png", ".webp", ".bmp"]
    )
    allowed_video_extensions: List[str] = Field(
        default_factory=lambda: [".mp4", ".avi", ".mov", ".mkv", ".webm"]
    )

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def resolve_path(self, raw_path: str) -> Path:
        p = Path(raw_path)
        if p.is_absolute():
            return p.resolve()
        return (PROJECT_ROOT / p).resolve()

    @property
    def resolved_yolo_path(self) -> Path:
        return self.resolve_path(self.yolo_model_path)

    @property
    def resolved_siamese_path(self) -> Path:
        return self.resolve_path(self.siamese_model_path)

    @property
    def resolved_bag_signatures_path(self) -> Path:
        return self.resolve_path(self.bag_signatures_db_path)

    @property
    def resolved_tactile_encoder_path(self) -> Path:
        return self.resolve_path(self.tactile_encoder_path)

    @property
    def resolved_identification_config_path(self) -> Path:
        return self.resolve_path(self.identification_config_path)

    @property
    def resolved_storage_dir(self) -> Path:
        p = self.resolve_path(self.storage_dir)
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def resolved_artifacts_dir(self) -> Path:
        p = self.resolve_path(self.artifacts_dir)
        p.mkdir(parents=True, exist_ok=True)
        return p


@lru_cache
def get_settings() -> Settings:
    return Settings()
