from __future__ import annotations
from typing import Optional, List
import json
import os
from pathlib import Path
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, or_, func
from ..database import get_db
from ..dependencies import require_provider
from ..models import User, ICD10Code
from ..schemas import ICD10SearchRequest
from ..services.ai_service import semantic_icd10_search

router = APIRouter(prefix="/icd10", tags=["icd10"])

_ICD10_CACHE: list[dict] | None = None


def _load_icd10_cache() -> list[dict]:
    global _ICD10_CACHE
    if _ICD10_CACHE is None:
        data_path = Path(__file__).parent.parent / "data" / "icd10_codes.json"
        with open(data_path) as f:
            _ICD10_CACHE = json.load(f)
    return _ICD10_CACHE


@router.post("/search")
async def search_icd10(
    body: ICD10SearchRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_provider),
):
    """
    Two-stage search:
    1. Fast PostgreSQL text search for keyword matches
    2. Semantic AI search for conceptual matches
    Returns merged, deduplicated results.
    """
    query = body.query.strip()
    if not query:
        return []

    # Stage 1: DB text search (fast)
    result = await db.execute(
        select(ICD10Code).where(
            or_(
                func.lower(ICD10Code.description).contains(query.lower()),
                func.lower(ICD10Code.code).contains(query.lower()),
                func.lower(ICD10Code.category).contains(query.lower()),
            )
        ).limit(body.limit)
    )
    db_matches = result.scalars().all()
    db_results = [
        {"code": r.code, "description": r.description, "category": r.category, "score": 0.9}
        for r in db_matches
    ]

    # Stage 2: Semantic AI search on embedded dataset
    all_codes = _load_icd10_cache()
    ai_results = await semantic_icd10_search(query, all_codes, limit=body.limit)

    # Merge: DB results take priority, AI fills gaps
    seen_codes = {r["code"] for r in db_results}
    merged = list(db_results)
    for r in ai_results:
        if r.get("code") not in seen_codes:
            merged.append(r)
            seen_codes.add(r.get("code"))

    # Sort by score descending and cap
    merged.sort(key=lambda x: x.get("score", 0.5), reverse=True)
    return merged[: body.limit]


@router.get("/list")
async def list_icd10(
    category: Optional[str] = Query(None),
    current_user: User = Depends(require_provider),
):
    codes = _load_icd10_cache()
    if category:
        codes = [c for c in codes if c["category"].lower() == category.lower()]
    return codes[:50]


@router.get("/categories")
async def list_categories(current_user: User = Depends(require_provider)):
    codes = _load_icd10_cache()
    categories = sorted(set(c["category"] for c in codes))
    return categories
