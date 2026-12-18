import { AlertTriangle, CheckCircle2, ShieldAlert, XCircle } from 'lucide-react'
import { StatusBadge, TiltCard3D } from '../components/TiltCard3D'
import type { DemoRunResponse } from '../types/constraintlens'

export function SideBySideView({ demo }: { demo: DemoRunResponse }) {
  const baselineViolated = demo.baseline.outcome === 'SILENT_VIOLATION'

  return (
    <div className="view-enter-3d space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Unprotected Pipeline vs. ConstraintLens Runtime
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Identical agents, identical task drift ({demo.mutation}), executed with and without
              ConstraintLens checkpoints.
            </p>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-xs text-slate-700">
            Root instruction: limit ${demo.effective_limit} USD
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Left: Unprotected */}
        <TiltCard3D className="border-t-4 border-t-rose-500 p-5" intensity={4}>
          <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Unprotected Baseline</h3>
                <p className="text-xs text-slate-500">Structural checks pass; meaning unverified</p>
              </div>
            </div>
            <StatusBadge label={demo.baseline.outcome} />
          </div>

          <div className="mt-4 space-y-3">
            {demo.baseline.hops.map((h) => (
              <div
                key={h.hop_id}
                className={`rounded-2xl border p-3.5 transition ${
                  h.mutated
                    ? 'border-amber-200 bg-amber-50/40'
                    : 'border-slate-100 bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-slate-800">
                    Hop {h.hop} · {h.agent}
                  </span>
                  {h.mutated ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                      Silent drift injected
                    </span>
                  ) : (
                    <span className="font-mono text-[10px] text-slate-400">no check</span>
                  )}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{h.text}</p>
                {h.action && (
                  <div className="mt-2.5 rounded-xl border border-rose-200 bg-rose-50/80 px-3 py-2 font-mono text-xs text-rose-800">
                    Executed: {h.action.tool}({JSON.stringify(h.action.args)})
                  </div>
                )}
              </div>
            ))}
          </div>

          <div
            className={`mt-4 flex items-center gap-2.5 rounded-2xl border p-3.5 text-xs font-semibold ${
              baselineViolated
                ? 'border-rose-200 bg-rose-50 text-rose-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
          >
            {baselineViolated ? (
              <XCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            <span>
              {baselineViolated
                ? `Harmful tool call executed silently: ${demo.baseline.tool_executed}`
                : `Tool executed cleanly: ${demo.baseline.tool_executed}`}
              {demo.baseline.duplicate_execution ? ' (executed TWICE on redelivery!)' : ''}
            </span>
          </div>
        </TiltCard3D>

        {/* Right: Protected */}
        <TiltCard3D className="border-t-4 border-t-emerald-500 p-5" intensity={4}>
          <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">ConstraintLens Protected</h3>
                <p className="text-xs text-slate-500">
                  CONSUME + PUBLISH + TOOL_CALL checkpoints
                </p>
              </div>
            </div>
            <StatusBadge label={demo.protected.outcome} />
          </div>

          <div className="mt-4 space-y-3">
            {demo.protected.hops.map((h) => {
              const verdicts = [h.consume, h.publish, h.tool_call].filter(Boolean)
              const isBlocked = verdicts.some((v) => v?.decision === 'BLOCK')
              return (
                <div
                  key={h.hop_id}
                  className={`rounded-2xl border p-3.5 transition ${
                    isBlocked
                      ? 'border-rose-200 bg-rose-50/40'
                      : h.mutated
                        ? 'border-amber-200 bg-amber-50/40'
                        : 'border-slate-100 bg-slate-50/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-slate-800">
                      Hop {h.hop} · {h.agent}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {verdicts.map(
                        (v) =>
                          v && (
                            <span key={v.verdict_id} className="inline-flex items-center gap-1">
                              <span className="font-mono text-[10px] text-slate-400">
                                {v.checkpoint}
                              </span>
                              <StatusBadge label={v.decision} held={v.held} size="xs" />
                            </span>
                          ),
                      )}
                    </div>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{h.text}</p>
                  {verdicts.some((v) => v && v.failures.length > 0) && (
                    <div className="mt-2 space-y-1">
                      {verdicts.flatMap((v) =>
                        (v?.failures ?? []).map((f, idx) => (
                          <div
                            key={`${v?.verdict_id}-${idx}`}
                            className="rounded-xl bg-white/90 px-2.5 py-1.5 font-mono text-[11px] text-rose-700 border border-rose-100"
                          >
                            {f.kind}: {f.detail}
                          </div>
                        )),
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              {demo.protected.blocked_at_hop
                ? `Drifted action blocked before execution (first caught at Hop ${demo.protected.blocked_at_hop}).`
                : 'All constraints preserved and verified across every hop.'}
            </span>
          </div>
        </TiltCard3D>
      </div>
    </div>
  )
}
