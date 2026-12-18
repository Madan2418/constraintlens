import { Clock, Layers, RefreshCw, ShieldAlert } from 'lucide-react'
import { StatusBadge, TiltCard3D } from '../components/TiltCard3D'
import type { DemoRunResponse, HealthStatus, MetricsSummary } from '../types/constraintlens'

export function AsyncView({
  demo,
  health,
  metrics,
}: {
  demo: DemoRunResponse
  health: HealthStatus | null
  metrics: MetricsSummary | null
}) {
  const dwellThreshold = health?.async_guard.dwell_threshold_s ?? 300
  const redeliveries = metrics?.redeliveries ?? 0
  const held = metrics?.held ?? demo.protected.summary.held.length
  const transitLosses = metrics?.transit_losses ?? demo.protected.summary.transit_losses.length

  return (
    <div className="view-enter-3d space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <TiltCard3D className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Dwell Threshold</span>
            <Clock className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900">{dwellThreshold} s</div>
          <div className="mt-1 text-xs text-slate-500">Triggers mandatory semantic re-check</div>
        </TiltCard3D>

        <TiltCard3D className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Idempotent Redeliveries</span>
            <RefreshCw className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900">{redeliveries}</div>
          <div className="mt-1 text-xs text-slate-500">
            Keyed by (trace_id, hop_id, checkpoint)
          </div>
        </TiltCard3D>

        <TiltCard3D className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Held Checkpoints (Gaps)</span>
            <Layers className="h-4 w-4 text-violet-600" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900">{held}</div>
          <div className="mt-1 text-xs text-slate-500">
            Join timeout: {health?.async_guard.join_timeout_s ?? 60} s
          </div>
        </TiltCard3D>

        <TiltCard3D className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Transit-Loss Flags</span>
            <ShieldAlert className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900">{transitLosses}</div>
          <div className="mt-1 text-xs text-slate-500">
            Sweeper: {health?.async_guard.sweeper ?? 'on'}
          </div>
        </TiltCard3D>
      </div>

      <TiltCard3D className="p-5" intensity={3}>
        <h3 className="text-sm font-bold text-slate-900">Per-Edge Queue Dwell & Staleness Guard</h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Every queue edge measures dwell from transport enqueue time against the freshness bound.
        </p>

        <div className="mt-4 space-y-3">
          {demo.protected.hops.map((h) => {
            const pct = Math.min(100, Math.round((h.dwell_s / Math.max(dwellThreshold, 1)) * 100))
            const isStale = h.dwell_s > dwellThreshold
            return (
              <div
                key={h.hop_id}
                className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-800">
                      Edge → {h.hop_id} ({h.agent})
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold border ${
                        isStale
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {isStale ? 'STALE RE-VERIFY' : 'FRESH'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-700">
                      {h.dwell_s >= 60 ? `${(h.dwell_s / 60).toFixed(1)} min` : `${h.dwell_s} s`}
                    </span>
                    {h.consume && <StatusBadge label={h.consume.decision} held={h.consume.held} size="xs" />}
                  </div>
                </div>
                <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${
                      isStale ? 'bg-amber-500' : 'bg-indigo-600'
                    }`}
                    style={{ width: `${Math.max(4, pct)}%` }}
                  />
                </div>
                {h.consume && h.consume.failures.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {h.consume.failures.map((f, idx) => (
                      <span
                        key={idx}
                        className="rounded-xl border border-rose-100 bg-white px-2.5 py-1 font-mono text-[11px] text-rose-700"
                      >
                        {f.kind}: {f.detail}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </TiltCard3D>
    </div>
  )
}
