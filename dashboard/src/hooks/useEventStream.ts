import { useEffect, useRef, useState } from 'react'
import type { EventRecord } from '../types/constraintlens'

export function useEventStream(traceId?: string) {
  const [events, setEvents] = useState<EventRecord[]>([])
  const [connected, setConnected] = useState(false)
  const cursorRef = useRef(0)

  useEffect(() => {
    let closed = false
    let ws: WebSocket | null = null
    let retryTimer: number | null = null

    const connect = () => {
      if (closed) return
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      const params = new URLSearchParams({ after_event_id: String(cursorRef.current) })
      if (traceId) params.set('trace_id', traceId)
      const url = `${proto}//${window.location.host}/v1/stream?${params.toString()}`
      ws = new WebSocket(url)

      ws.onopen = () => {
        if (!closed) setConnected(true)
      }
      ws.onmessage = (msg) => {
        try {
          const ev = JSON.parse(msg.data) as EventRecord
          if (ev.event_id > cursorRef.current) {
            cursorRef.current = ev.event_id
            setEvents((prev) => [...prev.slice(-299), ev])
          }
        } catch {
          // ignore malformed frames
        }
      }
      ws.onclose = () => {
        if (closed) return
        setConnected(false)
        retryTimer = window.setTimeout(connect, 2000)
      }
      ws.onerror = () => {
        ws?.close()
      }
    }

    connect()
    return () => {
      closed = true
      if (retryTimer !== null) window.clearTimeout(retryTimer)
      ws?.close()
    }
  }, [traceId])

  return { events, connected, clear: () => setEvents([]) }
}
