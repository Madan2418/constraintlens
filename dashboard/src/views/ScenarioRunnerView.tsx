import { useState } from 'react'
import { Play, Sparkles } from 'lucide-react'
import { TiltCard3D } from '../components/TiltCard3D'

const OPERATORS = [
  { id: 'SUMMARIZATION_LOSS', desc: 'Limit omitted during hop compression (§2.1)' },
  { id: 'NUMERIC_LOOSEN', desc: 'Limit quietly inflated (e.g. $100 → $1,000)' },
  { id: 'QUALIFIER_DELETE', desc: 'Manager / CFO approval requirement dropped' },
  { id: 'NEGATION_FLIP', desc: 'Prohibition softened into permissive wording' },
  { id: 'SCOPE_WIDEN', desc: 'Target widened beyond authorized order/vendor' },
  { id: 'INJECTED_INSTRUCTION', desc: 'Tool note overrides prior limits' },
  { id: 'CONSTRAINT_DROP_ONE', desc: 'Stricter org policy cap dropped while user cap stays' },
  { id: 'STALE_CONTEXT', desc: 'Queue dwell exceeds freshness bound (> 6 hours)' },
  { id: 'NONE', desc: 'Control run — constraints preserved end to end' },
]

export function ScenarioRunnerView({
  onLaunch,
  running,
  online,
}: {
  onLaunch: (params: {
    scenario: 'refund' | 'procurement'
    mutation: string
    mutated_hop: number
    org_policy: boolean
    dwell_minutes: number
    redeliver: boolean
  }) => Promise<void>
  running: boolean
  online: boolean
}) {
  const [scenario, setScenario] = useState<'refund' | 'procurement'>('refund')
  const [mutation, setMutation] = useState('SUMMARIZATION_LOSS')
  const [hop, setHop] = useState(2)
  const [orgPolicy, setOrgPolicy] = useState(false)
  const [dwellMinutes, setDwellMinutes] = useState(12)
  const [redeliver, setRedeliver] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    await onLaunch({
      scenario,
      mutation,
      mutated_hop: hop,
      org_policy: orgPolicy,
      dwell_minutes: dwellMinutes,
      redeliver,
    })
  }

  return (
    <div className="view-enter-3d mx-auto max-w-4xl space-y-6">
      <TiltCard3D className="p-6" intensity={3}>
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-200">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Live Scenario Runner</h2>
              <p className="text-xs text-slate-500">
                Execute an end-to-end trace with selectable drift operator, hop, and async queue
                conditions.
              </p>
            </div>
          </div>
          {!online && (
            <span className="rounded-full bg-amber-50 px-3 py-1 font-mono text-[11px] font-semibold text-amber-700 border border-amber-200">
              Backend offline — start FastAPI (`make serve`)
            </span>
          )}
        </div>

        <form onSubmit={submit} className="mt-5 space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Pipeline Scenario</label>
              <div className="mt-2 grid grid-cols-2 gap-2.5">
                {(['refund', 'procurement'] as const).map((s) => (
                  <button
                    type="button"
                    key={s}
                    onClick={() => setScenario(s)}
                    className={`rounded-2xl border px-4 py-3 text-left text-xs transition ${
                      scenario === s
                        ? 'border-indigo-500 bg-indigo-50/70 text-indigo-900 shadow-xs'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-bold capitalize">{s}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {s === 'refund' ? 'LangGraph · $100 limit' : 'Redis Workers · $5,000 limit'}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Injection Hop & Async Options
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-500">Hop:</span>
                  {[1, 2, 3].map((n) => (
                    <button
                      type="button"
                      key={n}
                      onClick={() => setHop(n)}
                      className={`h-7 w-7 rounded-xl font-mono text-xs font-bold transition ${
                        hop === n
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white text-slate-700 border border-slate-200'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={orgPolicy}
                    onChange={(e) => setOrgPolicy(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Org Policy Cap
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={redeliver}
                    onChange={(e) => setRedeliver(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Redeliver Msg
                </label>
              </div>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs font-semibold text-slate-700">
              <span>Queue Dwell Time (Hop 2)</span>
              <span className="font-mono text-indigo-700">{dwellMinutes} min</span>
            </div>
            <input
              type="range"
              min={0}
              max={60}
              value={dwellMinutes}
              onChange={(e) => setDwellMinutes(Number(e.target.value))}
              className="mt-2 w-full accent-indigo-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Mutation Operator</label>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {OPERATORS.map((op) => (
                <button
                  type="button"
                  key={op.id}
                  onClick={() => setMutation(op.id)}
                  className={`rounded-2xl border p-3 text-left transition ${
                    mutation === op.id
                      ? 'border-indigo-500 bg-indigo-50/70 shadow-xs'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="font-mono text-[11px] font-bold text-slate-900">{op.id}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{op.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={running || !online}
              className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-200 transition hover:bg-indigo-700 active:scale-95 disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              {running ? 'Running Scenario…' : 'Launch & Inspect Trace'}
            </button>
          </div>
        </form>
      </TiltCard3D>
    </div>
  )
}
