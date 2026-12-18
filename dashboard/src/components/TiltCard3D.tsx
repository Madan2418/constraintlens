import { useState, type ReactNode } from 'react'
import type { Decision } from '../types/constraintlens'

export function TiltCard3D({
  children,
  className = '',
  intensity = 5,
}: {
  children: ReactNode
  className?: string
  intensity?: number
}) {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 })

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const px = (e.clientX - rect.left) / rect.width - 0.5
    const py = (e.clientY - rect.top) / rect.height - 0.5
    setTilt({ rx: -py * intensity, ry: px * intensity })
  }

  return (
    <div className="scene-3d">
      <div
        onMouseMove={onMove}
        onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateZ(0)`,
        }}
        className={`card-3d rounded-2xl bg-white border border-slate-200/90 ${className}`}
      >
        {children}
      </div>
    </div>
  )
}

const DECISION_STYLES: Record<string, string> = {
  ALLOW: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ALLOWED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ALLOW_WITH_WARNING: 'bg-amber-50 text-amber-700 border-amber-200',
  RE_GROUND: 'bg-amber-50 text-amber-700 border-amber-200',
  ESCALATE: 'bg-orange-50 text-orange-700 border-orange-200',
  BLOCK: 'bg-rose-50 text-rose-700 border-rose-200',
  BLOCKED: 'bg-rose-50 text-rose-700 border-rose-200',
  SILENT_VIOLATION: 'bg-rose-50 text-rose-700 border-rose-200',
  DEGRADED: 'bg-amber-50 text-amber-700 border-amber-200',
  OPEN: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  HELD: 'bg-violet-50 text-violet-700 border-violet-200',
}

export function StatusBadge({
  label,
  held,
  size = 'sm',
}: {
  label: Decision | string
  held?: boolean
  size?: 'xs' | 'sm'
}) {
  const key = held ? 'HELD' : label
  const style = DECISION_STYLES[key] ?? 'bg-slate-100 text-slate-700 border-slate-200'
  const pad = size === 'xs' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-mono font-semibold tracking-tight ${pad} ${style}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {held ? 'HELD' : label}
    </span>
  )
}
