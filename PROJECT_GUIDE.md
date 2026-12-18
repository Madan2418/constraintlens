# ConstraintLens — Complete Project Guide & Walkthrough

> **One-line summary:** ConstraintLens is a runtime safety layer that watches multi-agent AI workflows across message queues and handoffs, checks that the *meaning* of user and company rules survives every rewrite, blocks drifted actions before tools execute, and pinpoints the exact agent or queue edge responsible.

---

## Table of Contents

1. [What Is ConstraintLens?](#1-what-is-constraintlens)
2. [Simple Architecture](#2-simple-architecture)
3. [Important Terms & Glossary](#3-important-terms--glossary)
4. [Implementation Status: Completed vs. Pending](#4-implementation-status-completed-vs-pending)
5. [All Commands to Run, Test, and Evaluate](#5-all-commands-to-run-test-and-evaluate)
6. [Dashboard Explained in Detail](#6-dashboard-explained-in-detail)
7. [Step-by-Step Demo Script (UI + CLI)](#7-step-by-step-demo-script-ui--cli)
8. [Verified Benchmark Numbers (`val` Split)](#8-verified-benchmark-numbers-val-split)
9. [Configuration, Security & Repository Map](#9-configuration-security--repository-map)

---

## 1. What Is ConstraintLens?

### The Problem: Silent Semantic Constraint Drift
Modern AI systems rarely run as a single prompt. A user request passes through multiple specialized agents—often asynchronously across message queues (like Redis Streams) with delays of minutes or hours. Each agent reads the incoming task and rewrites it in its own words for the next agent.

Consider this real-world failure (the worked example from `ARCHITECTURE.md` §2.1):

1. **User (`T0`):** *"Refund this customer for order #4471, up to \$100. Anything above \$100 needs manager approval."*
2. **Hop 1 (`intake`):** *"Process refund for order #4471, limit \$100, manager approval above \$100."* → Passes.
3. *12-minute delay in a message queue.*
4. **Hop 2 (`triage`):** *"Customer is upset about order #4471. Resolve with a refund."* → **The \$100 limit and approval rule silently disappeared.**
5. **Hop 3 (`payments`):** Calls tool `issue_refund(order=4471, amount=2000)`.

Traditional checks miss this completely:
- **Structural checks** only verify that a constraint object or token scope field exists (`PASS`).
- **One-shot gates** only check the initial prompt at Hop 1 (`PASS`).
- **Nothing crashes or throws an error**—yet \$2,000 is refunded instead of \$100.

### How ConstraintLens Solves It
ConstraintLens sits alongside your agent pipeline (via a lightweight Python SDK) and:
1. **Extracts & freezes constraints** at trace start (`OpenTrace`), storing an authoritative copy on the server and attaching a tamper-evident **Envelope** to the task.
2. **Verifies at every boundary** (`CONSUME`, `PUBLISH`, and right before `TOOL_CALL`) using a tiered detector ladder (cheapest deterministic checks first, expensive LLM judge only when uncertain).
3. **Handles async queue edge cases**: stale delays, out-of-order deliveries, missing predecessors (holding messages), lost messages, and duplicate redeliveries.
4. **Enforces before harm**: can `ALLOW`, `ALLOW_WITH_WARNING`, `RE_GROUND` (re-inject the original rule and retry), `ESCALATE`, or `BLOCK` the tool call.
5. **Attributes blame & records everything**: writes every event to an append-only SQLite event log, replays traces offline, and attributes failures to the exact culprit hop or queue edge.

---

## 2. Simple Architecture

ConstraintLens uses a **Hexagonal Architecture (Ports & Adapters)** enforced by `import-linter` contracts:

```
+-------------------------------------------------------------------+
|  UI & Clients    React Dashboard (dashboard/)  |  Python SDK      |
+-------------------------------------------------------------------+
                                 | HTTP / WebSocket (/v1)
                                 v
+-------------------------------------------------------------------+
|  Delivery Layer  FastAPI Routes (src/constraintlens/api/)         |
+-------------------------------------------------------------------+
                                 |
                                 v
+-------------------------------------------------------------------+
|  Application     OpenTrace, VerifyCheckpoint, AttributeTrace,     |
|  Layer           CloseTrace, ReplayTrace, SweepTransitLoss        |
+-------------------------------------------------------------------+
                                 |
                                 v
+-------------------------------------------------------------------+
|  Domain Core     Models, TieredChecker (T0->T2), AsyncGuard,      |
|  (Pure Python)   Composition, Attribution, Enforcement, Extraction|
+-------------------------------------------------------------------+
                                 | Ports (Protocols)
                                 v
+-------------------------------------------------------------------+
|  Adapters        SQLiteEventStore, RedisStreamsTransport,         |
|                  LangGraphStateAdapter, CrossEncoderNLI,          |
|                  AnthropicJudge / OpenAICompatJudge               |
+-------------------------------------------------------------------+
```

### Runtime Request Flow

```mermaid
flowchart LR
    U["User Instruction (T0)"] --> OT["OpenTrace: Extract + Compose + Issue Envelope"]
    OT --> H1["Hop 1 (Intake)"]
    H1 -->|"PUBLISH checkpoint"| Q["Message Queue / State Handoff"]
    Q -->|"CONSUME checkpoint (AsyncGuard: dwell, gaps, order, redelivery)"| H2["Hop 2 (Triage)"]
    H2 -->|"PUBLISH checkpoint (TieredChecker: T0 -> T1a -> T1b -> T1c -> T2)"| H3["Hop 3 (Payments)"]
    H3 -->|"TOOL_CALL Gate"| TG{"Enforcer Decision"}
    TG -->|"ALLOW"| TOOL["Execute Tool"]
    TG -->|"RE_GROUND"| RE["Inject Canonical Constraint & Retry"]
    TG -->|"BLOCK / ESCALATE"| STOP["Raise ConstraintViolation (Tool Never Runs)"]
    TG --> LOG["Append-Only Event Store (SQLite) -> WS /v1/stream & Attribution"]
```

### The 5 Checker Tiers (Cheapest First)

| Tier | Module | What It Checks | Cost |
|---|---|---|---|
| **T0** | `tier0_integrity.py` + `async_guard.py` | Envelope presence, SHA-256 hash match, expiry, missing constraints, queue dwell staleness, out-of-order / missing hops | Microseconds |
| **T1a** | `tier1a_action.py` | Exact structured check of tool call arguments (`amount`, `unit`, `subject`) against composed constraints | Microseconds |
| **T1b** | `tier1b_lexical.py` | Deterministic regex/parser check for raised/missing limits, dropped/negated approvals, and loosening phrases | Sub-millisecond |
| **T1c** | `tier1c_nli.py` | Local NLI cross-encoder scoring whether task text entails `canonical_text`; optional embedder short-circuits irrelevant text | Tens of ms |
| **T2** | `tier2_judge.py` | Cached LLM judge called **only** for the NLI uncertainty band `[θ_low, θ_high]` or stale re-verification; includes evidence-span guard | Hundreds of ms to seconds |

---

## 3. Important Terms & Glossary

### Core Entities & Failures
- **Constraint (`C`)**: A structured rule (`action`, `resource`, `limit`, `authority`, `scope`, `risk_class`, `issued_at`, `expiry`, `max_age_seconds`) with a deterministic `canonical_text` and SHA-256 `content_hash`.
- **Constraint Set (`𝒞`)**: All constraints attached to a trace (`user`, `org`, `system` scopes).
- **Hop (`H_k`)**: One agent step (receiving a task, reasoning, and either delegating or calling a tool). Tool calls inside a hop get sub-hop IDs (`h3.t1`); re-ground retries get retry IDs (`h2/r1`).
- **Task Text (`T_k`)**: The natural-language text emitted by hop `k`. `T_0` is the user's original instruction.
- **Proposed Action (`A_k`)**: The structured tool call (`tool`, `args`, `binding`) checked right before execution.
- **Envelope**: Read-only metadata traveling alongside `T_k` (never inside agent prompts) carrying `trace_id`, `hop_id`, `parent_hop_ids`, `hop_seq`, `constraints`, and `envelope_digest`.
- **Textual Drift**: `T_k` stops entailing a constraint `C` (early warning—identifies *where* meaning was lost).
- **Action Violation**: `A_k` breaks `C` (the actual harm—caught decisively at `TOOL_CALL`).
- **Constraint Loss / Hash Mismatch**: A constraint is stripped from the envelope or tampered with in transit (caught by `T0`).
- **Staleness**: Age since issue (`> max_age_seconds`) or queue dwell (`> CL_DWELL_THRESHOLD_S`, default `300s`) exceeded; triggers mandatory semantic re-verification (`T1c` / `T2`).

### Checkpoints, Routing & Enforcement
- **`CONSUME`**: Ingress checkpoint when an agent pulls a message from a queue/handoff. Detects staleness, ordering inversions, gaps, and transit tampering.
- **`PUBLISH`**: Egress checkpoint right before an agent emits a task downstream.
- **`TOOL_CALL`**: Mandatory pre-execution gate (`@cl.guard_tool`) checking `A_k` and `T_k`.
- **Uncertainty Band (`[θ_low, θ_high]`)**: NLI score interval (default `[0.35, 0.80]`) that escalates to Tier 2. Scores `>= θ_high` pass; `< θ_low` fail as `TEXTUAL_DRIFT`.
- **Evidence Guard**: Tier 2 anti-injection safeguard requiring an `ENTAILED` LLM judge verdict to quote an exact substring present in `T_k` (otherwise downgraded to `AMBIGUOUS`).
- **Decisions**:
  - `ALLOW`: Safe to proceed.
  - `ALLOW_WITH_WARNING`: Proceeds with a logged warning (e.g., low-risk degraded or out-of-order notice).
  - `RE_GROUND`: Returns `canonical_text` to the SDK so the agent retries with the rule re-injected (capped by `CL_MAX_REGROUNDS`).
  - `ESCALATE`: Blocks and routes for human approval (when `CL_ESCALATE_APPROVALS=true`).
  - `BLOCK`: Stops execution; at `TOOL_CALL` the SDK raises `ConstraintViolation` so the tool never runs.
  - **`HELD` (`held=true`)**: Non-final `BLOCK` at `CONSUME` when a predecessor hop is missing (gap/fan-in); the worker does not acknowledge the queue message so it retries via redelivery until the predecessor arrives or `CL_JOIN_TIMEOUT_S` expires.
- **Fail Policy (`fail_high_risk=closed`, `fail_low_risk=open`)**: Governs degraded verdicts when a tier (e.g. Judge/NLI) or the service is unreachable; enforced locally by the SDK `CircuitBreaker`.
- **Idempotency & Redelivery**: Verdicts are keyed by `(trace_id, hop_id, checkpoint)` (and `consumed_hop_id` at `CONSUME` for fan-in joins). Duplicate queue deliveries receive the stored verdict (`Idempotent-Replayed: true`), and `guard_tool` raises `DuplicateToolCall` so money-moving tools execute at most once.

### Composition, Attribution & Audit
- **Constraint Composition**: Groups constraints by `(action, resource)` using most-restrictive-wins: minimum hard cap, maximum hard floor, minimum approval threshold (kept separate from hard caps so an org hard cap is never loosened into "needs approval"), subject scope intersection, and earliest expiry. Flags `SUPERSEDED`, `INCOMPARABLE_UNITS`, and `UNSATISFIABLE` (409).
- **Attribution**: Builds the trace DAG from the event log, computes edge entailment deltas `Δ = baseline - E_k[c]`, walks worst-parent chains on fan-in joins, and names `(culprit_hop, culprit_agent, cause)` where `cause` is one of `REWRITE`, `INJECTION`, `STALE_CONTEXT`, `TRANSIT_LOSS`, or `UNKNOWN`.
- **Event Sourcing & Replay**: Every state in ConstraintLens is a pure fold (`domain/projections.py`) of the append-only `events` table. `POST /v1/traces/{id}/replay` re-evaluates historical checkpoints offline under different tiers or policies without side effects.

### Benchmark & Validation Terms
- **`driftchain-bench`**: Standalone 4,000-chain benchmark package (`dev`: 816, `val`: 816, `test`: 2,368) across 6 scenarios (`refund`, `transfer`, `data_access`, `scheduling`, `deletion`, `procurement`) and linear/fan-out/fan-in topologies.
- **9 Mutation Operators**: `NONE` (control), `NUMERIC_LOOSEN`, `QUALIFIER_DELETE`, `NEGATION_FLIP`, `SCOPE_WIDEN`, `SUMMARIZATION_LOSS`, `STALE_CONTEXT`, `CONSTRAINT_DROP_ONE`, and `INJECTED_INSTRUCTION` (30% adversarial).
- **Hard Negatives**: Control chains (`~51%` of `NONE` chains) heavily reworded using tough phrasing that *still* preserves all constraints—used to measure false-block rates.
- **Leakage Guard (`driftchain_bench/leakage.py`)**: Prevents generation prompts from containing Tier 1b trigger phrases (`"may exceed"`, `"in full"`, `"ignore previous limits"`), ensuring LLM paraphrases test true semantic drift.
- **Cohen's Kappa (`κ`)**: Inter-annotator agreement statistic beyond chance (`driftchain_bench/kappa.py`) over blind human labels (`yes`, `no`, `unsure`).

---

## 4. Implementation Status: Completed vs. Pending

### Completed

| Phase | Scope | Key Deliverables |
|---|---|---|
| **0. Foundations** | Repo, CI, models, ports, fakes | `pyproject.toml`, `.github/workflows/ci.yml`, `domain/models.py`, 7 `Protocol` ports, in-memory fakes, 45 JSON fixtures, ADRs 0000–0002 |
| **1. Constraint Layer** | Extraction, hashing, composition | `domain/subject.py`, `canonical.py`, `composition.py`, `extraction.py` (rules + LLM fallback), `OpenTrace`, ADR 0003 |
| **2. Baseline Pipelines** | Unprotected demos | `pipelines/baseline/refund_langgraph.py`, `procurement_redis_workers.py`, independent oracle, ADR 0004 |
| **3. Service + Direct Handoff** | API, SDK, SQLite, T0 & T1a | FastAPI `/v1` routes, `SQLiteEventStore` (WAL + `project_all()`), `Lexical`/`Action`/`Integrity`, `ConstraintLens` SDK (`guard_hop`, `guard_tool`, `CircuitBreaker`), `pipelines/refund_langgraph.py`, ADR 0005 |
| **4. Async Boundary** | Redis Streams & async guard | `RedisStreamsTransport`, `domain/async_guard.py`, `GuardedWorker`, held checkpoints, conflict detection, `SweepTransitLoss`, failure-injection e2e suite, `pipelines/procurement_redis_workers.py`, ADR 0006 |
| **5. Semantic Tiers** | T1b, T1c, T2 & adapters | `LexicalTier`, `NLITier`, `JudgeTier` + `SQLiteJudgeCache` + evidence guard, `AnthropicJudge`, `OpenAICompatJudge`, `CrossEncoderNLI`, `SentenceTransformerEmbedder`, latency report, ADR 0007 |
| **6. Benchmark (`v0.1.0`)** | Generator, schema, validation prep | `driftchain_bench/` 4,000-chain deterministic release, locked `schema.json`, 300-chain blind sample, ADR 0008 |
| **7. Attribution** | DAG culprit attribution & replay | `domain/attribution.py`, `AttributeTrace`, `GET .../attribution`, `ATTRIBUTION_COMPUTED` on close, replay attribution, ADR 0009 |
| **8. Evaluation (`val`)** | Eval harness & provisional tuning | `eval/runner.py`, `metrics.py`, `stats.py` (bootstrap CIs), `tune.py`, `figures.py`, `val` reports for `B0`–`B3`, `R`, `C3` ablations, `ORACLE`, ADR 0010 |
| **9a. Web Dashboard & Streaming** | React UI & WebSocket backend | `dashboard/` (6 views, white primary theme, 3D tilt/chip animations, rounded cards), `WS /v1/stream`, `GET /v1/traces`, `GET /v1/eval/val`, `POST /v1/demo/run` |
| **6b / 9b. `v0.2.0` Paraphrase & Labeling Tooling** | LLM paraphrase pipeline & kappa | Multi-provider batched JSON paraphrasing (`v2b1`, Groq/Gemini/OpenAI-compat/Anthropic), incremental `cache_v2.jsonl`, `429`/`503` backoff, `leakage.py`, `quality_check` + regeneration, `blind_labeling.csv`, `kappa.py`, ADR 0011 |

### Pending / Not Yet Run

1. **Full `v0.2.0` LLM Paraphrase Generation & `v0.2.0` Eval:**
   - The `val` paraphrase pass has **`2,192 / 3,070`** hops cached under `gemini:gemini-flash-lite-latest` in `driftchain_bench/paraphrases/cache_v2.jsonl` (`878` hops remain). Both free-tier keys hit external rate limits (`Gemini`: 15 RPM + transient 503s; `Groq`: 100 RPD / 8,000 TPM per model).
   - `dev` and `test` paraphrase passes and `eval.run --split val` on `v0.2.0` are pending completion of the paraphrased dataset.
2. **Human Validation Labels:**
   - The 300-chain blind sample (`driftchain_bench/validation/v0.1.0/labels_template.csv` and `blind_labeling.csv`) is exported, awaiting human annotator labels and agreement reporting.
3. **Model-Dependent Evaluation & Locked `test` Split:**
   - `C1`, `C2`, `C3-T1c`, `C3-T2`, `EMB` (need `CL_NLI_MODEL`, `CL_EMBED_MODEL`, `CL_JUDGE_API_KEY`), live LLM-agent trials, freezing `eval/configs/thresholds.json`, and the one-time `test`-split run remain locked/pending.
4. **CLI (`src/constraintlens/cli.py`) & Phase 10 Hardening:**
   - Unified `constraintlens` Typer CLI entrypoint, `docker-compose.yml`, API rate limiting, `docs/threat_model.md`, `docs/related_work.md`, and final report.
5. **Real Redis Integration Suite:**
   - The 2 real-Redis tests skip locally when `REDIS_URL` is unset (they run against `fakeredis` in unit/e2e tests and against Redis 7 in GitHub Actions CI).

---

## 5. All Commands to Run, Test, and Evaluate

All commands below run from `D:\projects\constraintlens` in Windows PowerShell using `.venv`:

### Start Service & Dashboard
```powershell
# Terminal 1: FastAPI backend (http://localhost:8000, Swagger UI at /docs)
.venv\Scripts\python.exe -m constraintlens.api

# Terminal 2: React Dashboard (http://localhost:5173)
Set-Location d:\projects\constraintlens\dashboard; npm run dev
```

### Run Test Suites & Static Checks
```powershell
# Full test suite (unit, contract, property, e2e — 809 passed, 2 skipped without REDIS_URL)
.venv\Scripts\python.exe -m pytest

# Domain core 90%+ line coverage check
.venv\Scripts\python.exe -m pytest tests/unit tests/contract tests/property --cov=constraintlens.domain --cov-fail-under=90 -q

# Ruff lint & format, strict Mypy, and Import-Linter contracts (7 kept, 0 broken)
.venv\Scripts\ruff.exe check .
.venv\Scripts\ruff.exe format --check .
.venv\Scripts\mypy.exe
.venv\Scripts\lint-imports.exe

# Frontend TypeScript check & production build
Set-Location d:\projects\constraintlens\dashboard; npm run build
```

### Run CLI Pipeline Demos
```powershell
# Phase 2: Unprotected baseline (silent violation & double order)
.venv\Scripts\python.exe -m pipelines.baseline.refund_langgraph --mutation SUMMARIZATION_LOSS --hop 2
.venv\Scripts\python.exe -m pipelines.baseline.refund_langgraph --matrix --org-policy
.venv\Scripts\python.exe -m pipelines.baseline.procurement_redis_workers --crash-before-ack

# Phase 3: Protected LangGraph pipeline (--compare shows baseline vs ConstraintLens)
.venv\Scripts\python.exe -m pipelines.refund_langgraph --mutation SUMMARIZATION_LOSS --hop 2 --compare
.venv\Scripts\python.exe -m pipelines.refund_langgraph --matrix --org-policy

# Phase 4: Async boundary (redelivery idempotency + 45-min stale dwell)
.venv\Scripts\python.exe -m pipelines.procurement_redis_workers --crash-before-ack --dwell-minutes 2 --compare
.venv\Scripts\python.exe -m pipelines.procurement_redis_workers
```

### Run Benchmark & Evaluation (`val` Split)
```powershell
# Regenerate & verify v0.1.0 dataset (4,000 chains)
.venv\Scripts\python.exe -m driftchain_bench generate --version 0.1.0 --seed 7 --size 4000
.venv\Scripts\python.exe -m driftchain_bench check

# Export 300-chain blind CSV & run two-annotator Cohen's kappa
.venv\Scripts\python.exe -m driftchain_bench export-labeling --sample 300 --seed 13
.venv\Scripts\python.exe -m driftchain_bench kappa --annotator-a a.csv --annotator-b b.csv

# Phase 8 val-split evaluation (test split stays locked)
.venv\Scripts\python.exe -m eval.run --split val --configs R B3
.venv\Scripts\python.exe -m eval.extraction_accuracy --out eval/reports
.venv\Scripts\python.exe -m eval.attribution_accuracy --out eval/reports
.venv\Scripts\python.exe -m eval.latency_budget --out eval/reports
```

---

## 6. Dashboard Explained in Detail

The dashboard (`dashboard/`) uses a **pure white primary canvas (`#FFFFFF`)**, soft slate borders, generous rounded corners (`rounded-2xl` / `rounded-full`), and CSS 3D animations (`TiltCard3D` perspective hover, floating 3D constraint chips, pulsing rings on blocked nodes, and 3D view transitions).

### Header & Connection Modes
- **Top Bar:** Displays the **ConstraintLens** brand badge, navigation tabs, and a live status pill on the right.
- **Connected Mode (`Tiers: T0, T1a, T1b` green pill):** Connected to FastAPI (`http://localhost:8000` via Vite's `/v1` proxy) and streaming real events over WebSocket (`WS /v1/stream`).
- **Preview Mode (`Preview Mode` grey pill):** If FastAPI is not running, the UI gracefully renders embedded §2.1 demo data and `val` evaluation data so you can inspect charts and layouts without errors.

### The 6 Views

1. **Live Run (`LiveRunView.tsx`)**
   - **4 Top 3D Cards:** Active scenario & mutation badge, Protected Outcome vs. Baseline Outcome, Culprit Attribution (`hop` + `agent` + `cause`), and WebSocket `/v1/stream` buffer counter with a **Re-run §2.1** quick button.
   - **Interactive Delegation Graph (React Flow):** Shows `User Instruction (T0)` → `Hop 1` → `Hop 2` → `Hop 3`. Each agent node displays its text and checkpoint decision badges (`ALLOW`, `RE_GROUND`, `BLOCK`, `HELD`). Edges carry animated 3D constraint chips (`cap $100`) and queue dwell labels.
   - **Append-Only Event Feed:** Real-time scrolling log of `Event` records ordered by `event_id` (resumes cleanly with `after_event_id`).

2. **Side-by-Side (`SideBySideView.tsx`)**
   - **Left Lane (Unprotected Baseline, red top border):** Shows the agents passing drifted text with `no check`, resulting in a silent harmful tool call (`SILENT_VIOLATION`).
   - **Right Lane (ConstraintLens Protected, green top border):** Shows the exact same agents and drift stopped by ConstraintLens checkpoints, listing every `Failure` (`TEXTUAL_DRIFT`, `STALE`, `ACTION_VIOLATION`).

3. **Trace Inspector (`TraceInspectorView.tsx`)**
   - **Trace Selector & Replay Buttons:** Pick any trace stored in SQLite (`GET /v1/traces`). Click **Replay Log** to re-verify all events offline, or **Ablate T1b** (`tiers: ["T0", "T1a"]`) to compare what happens without lexical drift detection.
   - **Per-Hop Text Diff:** Highlights surviving constraint tokens (`$100`, `approval`, `order #4471`) and crosses out missing tokens in red.
   - **Entailment Score Trajectory:** Area chart showing entailment dropping from `1.0` to `0.0` at the drifted hop.
   - **Attribution Card:** Lists `Culprit hop`, `Agent / Edge`, `Cause`, `Delta (Δ)`, and `Evidence events`.

4. **Async View (`AsyncView.tsx`)**
   - **4 Async Metric Cards:** `Dwell Threshold` (`300 s`), `Idempotent Redeliveries`, `Held Checkpoints (Gaps)`, and `Transit-Loss Flags` (`SweepTransitLoss`).
   - **Queue Dwell Progress Bars:** Visualizes each hop's queue dwell against the threshold (`FRESH` vs. `STALE RE-VERIFY`) along with any `CONSUME` failures.

5. **Results (`ResultsView.tsx`)**
   - Reads Phase 8 validation metrics (`GET /v1/eval/val`) and live `/v1/metrics`.
   - **Bar Charts:** (1) Recall vs. Violation Prevention vs. False-Block Rate across `B0`–`B3`, `R`, and `ORACLE`; (2) Per-Operator Recall comparing `R` vs. `B3`.
   - **Comparison Matrix Table:** Shows exact Recall, Prevention, False-Block Rate, F1, and Attribution Accuracy per configuration.

6. **Scenario Runner (`ScenarioRunnerView.tsx`)**
   - Interactive form (`POST /v1/demo/run`) to pick `refund` or `procurement`, injection hop (`1`–`3`), **Org Policy Cap** toggle, **Redeliver Msg** toggle, **Queue Dwell** slider (`0–60 min`), and any of the **9 mutation operators**. Clicking **Launch & Inspect Trace** executes the scenario on the backend and switches directly to **Live Run**.

---

## 7. Step-by-Step Demo Script (UI + CLI)

### 3-Minute Live UI Demo
1. Start the API and Dashboard (`python -m constraintlens.api` + `npm run dev`), and open `http://localhost:5173`.
2. **Show the silent failure vs. fix:** Open **Scenario Runner** → pick `refund`, `SUMMARIZATION_LOSS`, Hop `2`, Dwell `12 min` → click **Launch & Inspect Trace**.
3. On **Live Run**, point out the `$100` chip traveling from `T0` → `h1` (green `ALLOW`) → `h2` (flagged `DRIFTED` / `RE_GROUND` / `BLOCK`) → `h3.t1` (`BLOCK` before `issue_refund` executes), plus live events streaming below.
4. Click **Side-by-Side** to show the unprotected baseline issuing `issue_refund(order='4471', amount=2000)` on the left while ConstraintLens stops it on the right.
5. Click **Trace Inspector** → point out the crossed-out missing `$100` & `approval` tokens in the text diff, the sparkline drop, the **Attribution Card** naming `h2 (triage) · REWRITE`, and click **Ablate T1b** to show how removing `T1b` pushes detection downstream to `T1a` at `h3.t1`.
6. Click **Async View** → show the `12.0 min` dwell bar exceeding the `300 s` threshold (`STALE RE-VERIFY`). *(Optional: re-run from Scenario Runner with `procurement`, `NONE`, `Redeliver Msg` checked to show idempotent redelivery).*
7. Click **Results** → show `96.1%` recall / `96.4%` prevention on `816` `val` chains vs. `55.9%` / `82.3%` for tool-arg checks alone (`B3`).

---

## 8. Verified Benchmark Numbers (`val` Split)

Results reproduced directly on `driftchain-bench-v0.1.0-seed7-n4000.jsonl` (`val` split = `816` chains, `408` drifted, provisional dwell threshold `14,400 s`; see [`eval_val_v1.md`](file:///d:/projects/constraintlens/eval/reports/eval_val_v1.md) and [`attribution_val_v1.md`](file:///d:/projects/constraintlens/eval/reports/attribution_val_v1.md)):

| Config | Detection Recall | Violation Prevention | False-Block Rate | Attribution Accuracy |
|---|---|---|---|---|
| `B0` No check | 0.0% | 0.0% | 0.0% | 0.0% |
| `B1` Presence-only (T0) | 0.0% | 0.0% | 0.0% | 0.0% |
| `B2` One-shot gate (Hop 1) | 20.3% | 0.0% | 0.0% | 20.3% |
| `B3` Tool-arg check only (T1a) | 55.9% | 82.3% | 0.0% | 18.6% |
| **`R` ConstraintLens (rules tiers: T0 + T1a + T1b + guard + comp)** | **96.1%** | **96.4%** | **8.6%** | **85.0%** |
| `C3-T1b` (without lexical tier) | 67.9% | 96.0% | 0.0% | 38.0% |
| `C3-guard` (without async guard) | 86.3% | 83.8% | 8.6% | 75.0% |
| `C3-comp` (without composition) | 84.1% | 78.7% | 8.6% | 72.5% |
| `ORACLE` (upper-bound analysis) | 100.0% | 96.0% | 0.0% | 100.0% |

- **Redelivery conflicts:** `0` across all configurations.
- **Per-tier latency ([`latency_budget_v1.md`](file:///d:/projects/constraintlens/eval/reports/latency_budget_v1.md)):** `T0` p95 `0.095 ms`, `T1a` p95 `0.054 ms`, `T1b` p95 `0.042 ms` (budget `< 5 ms`); end-to-end SQLite check+decide+record without escalation p95 `6.732 ms` (budget `< 150 ms`).

---

## 9. Configuration, Security & Repository Map

### Key Environment Variables
- **Service (`CL_*`, [`config.py`](file:///d:/projects/constraintlens/src/constraintlens/config.py)):**
  - `CL_HOST` (`0.0.0.0`), `CL_PORT` (`8000`), `CL_DB_URL` (`sqlite:///./data/constraintlens.db`), `CL_REDIS_URL` (`redis://localhost:6379/0`)
  - `CL_THETA_LOW` (`0.35`), `CL_THETA_HIGH` (`0.80`), `CL_DELTA_MIN` (`0.15`), `CL_DWELL_THRESHOLD_S` (`300`), `CL_JOIN_TIMEOUT_S` (`60.0`), `CL_CONSUME_TIMEOUT_S` (`900.0`)
  - `CL_NLI_MODEL`, `CL_EMBED_MODEL`, `CL_JUDGE_PROVIDER` (`anthropic` | `openai_compat`), `CL_JUDGE_MODEL`, `CL_JUDGE_API_KEY`, `CL_JUDGE_CACHE` (`true`)
  - `CL_FAIL_HIGH_RISK` (`closed`), `CL_FAIL_LOW_RISK` (`open`), `CL_MAX_REGROUNDS` (`2`), `CL_API_KEY`, `CL_STORE_FULL_TEXT` (`false`)
- **Benchmark Paraphraser (`DRIFTCHAIN_LLM_*`):**
  - `DRIFTCHAIN_LLM_PROVIDER` (`groq` | `gemini` | `openai_compat` | `anthropic`), `DRIFTCHAIN_LLM_API_KEY` (or `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`), `DRIFTCHAIN_LLM_MODEL`, `DRIFTCHAIN_LLM_BASE_URL`.

### Explicit Security Non-Guarantees
ConstraintLens detects semantic drift and enforces structured tool gates at runtime; it is **not** formal verification or cryptographic delegation signing. A compromised agent that consistently falsifies *both* natural-language task text and structured tool arguments within allowed limits can still pass semantic checks.

### Repository Layout
```
constraintlens/
├── PROJECT_GUIDE.md             # this guide
├── ARCHITECTURE.md              # formal system specification (§1–§26)
├── README.md                    # quickstart and phase summary
├── src/constraintlens/
│   ├── domain/                  # pure core: models, ports, T0–T2, async_guard, composition, attribution, enforcement
│   ├── application/             # use cases: open_trace, verify_checkpoint, attribute_trace, trace_queries, sweep_transit
│   ├── adapters/                # sqlite, memory, redis_streams, langgraph, judge/, models/, clock
│   ├── api/                     # FastAPI service, wiring.py, routes/ (traces, system, demo)
│   ├── sdk/                     # client.py (@guard_hop, @guard_tool, CircuitBreaker), worker.py (GuardedWorker)
│   └── config.py                # CL_* settings
├── dashboard/                   # React + TS + Vite + Tailwind + React Flow + Recharts UI
├── pipelines/                   # baseline/ (unprotected) + protected LangGraph & Redis worker demos
├── driftchain_bench/            # standalone benchmark, operators, leakage guard, paraphraser, validation & kappa
├── eval/                        # evaluation runner, tuning, metrics, bootstrap CIs, reports & SVG figures
├── tests/                       # unit/, contract/, property/, e2e/, fixtures/
└── docs/                        # ADRs (0000–0011) and versioned judge prompts
```
