"""Health, metrics, eval summaries, and WebSocket stream (ARCHITECTURE.md §11.1, §11.3, §22)."""

from __future__ import annotations

import asyncio
import contextlib
import json
from pathlib import Path
from typing import Annotated, Any
from uuid import UUID  # noqa: TC003 - resolved at runtime by FastAPI WebSocket query annotations

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from constraintlens import __version__
from constraintlens.api.deps import Authenticated, ContainerDep
from constraintlens.application.trace_queries import metrics as compute_metrics

router = APIRouter(prefix="/v1", tags=["system"])
_REPORTS_DIR = Path(__file__).resolve().parents[4] / "eval" / "reports"


@router.get("/health")
async def health(c: ContainerDep) -> dict[str, Any]:
    """Liveness and dependency status. Unauthenticated so orchestrators can probe it."""
    try:
        await c.store.read_after(0, limit=1)
        store = "ok"
    except Exception as exc:  # report, do not raise: health must always answer
        store = f"unavailable: {exc.__class__.__name__}"
    return {
        "status": "ok" if store == "ok" else "degraded",
        "version": __version__,
        "dependencies": {
            "store": store,
            "judge": (
                f"configured ({c.judge.model_id}, prompt {c.judge.prompt_version})"
                if c.judge is not None
                else "not configured: rules-only extraction, Tier 2 off"
            ),
            "judge_cache": "on" if c.tier_deps.judge_cache is not None else "off",
            "redis": "not used by the service: pipelines reach it through the SDK (§6.1)",
            "models": {
                "nli": "loaded" if c.tier_deps.nli is not None else "not loaded: Tier 1c off",
                "embedder": "loaded" if c.tier_deps.embedder is not None else "not loaded",
            },
        },
        "tiers": c.verify.checker.tier_names,
        "thresholds": {"theta_low": c.tier_deps.theta_low, "theta_high": c.tier_deps.theta_high},
        "async_guard": {
            "dwell_threshold_s": c.settings.dwell_threshold_s,
            "join_timeout_s": c.settings.join_timeout_s,
            "consume_timeout_s": c.settings.consume_timeout_s,
            "sweeper": "on" if c.settings.sweep_interval_s else "off",
        },
    }


@router.get("/metrics", dependencies=[Authenticated])
async def metrics(c: ContainerDep) -> dict[str, Any]:
    return await compute_metrics(c.store)


@router.get("/eval/val", dependencies=[Authenticated])
async def eval_val_report() -> dict[str, Any]:
    """Read-only Phase 8 validation reports for the dashboard Results view."""
    out: dict[str, Any] = {}
    for key, filename in (
        ("eval", "eval_val_v1.json"),
        ("attribution", "attribution_val_v1.json"),
        ("latency", "latency_budget_v1.json"),
    ):
        path = _REPORTS_DIR / filename
        if path.exists():
            out[key] = json.loads(path.read_text(encoding="utf-8"))
    return out


@router.websocket("/stream")
async def stream_events(
    websocket: WebSocket,
    trace_id: Annotated[UUID | None, Query()] = None,
    after_event_id: Annotated[int, Query(ge=0)] = 0,
) -> None:
    """Push append-only Event records in event_id order (§11.3)."""
    container = websocket.app.state.container
    expected_key = (
        container.settings.api_key.get_secret_value()
        if container.settings.api_key is not None
        else None
    )
    if expected_key:
        supplied = websocket.headers.get("x-api-key") or websocket.query_params.get("api_key")
        if supplied != expected_key:
            await websocket.close(code=4401)
            return

    await websocket.accept()
    cursor = after_event_id
    try:
        while True:
            events = await container.store.read_after(cursor, trace_id=trace_id, limit=200)
            for ev in events:
                await websocket.send_json(ev.model_dump(mode="json"))
                cursor = ev.event_id
            await asyncio.sleep(0.25)
    except (WebSocketDisconnect, asyncio.CancelledError):
        return
    except Exception:
        with contextlib.suppress(Exception):
            await websocket.close(code=1011)
