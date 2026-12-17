"""Module 6: Accessible Audio Guidance & TTS Generation Service."""
from __future__ import annotations

import logging
import time
import uuid
from pathlib import Path
from typing import Any

from gtts import gTTS

logger = logging.getLogger("smart_luggage.ai.audio")


class AudioAnnouncementController:
    """Suppresses redundant announcements using cooldowns and state change priority."""

    def __init__(self, cooldown_seconds: float = 4.0) -> None:
        self.cooldown_seconds = cooldown_seconds
        self.last_announced_at: float = 0.0
        self.last_message: str = ""
        self.last_state: tuple[Any, ...] | None = None

    def should_announce(
        self,
        message: str,
        state_key: tuple[Any, ...],
        priority: str = "normal",
        now_ts: float | None = None,
    ) -> tuple[bool, str]:
        ts = now_ts if now_ts is not None else time.time()
        if priority == "high" and message != self.last_message:
            return True, "high_priority_state_change"
        if state_key != self.last_state:
            return True, "state_change"
        if (ts - self.last_announced_at) >= self.cooldown_seconds:
            return True, "cooldown_elapsed"
        return False, "cooldown_suppressed"

    def record(self, message: str, state_key: tuple[Any, ...], now_ts: float | None = None) -> None:
        self.last_announced_at = now_ts if now_ts is not None else time.time()
        self.last_message = message
        self.last_state = state_key


class AudioGuidanceService:
    SCENARIO_TEMPLATES = {
        "detected": "Luggage has been detected on the conveyor.",
        "identified": "Your registered suitcase{desc} has been identified.",
        "left": "Your registered suitcase{desc} is on the left side of the conveyor.",
        "center": "Your registered suitcase{desc} is currently in the center.",
        "right": "Your registered suitcase{desc} is on the right side of the conveyor.",
        "approaching": "Your registered suitcase{desc} is approaching your position.",
        "moving_away": "Your registered suitcase{desc} is moving away from your position.",
        "unknown": "An unidentified suitcase has been detected. Please verify before collecting.",
        "uncertain": "Suitcase identification is uncertain. Please wait while verification continues.",
        "lost": "Previously tracked suitcase is temporarily not visible.",
        "reappeared": "Previously tracked suitcase has been detected again.",
    }

    def __init__(self, audio_dir: Path, cooldown_seconds: float = 4.0) -> None:
        self.audio_dir = audio_dir
        self.audio_dir.mkdir(parents=True, exist_ok=True)
        self.controller = AudioAnnouncementController(cooldown_seconds=cooldown_seconds)
        self.tts_available = True
        self.last_error: str | None = None

    def build_message(
        self,
        event_type: str,
        luggage_color: str | None = None,
        luggage_name: str | None = None,
        position: str | None = None,
        direction: str | None = None,
        custom_text: str | None = None,
    ) -> tuple[str, str]:
        if custom_text and custom_text.strip():
            return custom_text.strip(), "normal"

        desc_parts = [p.strip().lower() for p in [luggage_color] if p and p.strip().lower() not in ("not specified", "unknown")]
        desc = f" ({' '.join(desc_parts)})" if desc_parts else ""
        if luggage_name and not desc:
            desc = f" {luggage_name}"

        key = event_type.lower().strip()
        if key in ("unknown", "lost", "reappeared", "identified"):
            priority = "high"
        else:
            priority = "normal"

        if key in self.SCENARIO_TEMPLATES:
            msg = self.SCENARIO_TEMPLATES[key].format(desc=desc)
            if position in ("LEFT", "CENTER", "RIGHT") and key == "identified":
                pos_phrase = {"LEFT": "on the left", "CENTER": "in the center", "RIGHT": "on the right"}[position]
                msg = f"Your registered suitcase{desc} has been identified {pos_phrase}."
            if direction in ("APPROACHING", "MOVING_AWAY", "MOVING_LEFT", "MOVING_RIGHT") and key in ("left", "center", "right"):
                dir_phrase = direction.lower().replace("_", " ")
                msg = f"{msg[:-1]}, {dir_phrase}."
            return msg, priority

        return f"Luggage status update: {event_type}.", "normal"

    def synthesize_audio(self, text: str, engine: str = "auto") -> dict[str, Any]:
        """Generates a real playable audio file (.mp3 via gTTS or .wav via pyttsx3)."""
        if engine in ("auto", "gtts"):
            try:
                fname = f"guidance_{uuid.uuid4().hex[:12]}.mp3"
                out_path = self.audio_dir / fname
                tts = gTTS(text=text, lang="en", slow=False)
                tts.save(str(out_path))
                if out_path.exists() and out_path.stat().st_size > 0:
                    return {
                        "generated": True,
                        "engine_used": "gtts",
                        "filename": fname,
                        "audio_url": f"/api/audio/files/{fname}",
                        "format": "mp3",
                        "error": None,
                    }
            except Exception as exc:
                logger.warning("gTTS failed (%s); falling back to offline pyttsx3.", exc)

        # Offline pyttsx3 synthesis fallback
        try:
            import pyttsx3

            fname = f"guidance_{uuid.uuid4().hex[:12]}.wav"
            out_path = self.audio_dir / fname
            tts_eng = pyttsx3.init()
            tts_eng.setProperty("rate", 165)
            tts_eng.save_to_file(text, str(out_path))
            tts_eng.runAndWait()
            if out_path.exists() and out_path.stat().st_size > 0:
                return {
                    "generated": True,
                    "engine_used": "pyttsx3",
                    "filename": fname,
                    "audio_url": f"/api/audio/files/{fname}",
                    "format": "wav",
                    "error": None,
                }
        except Exception as exc:
            self.last_error = str(exc)
            logger.error("Offline pyttsx3 synthesis failed: %s", exc)

        return {
            "generated": False,
            "engine_used": "none",
            "filename": None,
            "audio_url": None,
            "format": None,
            "error": self.last_error or "Audio synthesis failed.",
        }
