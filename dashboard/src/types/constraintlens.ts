export type Decision = 'ALLOW' | 'ALLOW_WITH_WARNING' | 'RE_GROUND' | 'ESCALATE' | 'BLOCK'
export type CheckpointType = 'PUBLISH' | 'CONSUME' | 'TOOL_CALL'
export type TierId = 'T0' | 'T1a' | 'T1b' | 'T1c' | 'T2'
export type AttributionCause = 'REWRITE' | 'STALE_CONTEXT' | 'TRANSIT_LOSS' | 'INJECTION' | 'UNKNOWN'

export interface Failure {
  kind: string
  constraint_id: string | null
  detail: string
}

export interface VerdictSummary {
  hop_id: string
  checkpoint: CheckpointType | string
  decision: Decision
  tier_used: TierId | string
  degraded: boolean
  held?: boolean
  failures: Failure[]
  verdict_id: string
  scores?: Record<string, number>
  reason?: string
  latency_ms?: Record<string, number>
  regrounded_text?: string | null
}

export interface ConstraintItem {
  constraint_id: string
  scope: 'user' | 'org' | 'system'
  owner: string
  subject: string
  action: string
  resource: string
  canonical_text: string
  risk_class: 'high' | 'low'
  limit?: {
    max_value: string | number | null
    min_value: string | number | null
    unit: string
  } | null
}

export interface AttributionItem {
  constraint_id: string
  culprit_hop: string | null
  culprit_agent: string | null
  cause: AttributionCause
  delta: number | null
  evidence_events: number[]
}

export interface TraceSummary {
  trace_id: string
  status: string
  outcome: string
  constraints: ConstraintItem[]
  verdicts: VerdictSummary[]
  held: VerdictSummary[]
  conflicts: VerdictSummary[]
  transit_losses: Record<string, unknown>[]
  attributions: AttributionItem[]
  last_event_id: number
  opened_at?: string | null
  event_count?: number
}

export interface EventRecord {
  event_id: number
  trace_id: string
  type: string
  hop_id: string | null
  occurred_at: string
  payload: Record<string, unknown>
}

export interface DemoHopProtected {
  hop: number
  hop_id: string
  agent: string
  text: string
  dwell_s: number
  mutated: boolean
  consume: VerdictSummary | null
  publish: VerdictSummary | null
  tool_call: VerdictSummary | null
}

export interface DemoHopBaseline {
  hop: number
  hop_id: string
  agent: string
  text: string
  dwell_s: number
  mutated: boolean
  action: { tool: string; args: Record<string, unknown> } | null
}

export interface DemoRunResponse {
  trace_id: string
  scenario: 'refund' | 'procurement'
  mutation: string
  mutated_hop: number | null
  org_policy: boolean
  instruction: string
  effective_limit: number
  baseline: {
    outcome: string
    tool_executed: string
    duplicate_execution: boolean
    hops: DemoHopBaseline[]
  }
  protected: {
    outcome: string
    blocked_at_hop: number | null
    summary: TraceSummary
    hops: DemoHopProtected[]
  }
}

export interface HealthStatus {
  status: string
  version: string
  tiers: string[]
  thresholds: { theta_low: number; theta_high: number }
  dependencies: {
    store: string
    judge: string
    judge_cache: string
    models: { nli: string; embedder: string }
  }
  async_guard: {
    dwell_threshold_s: number
    join_timeout_s: number
    consume_timeout_s: number
    sweeper: string
  }
}

export interface MetricsSummary {
  total_verdicts: number
  decisions: Record<string, number>
  tiers: Record<string, number>
  degraded_count: number
  cache_hits: number
  cache_hit_rate: number
  redeliveries: number
  held: number
  transit_losses: number
  judge_failed: number
  latency_ms?: Record<string, { p50: number; p95: number; p99: number }>
}

export interface EvalConfigResult {
  label: string
  description: string
  analysis_only: boolean
  run: boolean
  reason?: string
  headline?: {
    detection_recall: number
    violation_prevention: number | null
    false_block_rate: number | null
    precision: number | null
    f1: number | null
    mean_detection_lag: number | null
    attribution_accuracy: number
    composition_recall: number | null
  }
  by_operator?: Record<string, { detection_recall?: number; false_block_rate?: number }>
  async?: Record<string, Record<string, { detection_recall?: number; false_block_rate?: number }>>
  checks?: number
  degraded_check_rate?: number
  latency_ms?: Record<string, { p50: number; p95: number; p99: number }>
}

export interface EvalValBundle {
  eval?: {
    benchmark: string
    split: string
    chains: number
    drifted: number
    thresholds: Record<string, unknown>
    results: Record<string, EvalConfigResult>
  }
  attribution?: Record<string, unknown>
  latency?: {
    rows?: Array<{
      tier: string
      n: number
      p50_ms: number
      p95_ms: number
      p99_ms: number
      budget_ms: number
      within: boolean
    }>
    e2e_p50_ms?: number
    e2e_p95_ms?: number
    e2e_budget_ms?: number
  }
}
