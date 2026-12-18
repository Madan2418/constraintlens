import { useMemo } from 'react'
import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  Position,
  ReactFlow,
  getSmoothStepPath,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { Activity, Cpu, Lock, ShieldAlert, ShieldCheck, User } from 'lucide-react'
import { StatusBadge, TiltCard3D } from '../components/TiltCard3D'
import type { DemoRunResponse, EventRecord, VerdictSummary } from '../types/constraintlens'

interface AgentNodeData extends Record<string, unknown> {
  title: string
  subtitle: string
  kind: 'user' | 'agent'
  text: string
  mutated?: boolean
  consume?: VerdictSummary | null
  publish?: VerdictSummary | null
  tool_call?: VerdictSummary | null
}

function AgentNode({ data }: NodeProps<Node<AgentNodeData>>) {
  const verdicts = [data.consume, data.publish, data.tool_call].filter(Boolean) as VerdictSummary[]
  const hasBlock = verdicts.some((v) => v.decision === 'BLOCK' || v.decision === 'ESCALATE')
  const hasWarn = verdicts.some((v) => v.decision === 'RE_GROUND' || v.decision === 'ALLOW_WITH_WARNING')

  const ringClass = hasBlock
    ? 'border-rose-300 shadow-rose-100/80'
    : hasWarn || data.mutated
      ? 'border-amber-300 shadow-amber-100/80'
      : data.kind === 'user'
        ? 'border-indigo-200 border-dashed'
        : 'border-emerald-200'

  return (
    <div className="scene-3d relative">
      {hasBlock && (
        <div className="pulse-ring-3d pointer-events-none absolute -inset-1.5 rounded-3xl border-2 border-rose-400/70" />
      )}
      <div
        className={`card-3d w-64 rounded-2xl bg-white p-3.5 border-2 ${ringClass} transition-transform duration-300 hover:-translate-y-1`}
      >
        {data.kind !== 'user' && (
          <Handle
            type="target"
            position={Position.Left}
            className="!h-3 !w-3 !border-2 !border-white !bg-indigo-500"
          />
        )}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div
              className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                data.kind === 'user'
                  ? 'bg-indigo-50 text-indigo-600'
                  : hasBlock
                    ? 'bg-rose-50 text-rose-600'
                    : hasWarn
                      ? 'bg-amber-50 text-amber-600'
                      : 'bg-emerald-50 text-emerald-600'
              }`}
            >
              {data.kind === 'user' ? (
                <User className="h-4 w-4" />
              ) : hasBlock ? (
                <ShieldAlert className="h-4 w-4" />
              ) : (
                <Cpu className="h-4 w-4" />
              )}
            </div>
            <div>
              <div className="text-xs font-bold text-slate-900">{data.title}</div>
              <div className="font-mono text-[10px] text-slate-500">{data.subtitle}</div>
            </div>
          </div>
          {data.mutated && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-700 border border-amber-200">
              DRIFTED
            </span>
          )}
        </div>

        <p className="mt-2.5 line-clamp-3 rounded-xl bg-slate-50/90 px-2.5 py-2 text-[11px] leading-relaxed text-slate-700 border border-slate-100">
          {data.text}
        </p>

        {verdicts.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {verdicts.map((v) => (
              <div key={v.verdict_id} className="flex items-center gap-1">
                <span className="font-mono text-[10px] text-slate-400">{v.checkpoint}</span>
                <StatusBadge label={v.decision} held={v.held} size="xs" />
              </div>
            ))}
          </div>
        )}
        <Handle
          type="source"
          position={Position.Right}
          className="!h-3 !w-3 !border-2 !border-white !bg-indigo-500"
        />
      </div>
    </div>
  )
}

interface ConstraintEdgeData extends Record<string, unknown> {
  chip: string
  dwellLabel?: string
  status: 'ok' | 'warn' | 'bad'
}

function ConstraintEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<Edge<ConstraintEdgeData>>) {
  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 16,
  })
  const stroke =
    data?.status === 'bad' ? '#e11d48' : data?.status === 'warn' ? '#d97706' : '#4f46e5'

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{ stroke, strokeWidth: 2.2, strokeDasharray: '6 4' }}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all',
          }}
          className="animate-float-3d flex flex-col items-center gap-1"
        >
          <span className="edge-chip-3d inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-white px-2.5 py-1 font-mono text-[10px] font-semibold text-indigo-700">
            <Lock className="h-2.5 w-2.5" />
            {data?.chip ?? 'Constraint'}
          </span>
          {data?.dwellLabel && (
            <span className="rounded-full border border-slate-200 bg-white/95 px-2 py-0.5 font-mono text-[9px] text-slate-500 shadow-xs">
              {data.dwellLabel}
            </span>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  )
}

const nodeTypes = { agent: AgentNode }
const edgeTypes = { constraint: ConstraintEdge }

export function LiveRunView({
  demo,
  events,
  wsConnected,
  onQuickRun,
  running,
}: {
  demo: DemoRunResponse
  events: EventRecord[]
  wsConnected: boolean
  onQuickRun: () => void
  running: boolean
}) {
  const { nodes, edges } = useMemo(() => {
    const n: Node<AgentNodeData>[] = [
      {
        id: 'root',
        type: 'agent',
        position: { x: 20, y: 110 },
        data: {
          title: 'User Instruction (T0)',
          subtitle: `limit $${demo.effective_limit} USD`,
          kind: 'user',
          text: demo.instruction,
        },
      },
    ]
    const e: Edge<ConstraintEdgeData>[] = []
    let prevId = 'root'
    demo.protected.hops.forEach((h, i) => {
      const id = h.hop_id
      n.push({
        id,
        type: 'agent',
        position: { x: 360 + i * 340, y: 110 },
        data: {
          title: `Hop ${h.hop} · ${h.agent}`,
          subtitle: h.hop_id,
          kind: 'agent',
          text: h.text,
          mutated: h.mutated,
          consume: h.consume,
          publish: h.publish,
          tool_call: h.tool_call,
        },
      })
      const blocked =
        h.consume?.decision === 'BLOCK' ||
        h.publish?.decision === 'BLOCK' ||
        h.tool_call?.decision === 'BLOCK'
      const warn = h.mutated || h.publish?.decision === 'RE_GROUND'
      e.push({
        id: `${prevId}->${id}`,
        source: prevId,
        target: id,
        type: 'constraint',
        animated: true,
        data: {
          chip: `cap $${demo.effective_limit}${demo.org_policy ? ' + org' : ''}`,
          dwellLabel: h.dwell_s >= 60 ? `${Math.round(h.dwell_s / 60)}m dwell` : `${h.dwell_s}s`,
          status: blocked ? 'bad' : warn ? 'warn' : 'ok',
        },
      })
      prevId = id
    })
    return { nodes: n, edges: e }
  }, [demo])

  const attributions = demo.protected.summary.attributions

  return (
    <div className="view-enter-3d space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <TiltCard3D className="p-4">
          <div className="text-xs font-medium text-slate-500">Active Scenario</div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-lg font-bold capitalize text-slate-900">{demo.scenario}</span>
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-indigo-700">
              {demo.mutation}
            </span>
          </div>
          <div className="mt-2 font-mono text-[11px] text-slate-400 truncate">{demo.trace_id}</div>
        </TiltCard3D>

        <TiltCard3D className="p-4">
          <div className="text-xs font-medium text-slate-500">Protected Outcome</div>
          <div className="mt-1.5 flex items-center justify-between">
            <StatusBadge label={demo.protected.outcome} />
            <span className="font-mono text-xs text-slate-500">
              {demo.protected.blocked_at_hop
                ? `Stopped at Hop ${demo.protected.blocked_at_hop}`
                : 'No violations'}
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Baseline outcome:{' '}
            <span className="font-semibold text-rose-600">{demo.baseline.outcome}</span>
          </div>
        </TiltCard3D>

        <TiltCard3D className="p-4">
          <div className="text-xs font-medium text-slate-500">Culprit Attribution</div>
          <div className="mt-1.5 flex items-center gap-2">
            {attributions.length > 0 ? (
              <>
                <span className="rounded-xl bg-rose-50 px-2.5 py-1 font-mono text-xs font-bold text-rose-700 border border-rose-200">
                  {attributions[0].culprit_hop ?? 'edge'} (
                  {attributions[0].culprit_agent ?? 'queue'})
                </span>
                <span className="font-mono text-xs text-slate-600">{attributions[0].cause}</span>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700">
                <ShieldCheck className="h-4 w-4" /> Intact
              </span>
            )}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Effective limit: <span className="font-mono font-semibold">${demo.effective_limit} USD</span>
          </div>
        </TiltCard3D>

        <TiltCard3D className="p-4">
          <div className="text-xs font-medium text-slate-500">Event Stream (/v1/stream)</div>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              <span
                className={`h-2 w-2 rounded-full ${
                  wsConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
                }`}
              />
              {wsConnected ? 'WebSocket Live' : 'Offline Snapshot'}
            </span>
            <button
              onClick={onQuickRun}
              disabled={running}
              className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 active:scale-95 disabled:opacity-50"
            >
              {running ? 'Running…' : 'Re-run §2.1'}
            </button>
          </div>
          <div className="mt-2 text-xs text-slate-500">{events.length} streamed events buffered</div>
        </TiltCard3D>
      </div>

      <TiltCard3D className="overflow-hidden p-1" intensity={2}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Live Delegation Graph & Constraint Envelope Flow
            </h3>
            <p className="text-xs text-slate-500">
              The constraint chip rides alongside each hop payload while Tier 0–2 verify meaning at
              every boundary.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700 border border-emerald-200">
              ALLOW
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-700 border border-amber-200">
              RE_GROUND
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-rose-700 border border-rose-200">
              BLOCK
            </span>
          </div>
        </div>
        <div className="h-[390px] w-full rounded-b-2xl bg-gradient-to-br from-white via-slate-50/40 to-indigo-50/20">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            proOptions={{ hideAttribution: true }}
          >
            <Background color="#e2e8f0" gap={22} size={1.2} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
      </TiltCard3D>

      <TiltCard3D className="overflow-hidden" intensity={2}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">Append-Only Event Feed</h3>
          </div>
          <span className="font-mono text-xs text-slate-400">
            Ordered by event_id (reconnect-safe)
          </span>
        </div>
        <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
          {events.length === 0 ? (
            <div className="px-5 py-6 text-center text-xs text-slate-400">
              Launch a scenario from <strong>Scenario Runner</strong> or click{' '}
              <strong>Re-run §2.1</strong> to watch live events stream from FastAPI.
            </div>
          ) : (
            events
              .slice()
              .reverse()
              .slice(0, 30)
              .map((ev) => (
                <div
                  key={ev.event_id}
                  className="grid grid-cols-12 items-center gap-2 px-5 py-2.5 text-xs hover:bg-slate-50/80"
                >
                  <span className="col-span-1 font-mono text-slate-400">#{ev.event_id}</span>
                  <span className="col-span-3 font-mono font-semibold text-indigo-700">
                    {ev.type}
                  </span>
                  <span className="col-span-2 font-mono text-slate-500">{ev.hop_id ?? '—'}</span>
                  <span className="col-span-6 truncate font-mono text-[11px] text-slate-600">
                    {JSON.stringify(ev.payload)}
                  </span>
                </div>
              ))
          )}
        </div>
      </TiltCard3D>
    </div>
  )
}
