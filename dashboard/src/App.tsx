import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  BarChart3,
  Clock,
  GitCompare,
  PlayCircle,
  SearchCheck,
  ShieldCheck,
} from 'lucide-react'
import { FALLBACK_DEMO, FALLBACK_EVAL_VAL, api } from './api/client'
import { useEventStream } from './hooks/useEventStream'
import type {
  DemoRunResponse,
  EvalValBundle,
  HealthStatus,
  MetricsSummary,
  TraceSummary,
} from './types/constraintlens'
import { AsyncView } from './views/AsyncView'
import { LiveRunView } from './views/LiveRunView'
import { ResultsView } from './views/ResultsView'
import { ScenarioRunnerView } from './views/ScenarioRunnerView'
import { SideBySideView } from './views/SideBySideView'
import { TraceInspectorView } from './views/TraceInspectorView'

type TabId = 'live' | 'sbs' | 'inspector' | 'async' | 'results' | 'runner'

const TABS: Array<{ id: TabId; label: string; icon: typeof Activity }> = [
  { id: 'live', label: 'Live Run', icon: Activity },
  { id: 'sbs', label: 'Side-by-Side', icon: GitCompare },
  { id: 'inspector', label: 'Trace Inspector', icon: SearchCheck },
  { id: 'async', label: 'Async View', icon: Clock },
  { id: 'results', label: 'Results', icon: BarChart3 },
  { id: 'runner', label: 'Scenario Runner', icon: PlayCircle },
]

export function App() {
  const [tab, setTab] = useState<TabId>('live')
  const [demo, setDemo] = useState<DemoRunResponse>(FALLBACK_DEMO)
  const [traces, setTraces] = useState<TraceSummary[]>([])
  const [health, setHealth] = useState<HealthStatus | null>(null)
  const [metrics, setMetrics] = useState<MetricsSummary | null>(null)
  const [evalBundle, setEvalBundle] = useState<EvalValBundle>(FALLBACK_EVAL_VAL)
  const [online, setOnline] = useState(false)
  const [running, setRunning] = useState(false)

  const { events, connected } = useEventStream()

  const refresh = useCallback(async () => {
    try {
      const [h, m, tr, ev] = await Promise.all([
        api.health(),
        api.metrics(),
        api.listTraces(),
        api.evalVal(),
      ])
      setHealth(h)
      setMetrics(m)
      setTraces(tr)
      if (ev.eval) setEvalBundle(ev)
      setOnline(true)
    } catch {
      setOnline(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const launchScenario = async (params: {
    scenario: 'refund' | 'procurement'
    mutation: string
    mutated_hop: number
    org_policy: boolean
    dwell_minutes: number
    redeliver: boolean
  }) => {
    setRunning(true)
    try {
      const res = await api.runDemo(params)
      setDemo(res)
      await refresh()
      setTab('live')
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Crisp white sticky top bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-indigo-700 text-white shadow-md shadow-indigo-200">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-slate-900">
                  ConstraintLens
                </h1>
                <span className="rounded-full border border-indigo-100 bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700">
                  v{health?.version ?? '0.1.0'}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Semantic Constraint Drift Observatory · Async Multi-Agent Verification
              </p>
            </div>
          </div>

          {/* Rounded pill navigation */}
          <nav className="flex flex-wrap items-center gap-1 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-1">
            {TABS.map(({ id, label, icon: Icon }) => {
              const active = tab === id
              return (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all ${
                    active
                      ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              )
            })}
          </nav>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-semibold ${
                online
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 bg-slate-50 text-slate-600'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  online ? 'bg-emerald-500' : 'bg-slate-400'
                }`}
              />
              {online ? `Tiers: ${health?.tiers.join(', ')}` : 'Preview Mode'}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-7">
        {tab === 'live' && (
          <LiveRunView
            demo={demo}
            events={events}
            wsConnected={connected}
            running={running}
            onQuickRun={() =>
              launchScenario({
                scenario: 'refund',
                mutation: 'SUMMARIZATION_LOSS',
                mutated_hop: 2,
                org_policy: false,
                dwell_minutes: 12,
                redeliver: false,
              })
            }
          />
        )}
        {tab === 'sbs' && <SideBySideView demo={demo} />}
        {tab === 'inspector' && (
          <TraceInspectorView traces={traces} demo={demo} online={online} />
        )}
        {tab === 'async' && <AsyncView demo={demo} health={health} metrics={metrics} />}
        {tab === 'results' && <ResultsView bundle={evalBundle} metrics={metrics} />}
        {tab === 'runner' && (
          <ScenarioRunnerView onLaunch={launchScenario} running={running} online={online} />
        )}
      </main>
    </div>
  )
}

export default App
