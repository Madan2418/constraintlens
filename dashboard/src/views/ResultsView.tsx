import { useMemo } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { BarChart3 } from 'lucide-react'
import { TiltCard3D } from '../components/TiltCard3D'
import type { EvalValBundle, MetricsSummary } from '../types/constraintlens'

export function ResultsView({
  bundle,
  metrics,
}: {
  bundle: EvalValBundle
  metrics: MetricsSummary | null
}) {
  const results = bundle.eval?.results ?? {}

  const headlineRows = useMemo(
    () =>
      Object.entries(results)
        .filter(([, v]) => v.run && v.headline)
        .map(([id, v]) => ({
          id,
          label: v.label,
          recall: Math.round((v.headline?.detection_recall ?? 0) * 1000) / 10,
          prevention: Math.round((v.headline?.violation_prevention ?? 0) * 1000) / 10,
          fbr: Math.round((v.headline?.false_block_rate ?? 0) * 1000) / 10,
          attribution: Math.round((v.headline?.attribution_accuracy ?? 0) * 1000) / 10,
          f1: v.headline?.f1 != null ? `${(v.headline.f1 * 100).toFixed(1)}%` : '–',
        })),
    [results],
  )

  const operatorRows = useMemo(() => {
    const rOp = results.R?.by_operator ?? {}
    const b3Op = results.B3?.by_operator ?? {}
    return Object.keys(rOp)
      .filter((k) => k !== 'NONE')
      .map((op) => ({
        op: op.replace('_', ' '),
        R: Math.round((rOp[op]?.detection_recall ?? 0) * 1000) / 10,
        B3: Math.round((b3Op[op]?.detection_recall ?? 0) * 1000) / 10,
      }))
  }, [results])

  return (
    <div className="view-enter-3d space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Benchmark Evaluation (`val` Split · {bundle.eval?.chains ?? 816} Chains)
            </h2>
            <p className="text-xs text-slate-500">
              {bundle.eval?.benchmark ?? 'driftchain-bench-v0.1.0'} · Test split locked until
              thresholds freeze.
            </p>
          </div>
        </div>
        {metrics && (
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-slate-700">
              Live verdicts: {metrics.total_verdicts}
            </span>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-slate-700">
              Cache hit: {(metrics.cache_hit_rate * 100).toFixed(1)}%
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <TiltCard3D className="p-5" intensity={3}>
          <h3 className="text-sm font-bold text-slate-900">
            Recall vs. Violation Prevention vs. False-Block Rate (%)
          </h3>
          <div className="mt-4 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={headlineRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="id" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="recall" name="Detection Recall %" fill="#4f46e5" radius={[8, 8, 0, 0]} />
                <Bar
                  dataKey="prevention"
                  name="Violation Prevention %"
                  fill="#059669"
                  radius={[8, 8, 0, 0]}
                />
                <Bar dataKey="fbr" name="False-Block %" fill="#e11d48" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </TiltCard3D>

        <TiltCard3D className="p-5" intensity={3}>
          <h3 className="text-sm font-bold text-slate-900">
            Per-Operator Recall: ConstraintLens (`R`) vs. Tool-Arg Only (`B3`)
          </h3>
          <div className="mt-4 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={operatorRows} layout="vertical" margin={{ left: 32 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis
                  type="category"
                  dataKey="op"
                  width={125}
                  tick={{ fontSize: 10, fill: '#475569' }}
                />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="R" name="ConstraintLens (R)" fill="#4f46e5" radius={[0, 8, 8, 0]} />
                <Bar dataKey="B3" name="Tool-arg only (B3)" fill="#94a3b8" radius={[0, 8, 8, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </TiltCard3D>
      </div>

      <TiltCard3D className="overflow-hidden" intensity={2}>
        <div className="border-b border-slate-100 px-5 py-3">
          <h3 className="text-sm font-bold text-slate-900">Configuration Comparison Matrix</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Config</th>
                <th className="px-4 py-3">Detection Recall</th>
                <th className="px-4 py-3">Violation Prevention</th>
                <th className="px-4 py-3">False-Block Rate</th>
                <th className="px-4 py-3">F1</th>
                <th className="px-4 py-3">Attribution Acc.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {headlineRows.map((r) => (
                <tr key={r.id} className={r.id === 'R' ? 'bg-indigo-50/40 font-semibold' : ''}>
                  <td className="px-5 py-3 font-mono text-slate-900">
                    <span className="font-bold">{r.id}</span> ·{' '}
                    <span className="font-sans text-slate-600">{r.label}</span>
                  </td>
                  <td className="px-4 py-3 font-mono">{r.recall.toFixed(1)}%</td>
                  <td className="px-4 py-3 font-mono">{r.prevention.toFixed(1)}%</td>
                  <td className="px-4 py-3 font-mono">{r.fbr.toFixed(1)}%</td>
                  <td className="px-4 py-3 font-mono">{r.f1}</td>
                  <td className="px-4 py-3 font-mono">{r.attribution.toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </TiltCard3D>
    </div>
  )
}
