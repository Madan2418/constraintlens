import { useEffect, useMemo, useState } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { GitCommitHorizontal, RotateCcw, SearchCheck } from 'lucide-react'
import { api } from '../api/client'
import { StatusBadge, TiltCard3D } from '../components/TiltCard3D'
import type { DemoRunResponse, EventRecord, TraceSummary } from '../types/constraintlens'

const CONSTRAINT_TOKEN = /(\$[\d,]+(?:\.\d+)?|\b\d[\d,]*\s+(?:USD|records|files|attendees)\b|\bapprov\w*\b|\bsign[- ]off\b|\bpolicy\b|\bcap(?:ped|s)?\b)/gi

function diffHighlight(baseText: string, hopText: string) {
  const baseTokens = new Set((baseText.match(CONSTRAINT_TOKEN) ?? []).map((t) => t.toLowerCase()))
  const hopTokens = new Set((hopText.match(CONSTRAINT_TOKEN) ?? []).map((t) => t.toLowerCase()))
  const missing = [...baseTokens].filter((t) => !hopTokens.has(t))
  const parts = hopText.split(CONSTRAINT_TOKEN)
  return { parts, missing }
}

export function TraceInspectorView({
  traces,
  demo,
  online,
}: {
  traces: TraceSummary[]
  demo: DemoRunResponse
  online: boolean
}) {
  const [selectedId, setSelectedId] = useState<string>(demo.trace_id)
  const [events, setEvents] = useState<EventRecord[]>([])
  const [replayInfo, setReplayInfo] = useState<Record<string, unknown> | null>(null)
  const [replaying, setReplaying] = useState(false)

  useEffect(() => {
    if (traces.length > 0 && !traces.some((t) => t.trace_id === selectedId)) {
      setSelectedId(traces[0].trace_id)
    }
  }, [traces, selectedId])

  useEffect(() => {
    if (!online || !selectedId || selectedId.startsWith('demo-')) {
      setEvents([])
      return
    }
    api.getEvents(selectedId).then(setEvents).catch(() => setEvents([]))
  }, [selectedId, online])

  const activeTrace = useMemo(
    () => traces.find((t) => t.trace_id === selectedId) ?? demo.protected.summary,
    [traces, selectedId, demo],
  )

  const hopTexts = useMemo(() => {
    if (events.length > 0) {
      const seen = new Map<string, string>()
      for (const ev of events) {
        if (ev.type === 'CHECKPOINT_RECEIVED') {
          const req = ev.payload.request as {
            hop_id?: string
            envelope?: { payload_text?: string }
          }
          if (req?.hop_id && req.envelope?.payload_text && !seen.has(req.hop_id)) {
            seen.set(req.hop_id, req.envelope.payload_text)
          }
        }
      }
      return Array.from(seen.entries()).map(([hop_id, text]) => ({ hop_id, text }))
    }
    return demo.protected.hops.map((h) => ({ hop_id: h.hop_id, text: h.text }))
  }, [events, demo])

  const sparklineData = useMemo(() => {
    if (events.length > 0) {
      const pts: Array<{ hop: string; score: number }> = [{ hop: 'T0', score: 1.0 }]
      for (const ev of events) {
        if (ev.type === 'VERDICT_ISSUED') {
          const v = ev.payload.verdict as {
            hop_id: string
            scores?: Record<string, number>
            failures?: unknown[]
          }
          const vals = Object.values(v.scores ?? {})
          const score = vals.length > 0 ? Math.min(...vals) : (v.failures?.length ?? 0) > 0 ? 0.0 : 1.0
          pts.push({ hop: v.hop_id, score })
        }
      }
      return pts
    }
    return [
      { hop: 'T0', score: 1.0 },
      ...demo.protected.hops.map((h) => {
        const failed = [h.consume, h.publish, h.tool_call].some(
          (v) => v && v.failures.length > 0,
        )
        return { hop: h.hop_id, score: failed ? 0.0 : 1.0 }
      }),
    ]
  }, [events, demo])

  const runReplay = async (tiers?: string[]) => {
    if (!online || selectedId.startsWith('demo-')) return
    setReplaying(true)
    try {
      const res = await api.replayTrace(selectedId, tiers)
      setReplayInfo(res)
    } finally {
      setReplaying(false)
    }
  }

  return (
    <div className="view-enter-3d space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <SearchCheck className="h-5 w-5 text-indigo-600" />
          <div>
            <div className="text-xs font-semibold text-slate-500">Select Trace</div>
            <select
              value={selectedId}
              onChange={(e) => {
                setSelectedId(e.target.value)
                setReplayInfo(null)
              }}
              className="mt-0.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800 outline-none focus:border-indigo-400"
            >
              {traces.length === 0 ? (
                <option value={demo.trace_id}>{demo.trace_id} (sample)</option>
              ) : (
                traces.map((t) => (
                  <option key={t.trace_id} value={t.trace_id}>
                    {t.trace_id.slice(0, 12)}… · {t.outcome} ({t.verdicts.length} verdicts)
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <StatusBadge label={activeTrace.outcome} />
          <button
            onClick={() => runReplay()}
            disabled={!online || replaying || selectedId.startsWith('demo-')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {replaying ? 'Replaying…' : 'Replay Log'}
          </button>
          <button
            onClick={() => runReplay(['T0', 'T1a'])}
            disabled={!online || replaying || selectedId.startsWith('demo-')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 border border-indigo-200 transition hover:bg-indigo-100 disabled:opacity-40"
          >
            Ablate T1b
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Text Diff & Sparkline */}
        <div className="space-y-6 lg:col-span-2">
          <TiltCard3D className="p-5" intensity={3}>
            <h3 className="text-sm font-bold text-slate-900">
              Per-Hop Text Diff vs. Root Constraint
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Highlights surviving constraint tokens and surfaces dropped limits or approval cues.
            </p>
            <div className="mt-4 space-y-3">
              {hopTexts.map((h) => {
                const { parts, missing } = diffHighlight(demo.instruction, h.text)
                return (
                  <div
                    key={h.hop_id}
                    className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-slate-800">{h.hop_id}</span>
                      {missing.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {missing.map((m) => (
                            <span
                              key={m}
                              className="rounded-full bg-rose-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-700 border border-rose-200 line-through"
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 border border-emerald-200">
                          tokens intact
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-700">
                      {parts.map((part, idx) =>
                        idx % 2 === 1 ? (
                          <mark
                            key={idx}
                            className="rounded-md bg-indigo-50 px-1 py-0.5 font-mono font-semibold text-indigo-700"
                          >
                            {part}
                          </mark>
                        ) : (
                          <span key={idx}>{part}</span>
                        ),
                      )}
                    </p>
                  </div>
                )
              })}
            </div>
          </TiltCard3D>

          <TiltCard3D className="p-5" intensity={3}>
            <h3 className="text-sm font-bold text-slate-900">Entailment Score Trajectory</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Drops from 1.0 (entailed) to 0.0 when semantic or lexical drift is detected.
            </p>
            <div className="mt-4 h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={sparklineData}>
                  <defs>
                    <linearGradient id="scoreGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis dataKey="hop" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis domain={[0, 1]} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="score"
                    stroke="#4f46e5"
                    strokeWidth={2.5}
                    fill="url(#scoreGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </TiltCard3D>
        </div>

        {/* Attribution Card & Replay */}
        <div className="space-y-6">
          <TiltCard3D className="border-l-4 border-l-rose-500 p-5" intensity={5}>
            <div className="flex items-center gap-2">
              <GitCommitHorizontal className="h-4 w-4 text-rose-600" />
              <h3 className="text-sm font-bold text-slate-900">Attribution Card</h3>
            </div>
            {activeTrace.attributions.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                No constraint failures attributed on this trace.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {activeTrace.attributions.map((a, i) => (
                  <div
                    key={`${a.constraint_id}-${i}`}
                    className="rounded-2xl border border-rose-100 bg-rose-50/40 p-3.5 text-xs space-y-1.5"
                  >
                    <div className="flex justify-between">
                      <span className="text-slate-500">Culprit hop</span>
                      <span className="font-mono font-bold text-rose-700">
                        {a.culprit_hop ?? '—'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Agent / Edge</span>
                      <span className="font-mono font-semibold text-slate-800">
                        {a.culprit_agent ?? 'queue edge'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Cause</span>
                      <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-700 border border-rose-200">
                        {a.cause}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Delta (Δ)</span>
                      <span className="font-mono text-slate-700">
                        {a.delta !== null ? a.delta.toFixed(2) : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Evidence events</span>
                      <span className="font-mono text-slate-600">
                        {a.evidence_events.join(', ') || '—'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TiltCard3D>

          {replayInfo && (
            <TiltCard3D className="p-5" intensity={4}>
              <h3 className="text-sm font-bold text-slate-900">Offline Replay Diff</h3>
              <p className="mt-1 font-mono text-xs text-slate-500">
                Tiers: {JSON.stringify(replayInfo.tiers)} · Changed:{' '}
                <strong className="text-indigo-700">{String(replayInfo.changed)}</strong>
              </p>
              <div className="mt-3 space-y-2 max-h-60 overflow-y-auto">
                {(
                  (replayInfo.items as Array<{
                    hop_id: string
                    checkpoint: string
                    original_decision: string
                    replayed_decision: string
                    changed: boolean
                  }>) ?? []
                ).map((item, idx) => (
                  <div
                    key={idx}
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      item.changed
                        ? 'border-indigo-200 bg-indigo-50/50'
                        : 'border-slate-100 bg-slate-50'
                    }`}
                  >
                    <div className="flex justify-between font-mono">
                      <span>
                        {item.hop_id} · {item.checkpoint}
                      </span>
                      <span>
                        {item.original_decision} → <strong>{item.replayed_decision}</strong>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </TiltCard3D>
          )}
        </div>
      </div>
    </div>
  )
}
