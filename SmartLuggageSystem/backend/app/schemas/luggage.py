"""Pydantic request and response schemas for the Smart Luggage API."""
from __future__ import annotations

from typing import Any, Optional
from pydantic import BaseModel, Field


class TactileAttributes(BaseModel):
    color: Optional[str] = None
    brand: Optional[str] = None
    material: Optional[str] = None
    texture: Optional[str] = None
    surface: Optional[str] = None
    handle_type: Optional[str] = None
    handle_texture: Optional[str] = None
    wheels: Optional[int] = Field(default=None, ge=0, le=12)
    wheel_type: Optional[str] = None
    shape: Optional[str] = None
    strap: Optional[str] = None
    distinctive_features: Optional[str] = None


class LuggageRegisterRequest(BaseModel):
    luggage_id: str = Field(..., min_length=2, max_length=64)
    name: str = Field(..., min_length=1, max_length=120)
    description: Optional[str] = Field(default="", max_length=1000)
    attributes: TactileAttributes = Field(default_factory=TactileAttributes)


class LuggageUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=1000)
    attributes: Optional[TactileAttributes] = None


class DetectionStartRequest(BaseModel):
    source: str = Field(default="webcam")
    confidence_threshold: Optional[float] = Field(default=None, ge=0.05, le=0.95)


class DetectionStopRequest(BaseModel):
    session_id: str


class IdentificationCompareRequest(BaseModel):
    luggage_id: str
    crop_filename: Optional[str] = None
    use_multimodal: bool = True


class TrackingStartRequest(BaseModel):
    target_luggage_id: Optional[str] = None
    confidence_threshold: Optional[float] = Field(default=None, ge=0.05, le=0.95)


class TrackingStopRequest(BaseModel):
    session_id: str


class AudioGenerateRequest(BaseModel):
    event_type: str = Field(..., min_length=2, max_length=64)
    luggage_id: Optional[str] = None
    position: Optional[str] = None
    direction: Optional[str] = None
    custom_text: Optional[str] = Field(default=None, max_length=400)
    bypass_cooldown: bool = False


class SettingsUpdateRequest(BaseModel):
    identification: Optional[dict[str, Any]] = None
    detection: Optional[dict[str, Any]] = None
    audio: Optional[dict[str, Any]] = None
    accessibility: Optional[dict[str, Any]] = None


class UserSessionRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    role: str = Field(default="traveler")
