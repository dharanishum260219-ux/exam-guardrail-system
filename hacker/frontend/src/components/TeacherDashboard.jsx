/**
 * TeacherDashboard.jsx — Simplified teacher dashboard view.
 *
 * Features:
 *  • Shows sessions attended by students
 *  • Shows total violations and trust score per student
 *  • Provides an expandable activity log for each student session
 *
 * This is intended to be shown directly after teacher login (no route change).
 */

import { useState, useEffect, useRef } from 'react'
import { Eye, AlertTriangle, Wifi, WifiOff } from 'lucide-react'
import { WS_BASE_URL, API_BASE_URL } from '../config/network'

function StatusPill({ status }) {
  const isActive = status === 'active'
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full
                     ${isActive
                       ? 'bg-green-50 text-green-700'
                       : 'bg-gray-100 text-gray-500'}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-green-500' : 'bg-gray-400'}`} />
      {isActive ? 'Active' : 'Completed'}
    </span>
  )
}

function SessionRow({ session, onView, hasSnapshot }) {
  return (
    <tr className="hover:bg-orange-50/45 transition-colors">
      <td className="px-6 py-4 font-medium text-stone-800">
        <div className="flex items-center gap-2">
          {session.student}
          {hasSnapshot ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-700">
              <span className="w-2 h-2 rounded-full bg-orange-700" />
              Snapshot
            </span>
          ) : null}
        </div>
      </td>
      <td className="px-6 py-4 font-mono text-xs text-stone-600">{session.studentId}</td>
      <td className="px-6 py-4 text-stone-600">{new Date(session.startedAt).toLocaleString()}</td>
      <td className="px-6 py-4">
        <StatusPill status={session.status} />
      </td>
      <td className="px-6 py-4 text-right">
        <button
          onClick={() => onView(session)}
          className="text-xs font-semibold text-orange-800 hover:text-orange-900 bg-orange-100/80 hover:bg-orange-200/80 px-3 py-1.5 rounded-lg transition-colors"
        >
          <span className="flex items-center gap-1">
            <Eye className="w-3.5 h-3.5" />
            Details
          </span>
        </button>
      </td>
    </tr>
  )
}

export default function TeacherDashboard({ adminId = 'teacher' }) {
  const [sessions, setSessions] = useState([])
  const [eventsBySession, setEventsBySession] = useState({})
  const [selectedSessionId, setSelectedSessionId] = useState(null)
  const [wsConnected, setWsConnected] = useState(false)
  const [loadError, setLoadError] = useState('')

  const [searchQuery, setSearchQuery] = useState('')
  const [focusLatest, setFocusLatest] = useState(false)
  const [sortBy, setSortBy] = useState('startedAt')
  const [sortDir, setSortDir] = useState('desc')

  const wsRef = useRef(null)

  useEffect(() => {
    let cancelled = false

    const loadSessions = async () => {
      setLoadError('')
      try {
        const res = await fetch(`${API_BASE_URL}/api/v1/sessions/summary`)
        if (!res.ok) throw new Error('Failed to load sessions')
        const data = await res.json()
        if (!cancelled) setSessions(Array.isArray(data) ? data : [])
      } catch (err) {
        if (!cancelled) {
          setLoadError('Unable to load sessions. Live updates will still appear.')
          setSessions([])
        }
      }
    }

    loadSessions()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const ws = new WebSocket(`${WS_BASE_URL}/ws/admin/${adminId}`)
    wsRef.current = ws

    ws.onopen = () => {
      setWsConnected(true)
      console.log('[WS] Teacher connected')
    }
    ws.onclose = () => {
      setWsConnected(false)
      console.log('[WS] Teacher disconnected')
    }

    ws.onmessage = (evt) => {
      try {
        const data = JSON.parse(evt.data)
        const { session_id, event_type, trust_score, payload, result_sheet, timestamp } = data
        const studentId = payload?.student_id || session_id
        const studentName = payload?.student_name || result_sheet?.student_name || 'Unknown Student'

        setEventsBySession((prev) => {
          const existing = prev[session_id] || []
          const nextEvent = {
            id: `${session_id}-${Date.now()}`,
            eventType: event_type,
            timestamp: timestamp || new Date().toISOString(),
            reason: payload?.reason || null,
            details: payload,
          }
          return {
            ...prev,
            [session_id]: [nextEvent, ...existing].slice(0, 20),
          }
        })

        setSessions((prev) => {
          const idx = prev.findIndex((s) => s.id === session_id || s.studentId === studentId)
          const existing = idx >= 0 ? prev[idx] : null

          const updated = {
            id: session_id,
            student: studentName,
            studentId,
            startedAt: existing?.startedAt || new Date().toISOString(),
            status: event_type === 'EXAM_SUBMITTED' ? 'completed' : existing?.status || 'active',
            trustScore: trust_score ?? existing?.trustScore ?? 100,
            violations:
              event_type === 'VIOLATION_DETECTED'
                ? (existing?.violations ?? 0) + 1
                : existing?.violations ?? 0,
            resultSheet: result_sheet || existing?.resultSheet || null,
          }

          if (idx >= 0) {
            const next = [...prev]
            next[idx] = { ...next[idx], ...updated }
            return next
          }

          return [updated, ...prev]
        })
      } catch (err) {
        console.error('[WS] Failed to parse message:', err)
      }
    }

    return () => ws.close()
  }, [adminId])

  const selectedSession = selectedSessionId
    ? sessions.find((s) => s.id === selectedSessionId) || null
    : null

  const hasSnapshot = (sessionId) => {
    const events = eventsBySession[sessionId] || []
    return events.some((ev) => ev.details?.snapshot)
  }

  const filteredSessions = sessions.filter((s) => {
    if (!searchQuery.trim()) return true
    const q = searchQuery.trim().toLowerCase()
    return (
      String(s.student).toLowerCase().includes(q) ||
      String(s.studentId).toLowerCase().includes(q)
    )
  })

  const sortedSessions = [...filteredSessions].sort((a, b) => {
    const dir = sortDir === 'asc' ? 1 : -1
    if (sortBy === 'violations') {
      return (a.violations ?? 0) - (b.violations ?? 0) || 0 * dir
    }
    if (sortBy === 'trustScore') {
      return (a.trustScore ?? 0) - (b.trustScore ?? 0) || 0 * dir
    }
    // startedAt
    const aTime = new Date(a.startedAt).getTime() || 0
    const bTime = new Date(b.startedAt).getTime() || 0
    return (aTime - bTime) * dir
  })

  const selectedSessionEvents = selectedSession
    ? eventsBySession[selectedSession.id] || []
    : []

  const formatDateTime = (value) => {
    if (!value) return 'N/A'
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString()
  }

  useEffect(() => {
    if (!focusLatest) return
    if (filteredSessions.length === 0) {
      setSelectedSessionId(null)
      return
    }
    setSelectedSessionId(filteredSessions[0].id)
  }, [focusLatest, filteredSessions])

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="sticky top-0 z-50 border-b border-gray-200 bg-white/75 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-xl font-bold text-stone-900">Teacher Dashboard</span>
            <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${wsConnected ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-orange-50 text-orange-700 border border-orange-200'}`}>
              {wsConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {wsConnected ? 'LIVE' : 'OFFLINE'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-xs text-stone-600">
              Logged in as <span className="font-semibold text-stone-900">{adminId}</span>
            </div>
            <div className="inline-flex items-center gap-2 rounded-full bg-orange-50 px-3 py-1 text-xs font-semibold text-stone-700">
              <AlertTriangle className="w-4 h-4 text-orange-600" />
              {filteredSessions.some((s) => hasSnapshot(s.id)) ? 'Snapshots available' : 'No snapshots yet'}
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <div className="rounded-2xl border border-white/70 bg-white/82 shadow-[0_20px_50px_rgba(120,53,15,0.13)] backdrop-blur">
              <div className="px-6 py-4 border-b border-orange-100 bg-[linear-gradient(120deg,rgba(255,252,246,0.9),rgba(255,246,233,0.66))]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h2 className="text-base font-bold text-stone-900">Active Student Sessions</h2>
                    {loadError ? (
                      <p className="text-xs text-stone-500 mt-1">{loadError}</p>
                    ) : (
                      <p className="text-xs text-stone-500 mt-1">Click a student to view their violation timeline.</p>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="relative">
                      <input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search student name or ID…"
                        className="w-full sm:w-72 rounded-xl border border-orange-200 bg-white px-3 py-2 text-sm text-stone-700 placeholder:text-stone-400 focus:border-orange-400 focus:ring-4 focus:ring-orange-100"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-semibold text-stone-500 hover:text-stone-700"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-600">
                      <input
                        type="checkbox"
                        checked={focusLatest}
                        onChange={(e) => setFocusLatest(e.target.checked)}
                        className="h-4 w-4 rounded border-orange-300 text-orange-600 focus:ring-orange-500"
                      />
                      Focus newest session
                    </label>

                    <div className="flex items-center gap-2">
                      <label className="text-xs font-semibold text-stone-600">Sort by</label>
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value)}
                        className="rounded-xl border border-orange-200 bg-white px-3 py-2 text-sm text-stone-700 focus:border-orange-400 focus:ring-4 focus:ring-orange-100"
                      >
                        <option value="startedAt">Start time</option>
                        <option value="violations">Violations</option>
                        <option value="trustScore">Trust score</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                        className="rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-orange-50"
                      >
                        {sortDir === 'asc' ? 'Asc' : 'Desc'}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-orange-50"
                    >
                      Clear filters
                    </button>
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-orange-50/60 text-left">
                      <th className="px-6 py-3 text-xs font-semibold text-stone-600 uppercase tracking-wider">Student</th>
                      <th className="px-6 py-3 text-xs font-semibold text-stone-600 uppercase tracking-wider">ID</th>
                      <th className="px-6 py-3 text-xs font-semibold text-stone-600 uppercase tracking-wider">Started</th>
                      <th className="px-6 py-3 text-xs font-semibold text-stone-600 uppercase tracking-wider">Status</th>
                      <th className="px-6 py-3 text-xs font-semibold text-stone-600 uppercase tracking-wider text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-orange-100/70">
                    {sessions.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-6 py-10 text-center text-sm text-stone-600">
                          {loadError
                            ? 'Unable to load sessions. Waiting for live events...'
                            : 'No sessions yet. Students will appear here once they start an exam.'}
                        </td>
                      </tr>
                    ) : (
                      filteredSessions.map((s) => (
                        <SessionRow key={s.id} session={s} onView={(session) => setSelectedSessionId(session.id)} hasSnapshot={hasSnapshot(s.id)} />
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className="rounded-2xl border border-white/70 bg-white/82 shadow-[0_20px_50px_rgba(120,53,15,0.13)] backdrop-blur p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-stone-900">Selected session</h3>
                  <p className="text-xs text-stone-500">Violations & activity timeline</p>
                </div>
                <button
                  onClick={() => setSelectedSessionId(null)}
                  className="text-xs font-semibold text-orange-700 hover:text-orange-900"
                >
                  Clear
                </button>
              </div>

              {selectedSession ? (
                <div className="mt-4 space-y-4">
                  <div className="text-sm">
                    <p className="font-semibold text-stone-900">{selectedSession.student}</p>
                    <p className="text-xs text-stone-500">{selectedSession.studentId}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs text-stone-600">
                    <div className="rounded-xl bg-orange-50/70 p-3">
                      <p className="font-semibold text-orange-800">Trust score</p>
                      <p className="mt-1 text-lg font-bold text-stone-900">{selectedSession.trustScore ?? '-'}</p>
                    </div>
                    <div className="rounded-xl bg-orange-50/70 p-3">
                      <p className="font-semibold text-orange-800">Violations</p>
                      <p className="mt-1 text-lg font-bold text-stone-900">{selectedSession.violations ?? 0}</p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-stone-500">Recent activity</p>
                    {selectedSessionEvents.length === 0 ? (
                      <p className="text-sm text-stone-500">No events received yet for this session.</p>
                    ) : (
                      <div className="space-y-2">
                        {selectedSessionEvents.map((event) => (
                          <div key={event.id} className="rounded-lg border border-orange-100 bg-white/80 p-3">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="text-sm font-semibold text-stone-800">{event.eventType}</p>
                                <p className="text-xs text-stone-500">{new Date(event.timestamp).toLocaleString()}</p>
                              </div>
                              <div className="text-xs text-stone-500">{event.reason || ''}</div>
                            </div>
                            {event.details?.snapshot ? (
                              <img
                                src={event.details.snapshot}
                                alt="Violation snapshot"
                                className="mt-2 w-full rounded-lg border border-orange-200 shadow-sm"
                              />
                            ) : null}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <p className="mt-4 text-sm text-stone-500">Select a student session to view detailed violations.</p>
              )}
            </div>

            <div className="rounded-2xl border border-white/70 bg-white/82 shadow-[0_20px_50px_rgba(120,53,15,0.13)] backdrop-blur p-6">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-600">
                <AlertTriangle className="w-4 h-4 text-orange-500" />
                <span>Violation insights</span>
              </div>
              <p className="mt-2 text-sm text-stone-500">
                This panel displays violations captured from student exams. Each violation includes a timestamp and, when possible, a webcam snapshot captured at the moment the violation was detected.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
