"""Luggage registration, image management, and feature extraction endpoints."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

from app.api.deps import require_db
from app.schemas.luggage import LuggageRegisterRequest, LuggageUpdateRequest, TactileAttributes
from app.services.container import AppContainer
from app.utils.file_security import (
    read_validated_upload,
    safe_resolve_within,
    sanitize_filename,
    validate_identifier,
)

router = APIRouter(prefix="/api/luggage", tags=["Luggage"])


def _build_luggage_response(container: AppContainer, luggage_doc: dict) -> dict:
    lid = luggage_doc["luggage_id"]
    images = list(
        container.db_manager.collection("luggage_images")
        .find({"luggage_id": lid}, {"_id": 0})
        .sort("created_at", 1)
    )
    features = container.db_manager.collection("luggage_features").find_one(
        {"luggage_id": lid}, {"_id": 0, "visual_embeddings.embedding": 0}
    )
    return {
        **luggage_doc,
        "images": images,
        "features_summary": {
            "embedding_count": len(features.get("visual_embeddings", [])) if features else 0,
            "embedding_dim": features.get("embedding_dim", 2048) if features else 2048,
            "has_representative_embedding": bool(features and features.get("representative_embedding")),
            "has_tactile_encoding": bool(features and features.get("tactile_encoded")),
            "tactile_encoded": features.get("tactile_encoded") if features else None,
            "updated_at": features.get("updated_at") if features else None,
        },
    }


def _recompute_features_for_luggage(container: AppContainer, luggage_id: str) -> dict:
    luggage_col = container.db_manager.collection("luggage")
    images_col = container.db_manager.collection("luggage_images")
    features_col = container.db_manager.collection("luggage_features")

    luggage_doc = luggage_col.find_one({"luggage_id": luggage_id}, {"_id": 0})
    if not luggage_doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Luggage not found.")

    existing_feats = features_col.find_one({"luggage_id": luggage_id}, {"_id": 0}) or {}
    preextracted = [
        v for v in existing_feats.get("visual_embeddings", []) if v.get("source") == "module1_preextracted"
    ]

    uploaded_images = list(images_col.find({"luggage_id": luggage_id}, {"_id": 0}))
    extracted_items = list(preextracted)
    extraction_errors: list[str] = []

    if uploaded_images and not container.feature_service.model_loaded:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Visual feature extraction model is unavailable.",
        )

    for img_doc in uploaded_images:
        img_path = safe_resolve_within(
            container.settings.resolved_storage_dir, "images", luggage_id, img_doc["filename"]
        )
        if not img_path.exists():
            extraction_errors.append(f"Missing file for {img_doc['filename']}")
            continue
        try:
            emb = container.feature_service.extract_visual_embedding_from_path(img_path).tolist()
            extracted_items.append(
                {
                    "image_id": img_doc["image_id"],
                    "img_name": img_doc["filename"],
                    "embedding": emb,
                    "source": "uploaded_image",
                }
            )
        except Exception as exc:
            extraction_errors.append(f"{img_doc['filename']}: {exc}")

    all_embs = [item["embedding"] for item in extracted_items if item.get("embedding")]
    rep_emb = container.feature_service.compute_representative_embedding(all_embs)
    tactile_encoded = container.feature_service.encode_tactile(luggage_doc.get("attributes"))

    now = datetime.now(timezone.utc).isoformat()
    feat_status = "extracted" if (all_embs or tactile_encoded) else "pending"

    features_col.update_one(
        {"luggage_id": luggage_id},
        {
            "$set": {
                "luggage_id": luggage_id,
                "visual_embeddings": extracted_items,
                "representative_embedding": rep_emb,
                "embedding_dim": len(rep_emb) if rep_emb else 2048,
                "tactile_raw": luggage_doc.get("attributes", {}),
                "tactile_encoded": tactile_encoded,
                "updated_at": now,
            }
        },
        upsert=True,
    )

    luggage_col.update_one(
        {"luggage_id": luggage_id},
        {
            "$set": {
                "feature_status": feat_status,
                "image_count": len(extracted_items),
                "updated_at": now,
            }
        },
    )

    return {
        "luggage_id": luggage_id,
        "feature_status": feat_status,
        "embedding_count": len(all_embs),
        "has_tactile_encoding": tactile_encoded is not None,
        "errors": extraction_errors,
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register_luggage(
    luggage_id: Optional[str] = Form(default=None),
    name: Optional[str] = Form(default=None),
    description: str = Form(default=""),
    attributes_json: Optional[str] = Form(default=None),
    views_json: Optional[str] = Form(default=None),
    files: Optional[List[UploadFile]] = File(default=None),
    container: AppContainer = Depends(require_db),
):
    """Registers luggage via multipart/form-data (supports JSON attributes + optional multi-view images)."""
    if not luggage_id or not name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Both 'luggage_id' and 'name' are required.",
        )

    lid = validate_identifier(luggage_id, "luggage_id")
    attrs_dict = {}
    if attributes_json:
        try:
            attrs_dict = TactileAttributes(**json.loads(attributes_json)).model_dump()
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid attributes_json: {exc}",
            )
    else:
        attrs_dict = TactileAttributes().model_dump()

    views_list: list[str] = []
    if views_json:
        try:
            views_list = json.loads(views_json)
        except Exception:
            views_list = []

    luggage_col = container.db_manager.collection("luggage")
    if luggage_col.find_one({"luggage_id": lid}):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Luggage '{lid}' is already registered.",
        )

    now = datetime.now(timezone.utc).isoformat()
    luggage_doc = {
        "luggage_id": lid,
        "name": name.strip(),
        "description": description.strip(),
        "attributes": attrs_dict,
        "image_count": 0,
        "source": "user_registered",
        "feature_status": "pending",
        "created_at": now,
        "updated_at": now,
    }
    luggage_col.insert_one(luggage_doc)

    # Save uploaded images safely
    if files:
        dest_dir = safe_resolve_within(container.settings.resolved_storage_dir, "images", lid)
        dest_dir.mkdir(parents=True, exist_ok=True)
        images_col = container.db_manager.collection("luggage_images")
        for idx, up in enumerate(files):
            raw_bytes, ext = await read_validated_upload(
                up,
                container.settings.allowed_image_extensions,
                container.settings.max_upload_mb,
                kind="image",
            )
            fname = sanitize_filename(up.filename, fallback_ext=ext)
            out_path = safe_resolve_within(dest_dir, fname)
            out_path.write_bytes(raw_bytes)
            image_id = f"img_{uuid.uuid4().hex[:12]}"
            view_label = views_list[idx] if idx < len(views_list) else "additional"
            images_col.insert_one(
                {
                    "image_id": image_id,
                    "luggage_id": lid,
                    "filename": fname,
                    "original_name": up.filename,
                    "view_type": view_label,
                    "size_bytes": len(raw_bytes),
                    "url": f"/api/storage/images/{lid}/{fname}",
                    "created_at": now,
                }
            )

    # Automatically extract visual/tactile features when available
    _recompute_features_for_luggage(container, lid)
    created = luggage_col.find_one({"luggage_id": lid}, {"_id": 0})
    return _build_luggage_response(container, created)


@router.post("/register-json", status_code=status.HTTP_201_CREATED)
def register_luggage_json(
    payload: LuggageRegisterRequest,
    container: AppContainer = Depends(require_db),
):
    lid = validate_identifier(payload.luggage_id, "luggage_id")
    luggage_col = container.db_manager.collection("luggage")
    if luggage_col.find_one({"luggage_id": lid}):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Luggage '{lid}' is already registered.",
        )
    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "luggage_id": lid,
        "name": payload.name.strip(),
        "description": (payload.description or "").strip(),
        "attributes": payload.attributes.model_dump(),
        "image_count": 0,
        "source": "user_registered",
        "feature_status": "pending",
        "created_at": now,
        "updated_at": now,
    }
    luggage_col.insert_one(doc)
    _recompute_features_for_luggage(container, lid)
    created = luggage_col.find_one({"luggage_id": lid}, {"_id": 0})
    return _build_luggage_response(container, created)


@router.get("")
def list_luggage(
    search: Optional[str] = None,
    material: Optional[str] = None,
    feature_status: Optional[str] = None,
    container: AppContainer = Depends(require_db),
):
    query: dict = {}
    if search:
        query["$or"] = [
            {"luggage_id": {"$regex": search, "$options": "i"}},
            {"name": {"$regex": search, "$options": "i"}},
            {"description": {"$regex": search, "$options": "i"}},
        ]
    if material:
        query["attributes.material"] = material.lower()
    if feature_status:
        query["feature_status"] = feature_status

    docs = list(
        container.db_manager.collection("luggage")
        .find(query, {"_id": 0})
        .sort("updated_at", -1)
    )
    return {"items": [_build_luggage_response(container, d) for d in docs], "total": len(docs)}


@router.get("/{luggage_id}")
def get_luggage(luggage_id: str, container: AppContainer = Depends(require_db)):
    lid = validate_identifier(luggage_id, "luggage_id")
    doc = container.db_manager.collection("luggage").find_one({"luggage_id": lid}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Luggage not found.")
    return _build_luggage_response(container, doc)


@router.put("/{luggage_id}")
def update_luggage(
    luggage_id: str,
    payload: LuggageUpdateRequest,
    container: AppContainer = Depends(require_db),
):
    lid = validate_identifier(luggage_id, "luggage_id")
    col = container.db_manager.collection("luggage")
    existing = col.find_one({"luggage_id": lid}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Luggage not found.")

    updates: dict = {"updated_at": datetime.now(timezone.utc).isoformat()}
    if payload.name is not None:
        updates["name"] = payload.name.strip()
    if payload.description is not None:
        updates["description"] = payload.description.strip()
    if payload.attributes is not None:
        merged = dict(existing.get("attributes", {}))
        for k, v in payload.attributes.model_dump(exclude_unset=True).items():
            merged[k] = v
        updates["attributes"] = merged

    col.update_one({"luggage_id": lid}, {"$set": updates})
    _recompute_features_for_luggage(container, lid)
    updated = col.find_one({"luggage_id": lid}, {"_id": 0})
    return _build_luggage_response(container, updated)


@router.delete("/{luggage_id}")
def delete_luggage(luggage_id: str, container: AppContainer = Depends(require_db)):
    lid = validate_identifier(luggage_id, "luggage_id")
    res = container.db_manager.collection("luggage").delete_one({"luggage_id": lid})
    if res.deleted_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Luggage not found.")
    container.db_manager.collection("luggage_images").delete_many({"luggage_id": lid})
    container.db_manager.collection("luggage_features").delete_many({"luggage_id": lid})

    img_dir = safe_resolve_within(container.settings.resolved_storage_dir, "images", lid)
    if img_dir.exists():
        for p in img_dir.glob("*"):
            if p.is_file():
                p.unlink(missing_ok=True)
        try:
            img_dir.rmdir()
        except OSError:
            pass
    return {"deleted": True, "luggage_id": lid}


@router.post("/{luggage_id}/images")
async def add_luggage_images(
    luggage_id: str,
    view_type: str = Form(default="additional"),
    files: List[UploadFile] = File(...),
    container: AppContainer = Depends(require_db),
):
    lid = validate_identifier(luggage_id, "luggage_id")
    if not container.db_manager.collection("luggage").find_one({"luggage_id": lid}):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Luggage not found.")

    dest_dir = safe_resolve_within(container.settings.resolved_storage_dir, "images", lid)
    dest_dir.mkdir(parents=True, exist_ok=True)
    images_col = container.db_manager.collection("luggage_images")
    now = datetime.now(timezone.utc).isoformat()
    added = []
    for up in files:
        raw_bytes, ext = await read_validated_upload(
            up, container.settings.allowed_image_extensions, container.settings.max_upload_mb, "image"
        )
        fname = sanitize_filename(up.filename, fallback_ext=ext)
        safe_resolve_within(dest_dir, fname).write_bytes(raw_bytes)
        doc = {
            "image_id": f"img_{uuid.uuid4().hex[:12]}",
            "luggage_id": lid,
            "filename": fname,
            "original_name": up.filename,
            "view_type": view_type,
            "size_bytes": len(raw_bytes),
            "url": f"/api/storage/images/{lid}/{fname}",
            "created_at": now,
        }
        images_col.insert_one(doc)
        doc.pop("_id", None)
        added.append(doc)

    feat_summary = _recompute_features_for_luggage(container, lid)
    return {"added": added, "features": feat_summary}


@router.put("/{luggage_id}/images/{image_id}")
async def replace_luggage_image(
    luggage_id: str,
    image_id: str,
    file: UploadFile = File(...),
    container: AppContainer = Depends(require_db),
):
    lid = validate_identifier(luggage_id, "luggage_id")
    iid = validate_identifier(image_id, "image_id")
    images_col = container.db_manager.collection("luggage_images")
    existing = images_col.find_one({"luggage_id": lid, "image_id": iid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found.")

    old_path = safe_resolve_within(
        container.settings.resolved_storage_dir, "images", lid, existing["filename"]
    )
    old_path.unlink(missing_ok=True)

    raw_bytes, ext = await read_validated_upload(
        file, container.settings.allowed_image_extensions, container.settings.max_upload_mb, "image"
    )
    fname = sanitize_filename(file.filename, fallback_ext=ext)
    dest_dir = safe_resolve_within(container.settings.resolved_storage_dir, "images", lid)
    dest_dir.mkdir(parents=True, exist_ok=True)
    safe_resolve_within(dest_dir, fname).write_bytes(raw_bytes)

    now = datetime.now(timezone.utc).isoformat()
    images_col.update_one(
        {"image_id": iid},
        {
            "$set": {
                "filename": fname,
                "original_name": file.filename,
                "size_bytes": len(raw_bytes),
                "url": f"/api/storage/images/{lid}/{fname}",
                "updated_at": now,
            }
        },
    )
    feat_summary = _recompute_features_for_luggage(container, lid)
    return {"replaced": iid, "url": f"/api/storage/images/{lid}/{fname}", "features": feat_summary}


@router.delete("/{luggage_id}/images/{image_id}")
def delete_luggage_image(
    luggage_id: str,
    image_id: str,
    container: AppContainer = Depends(require_db),
):
    lid = validate_identifier(luggage_id, "luggage_id")
    iid = validate_identifier(image_id, "image_id")
    images_col = container.db_manager.collection("luggage_images")
    existing = images_col.find_one({"luggage_id": lid, "image_id": iid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found.")
    img_path = safe_resolve_within(
        container.settings.resolved_storage_dir, "images", lid, existing["filename"]
    )
    img_path.unlink(missing_ok=True)
    images_col.delete_one({"image_id": iid})
    feat_summary = _recompute_features_for_luggage(container, lid)
    return {"deleted": iid, "features": feat_summary}


@router.post("/{luggage_id}/extract-features")
def extract_luggage_features(luggage_id: str, container: AppContainer = Depends(require_db)):
    lid = validate_identifier(luggage_id, "luggage_id")
    return _recompute_features_for_luggage(container, lid)
