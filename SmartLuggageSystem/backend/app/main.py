"""FastAPI application entrypoint for Smart Luggage Verification and Multimodal Similarity System."""
from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import audio_reports, luggage, system, vision, ws_live
from app.core.config import Settings, get_settings
from app.core.logging_config import setup_logging
from app.services.container import AppContainer


def create_app(
    settings: Settings | None = None,
    load_models: bool = True,
    connect_db: bool = True,
) -> FastAPI:
    setup_logging()
    cfg = settings or get_settings()
    container = AppContainer(cfg)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        container.startup(load_models=load_models, connect_db=connect_db)
        yield
        container.shutdown()

    app = FastAPI(
        title="Smart Luggage Verification and Multimodal Similarity API",
        version="1.0.0",
        description=(
            "Accessible backend API integrating multimodal ResNet50+tactile feature extraction, "
            "Siamese verification, YOLOv8 detection, ByteTrack tracking, and TTS audio guidance."
        ),
        lifespan=lifespan,
    )
    app.state.container = container

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(system.router)
    app.include_router(luggage.router)
    app.include_router(vision.router)
    app.include_router(audio_reports.router)
    app.include_router(ws_live.router)
    return app


app = create_app()
