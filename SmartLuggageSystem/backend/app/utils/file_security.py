"""Secure file handling, validation, and path-traversal protection."""
from __future__ import annotations

import re
import uuid
from pathlib import Path
from typing import Iterable

from fastapi import HTTPException, UploadFile, status

SAFE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{2,64}$")
SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9_.-]")


def validate_identifier(value: str, label: str = "identifier") -> str:
    cleaned = value.strip()
    if not SAFE_ID_RE.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid {label}. Use 2-64 alphanumeric, underscore, or hyphen characters.",
        )
    return cleaned


def sanitize_filename(filename: str | None, fallback_ext: str = ".bin") -> str:
    if not filename:
        return f"{uuid.uuid4().hex}{fallback_ext}"
    base = Path(filename).name
    cleaned = SAFE_NAME_RE.sub("_", base).strip("._")
    if not cleaned:
        cleaned = uuid.uuid4().hex
    ext = Path(cleaned).suffix.lower() or fallback_ext
    stem = Path(cleaned).stem[:64]
    return f"{stem}_{uuid.uuid4().hex[:8]}{ext}"


def safe_resolve_within(base_dir: Path, *parts: str) -> Path:
    base_resolved = base_dir.resolve()
    target = (base_resolved.joinpath(*parts)).resolve()
    if target != base_resolved and base_resolved not in target.parents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid file path requested.",
        )
    return target


async def read_validated_upload(
    upload: UploadFile,
    allowed_extensions: Iterable[str],
    max_mb: int,
    kind: str = "file",
) -> tuple[bytes, str]:
    ext = Path(upload.filename or "").suffix.lower()
    allowed = {e.lower() for e in allowed_extensions}
    if ext not in allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported {kind} format '{ext}'. Allowed: {sorted(allowed)}",
        )
    data = await upload.read()
    max_bytes = max_mb * 1024 * 1024
    if not data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Uploaded {kind} is empty.",
        )
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Uploaded {kind} exceeds maximum limit of {max_mb} MB.",
        )
    return data, ext
