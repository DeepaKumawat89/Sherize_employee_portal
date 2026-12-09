import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { collection, doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore'
import { Ban, CalendarClock, CheckCircle2, Clock3, FileText, LoaderCircle, PhoneCall, PhoneForwarded, PhoneMissed, PhoneOff, RefreshCw, ThumbsDown, ThumbsUp } from 'lucide-react'
import { auth, db } from '../services/firebase'
import { callEmployeeApi, callExistingFunction } from '../services/employee'
import { useDocument } from '../hooks/useFirestore'
import { Alert, cardClass, PageHeader, primaryButton, secondaryButton, StatusPill, inputClass } from '../components/ui'
import { errorMessage, formatDateTime } from '../shared/utils/format'

const OUTCOMES = [
  ['interested', 'Interested', ThumbsUp],
  ['not_interested', 'Not interested', ThumbsDown],
  ['callback', 'Callback', PhoneForwarded],
  ['no_answer', 'No answer', PhoneMissed],
  ['wrong_number', 'Wrong number', Ban],
]

const REQUEUE_OUTCOMES = ['callback', 'no_answer']
const SHORT_CALL_OUTCOMES = ['no_answer', 'wrong_number']
const TERMINAL_CALL_STATUSES = ['completed', 'failed']
const MIN_CALL_SECONDS = 5
const MIN_RETRY_DELAY_MS = 60000
const INITIAL_CALL = { id: '', sid: '', seconds: 0, active: false, connecting: false, ended: false }

const pad = (value) => String(value).padStart(2, '0')
const formatDuration = (total) => `${pad(Math.floor(total / 60))}:${pad(total % 60)}`
const maskPhone = (phone) => String(phone || '').replace(/(\d{2})\d+(\d{2})/, '$1••••••$2')

/** Value for <input type="datetime-local"> in the user's local time. */
const localInputValue = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)

/** Instruction sections to show, skipping empty or duplicated text. */
function buildGuidance(task, assignment) {
  const seen = new Set()
  return [
    ['INSTRUCTIONS', task.instructions],
    ['DESCRIPTION', task.description],
    ['CALL SCRIPT', task.script || assignment.script],
  ].filter(([, value]) => {
    const text = typeof value === 'string' ? value.trim() : ''
    if (!text || seen.has(text)) return false
    seen.add(text)
    return true
  })
}

const CenteredCard = memo(function CenteredCard({ iconSize, title, text, children }) {
  return (
    <div className={`${cardClass} p-6 text-center sm:p-10`}>
      <CheckCircle2 className="mx-auto text-emerald-600" size={iconSize} aria-hidden="true" />
      <h2 className="mt-4 text-xl font-black text-slate-950">{title}</h2>
      <p className="mt-2 text-sm text-slate-500">{text}</p>
      {children}
    </div>
  )
})

const LeadCard = memo(function LeadCard({ lead, deadline }) {
  return (
    <section className={`${cardClass} p-5 sm:p-6`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Current lead</p>
          <h2 className="mt-2 text-xl font-black text-slate-950">{lead.name || 'Unknown customer'}</h2>
          <p className="mt-1 text-sm text-slate-500">{maskPhone(lead.phone)}</p>
        </div>
        {lead.isRequeued && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700">
            <RefreshCw size={13} aria-hidden="true" />Retry #{lead.requeueCount || 1}
          </span>
        )}
      </div>
      {deadline && (
        <p className="mt-5 flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-xs font-semibold text-slate-600">
          <Clock3 size={15} aria-hidden="true" />TAT deadline: {formatDateTime(deadline)}
        </p>
      )}
    </section>
  )
})

const GuidanceCard = memo(function GuidanceCard({ title, text }) {
  return (
    <section className={`${cardClass} p-5 sm:p-6`}>
      <p className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-indigo-600"><FileText size={16} aria-hidden="true" />{title}</p>
      <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-7 text-slate-700">{text}</p>
    </section>
  )
})

function CallPanel({ call, overdue, onStart, onEnd }) {
  const status = call.connecting ? 'Connecting through Exotel…' : call.active ? 'Call in progress' : call.ended ? 'Call ended' : 'Ready to call'
  return (
    <section className={`${cardClass} p-5 sm:p-6`}>
      <div className="text-center">
        <PhoneCall className={`mx-auto ${call.active ? 'text-emerald-600' : 'text-slate-400'}`} size={30} aria-hidden="true" />
        <p className="mt-3 font-mono text-4xl font-black tracking-tight text-slate-950">{formatDuration(call.seconds)}</p>
        <p className="mt-1 text-xs font-semibold text-slate-400">{status}</p>
      </div>
      <div className="mt-6">
        {call.active ? (
          <button type="button" onClick={onEnd} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-700">
            <PhoneOff size={18} aria-hidden="true" />End call
          </button>
        ) : (
          <button type="button" onClick={onStart} disabled={call.connecting || overdue} className={`${primaryButton} w-full`}>
            {call.connecting ? <LoaderCircle className="animate-spin" size={18} aria-hidden="true" /> : <PhoneCall size={18} aria-hidden="true" />}
            Connect via Exotel
          </button>
        )}
      </div>
    </section>
  )
}

function OutcomeForm({ outcome, requeueAt, notes, submitting, overdue, onSelect, onRequeueChange, onNotesChange, onSubmit }) {
  return (
    <section className={`${cardClass} p-5 sm:p-6`}>
      <h2 className="font-black text-slate-950">Call outcome</h2>
      <div className="mt-4 flex flex-wrap gap-2">
        {OUTCOMES.map(([value, label, Icon]) => (
          <button
            type="button"
            key={value}
            onClick={() => onSelect(value)}
            aria-pressed={outcome === value}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-bold transition ${outcome === value ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
          >
            <Icon size={15} aria-hidden="true" />{label}
          </button>
        ))}
      </div>

      {REQUEUE_OUTCOMES.includes(outcome) && (
        <label className="mt-5 block">
          <span className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-700"><CalendarClock size={17} aria-hidden="true" />Retry date and time</span>
          <input
            type="datetime-local"
            min={localInputValue(new Date(Date.now() + MIN_RETRY_DELAY_MS))}
            value={requeueAt}
            onChange={(event) => onRequeueChange(event.target.value)}
            className={inputClass}
          />
          <span className="mt-2 block text-xs leading-5 text-slate-500">Only this lead returns for retry under the same task.</span>
        </label>
      )}

      <label className="mt-5 block">
        <span className="mb-2 block text-sm font-bold text-slate-700">Call notes (optional)</span>
        <textarea value={notes} onChange={(event) => onNotesChange(event.target.value)} rows={4} className={`${inputClass} resize-y py-3`} placeholder="Record useful details from the conversation…" />
      </label>

      <button type="button" onClick={onSubmit} disabled={submitting || overdue} className={`${primaryButton} mt-5 w-full`}>
        {submitting ? <LoaderCircle className="animate-spin" size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
        Submit lead outcome
      </button>
    </section>
  )
}

export default function TaskExecution() {
  const { assignmentId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()

  const preloadedState = location.state?.assignment?.id === assignmentId ? location.state : null
  const hasPreloadedTask = Boolean(preloadedState?.task && preloadedState?.progress)

  const [subscribeLiveAssignment, setSubscribeLiveAssignment] = useState(() => !hasPreloadedTask)
  const assignmentRef = useMemo(
    () => (subscribeLiveAssignment ? doc(db, 'task_assignments', assignmentId) : null),
    [assignmentId, subscribeLiveAssignment],
  )
  const { data: liveAssignment, loading: assignmentLoading, error: assignmentError } = useDocument(assignmentRef)
  const assignment = liveAssignment || preloadedState?.assignment || null

  const [task, setTask] = useState(() => preloadedState?.task || null)
  const [progress, setProgress] = useState(() => preloadedState?.progress || null)
  const [guidance, setGuidance] = useState(() => (
    preloadedState?.task ? buildGuidance(preloadedState.task, preloadedState.assignment) : []
  ))
  const [loading, setLoading] = useState(() => !hasPreloadedTask)
  const [error, setError] = useState('')
  const [outcome, setOutcome] = useState('')
  const [notes, setNotes] = useState('')
  const [requeueAt, setRequeueAt] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [call, setCall] = useState(INITIAL_CALL)

  const timerRef = useRef(null)
  const unsubscribeRef = useRef(null)
  const callEndedRef = useRef(false)
  const fetchingRef = useRef(false)
  const prevAssignmentIdRef = useRef(assignmentId)
  const initializedKeyRef = useRef(hasPreloadedTask ? `${assignmentId}:${preloadedState.assignment.taskId}` : '')

  const lead = progress?.lead
  const deadline = useMemo(() => (progress?.tatDeadline ? new Date(Number(progress.tatDeadline)) : null), [progress?.tatDeadline])
  const overdue = Boolean(deadline && deadline < new Date())

  const stopTimer = useCallback(() => window.clearInterval(timerRef.current), [])
  const stopListening = useCallback(() => {
    unsubscribeRef.current?.()
    unsubscribeRef.current = null
  }, [])
  const startTimer = useCallback(() => {
    stopTimer()
    timerRef.current = window.setInterval(() => setCall((current) => ({ ...current, seconds: current.seconds + 1 })), 1000)
  }, [stopTimer])

  const applyProgress = useCallback((progressData, expectedTaskId) => {
    if (progressData?.taskId && expectedTaskId && progressData.taskId !== expectedTaskId) {
      throw new Error('This assignment belongs to a different task.')
    }
    setProgress(progressData)
    setOutcome('')
    setNotes('')
    setRequeueAt('')
    setSubmitted(false)
    setCall(INITIAL_CALL)
  }, [])

  const fetchProgress = useCallback(async () => {
    stopListening()
    stopTimer()
    callEndedRef.current = false
    // claimLead reserves the next lead for this employee.
    const response = await callExistingFunction('getTaskAssignmentProgress', { assignmentId, claimLead: true })
    applyProgress(response.data, assignment?.taskId)
  }, [applyProgress, assignment?.taskId, assignmentId, stopListening, stopTimer])

  useEffect(() => {
    if (prevAssignmentIdRef.current === assignmentId) return
    prevAssignmentIdRef.current = assignmentId
    stopListening()
    stopTimer()
    callEndedRef.current = false
    setError('')

    if (preloadedState?.task && preloadedState?.progress) {
      initializedKeyRef.current = `${assignmentId}:${preloadedState.assignment.taskId}`
      setTask(preloadedState.task)
      setProgress(preloadedState.progress)
      setGuidance(buildGuidance(preloadedState.task, preloadedState.assignment))
      setOutcome('')
      setNotes('')
      setRequeueAt('')
      setSubmitted(false)
      setCall(INITIAL_CALL)
      setLoading(false)
      setSubscribeLiveAssignment(false)
    } else {
      initializedKeyRef.current = ''
      setTask(null)
      setProgress(null)
      setGuidance([])
      setLoading(true)
      setSubscribeLiveAssignment(true)
    }
  }, [assignmentId, preloadedState, stopListening, stopTimer])

  // Defer live assignment listener until after initial render when opened with preloaded data.
  useEffect(() => {
    if (subscribeLiveAssignment) return undefined
    const timer = window.setTimeout(() => setSubscribeLiveAssignment(true), 0)
    return () => window.clearTimeout(timer)
  }, [subscribeLiveAssignment])

  // Refresh guidance locally if the live assignment script updates after opening.
  useEffect(() => {
    if (task && assignment) {
      setGuidance(buildGuidance(task, assignment))
    }
  }, [task, assignment])

  useEffect(() => {
    if (!assignment?.taskId) return undefined
    const initKey = `${assignmentId}:${assignment.taskId}`
    if (initializedKeyRef.current === initKey) return undefined

    let active = true
    async function initialize() {
      setLoading(true)
      setError('')
      stopListening()
      stopTimer()
      callEndedRef.current = false
      try {
        const [taskSnapshot, progressResponse] = await Promise.all([
          getDoc(doc(db, 'tasks', assignment.taskId)),
          callExistingFunction('getTaskAssignmentProgress', { assignmentId, claimLead: true }),
        ])
        if (!taskSnapshot.exists()) throw new Error('This task is no longer available.')
        const taskData = { id: taskSnapshot.id, ...taskSnapshot.data() }
        if (!active) return
        applyProgress(progressResponse.data, assignment.taskId)
        initializedKeyRef.current = initKey
        setTask(taskData)
        setGuidance(buildGuidance(taskData, assignment))
      } catch (initError) {
        if (active) setError(errorMessage(initError, 'Unable to open this assignment.'))
      } finally {
        if (active) setLoading(false)
      }
    }
    initialize()
    return () => { active = false }
  }, [applyProgress, assignment, assignmentId, stopListening, stopTimer])

  useEffect(() => () => {
    stopTimer()
    stopListening()
  }, [stopTimer, stopListening])

  const nextLead = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true
    try {
      await fetchProgress()
    } catch (nextError) {
      setError(errorMessage(nextError, 'Unable to load the next lead.'))
    } finally {
      fetchingRef.current = false
    }
  }, [fetchProgress])

  const applyCallUpdate = useCallback((data = {}) => {
    const accepted = Boolean(String(data.exotelCallSid || '').trim())
    const terminal = TERMINAL_CALL_STATUSES.includes(String(data.status || '').toLowerCase())
    callEndedRef.current = terminal
    setCall((current) => ({
      ...current,
      sid: data.exotelCallSid || current.sid,
      seconds: Math.max(current.seconds, Number(data.duration || 0)),
      connecting: !accepted && !terminal,
      active: accepted && !terminal,
      ended: terminal,
    }))
    if (terminal) stopTimer()
    else if (accepted) startTimer()
  }, [startTimer, stopTimer])

  const startCall = async () => {
    const user = auth.currentUser
    if (!lead?.phone || !user) return

    callEndedRef.current = false
    setCall((current) => ({ ...current, connecting: true, ended: false }))
    try {
      const reference = doc(collection(db, 'calls'))
      const callData = { taskId: assignment.taskId, assignmentId, userId: user.uid, leadId: lead.id, customerPhone: lead.phone }
      await setDoc(reference, {
        callId: reference.id,
        ...callData,
        status: 'initiated',
        recordingUrl: null,
        exotelCallSid: null,
        duration: 0,
        startedAt: serverTimestamp(),
        endedAt: null,
      })
      setCall((current) => ({ ...current, id: reference.id }))
      stopListening()
      unsubscribeRef.current = onSnapshot(reference, (snapshot) => applyCallUpdate(snapshot.data()))

      const result = await callEmployeeApi('start-call', { callId: reference.id, ...callData })
      setCall((current) => ({ ...current, sid: result.callSid || current.sid, connecting: false, active: !current.ended }))
      if (!callEndedRef.current) startTimer()
    } catch (callError) {
      setError(errorMessage(callError, 'Failed to connect the call.'))
      setCall((current) => ({ ...current, connecting: false }))
      stopListening()
    }
  }

  const endCall = () => {
    stopTimer()
    setCall((current) => ({ ...current, active: false }))
    if (call.id && auth.currentUser) callEmployeeApi('end-call', { callId: call.id, userId: auth.currentUser.uid }).catch(() => {})
  }

  const selectOutcome = useCallback((value) => {
    setOutcome(value)
    if (!REQUEUE_OUTCOMES.includes(value)) setRequeueAt('')
  }, [])

  const submit = async () => {
    if (submitting) return
    setError('')
    if (!outcome) return setError('Select a call outcome.')

    const requeueDate = requeueAt ? new Date(requeueAt) : null
    if (REQUEUE_OUTCOMES.includes(outcome) && (!requeueDate || requeueDate < new Date(Date.now() + MIN_RETRY_DELAY_MS))) {
      return setError('Set a retry time at least one minute from now.')
    }
    if (call.seconds < MIN_CALL_SECONDS && !SHORT_CALL_OUTCOMES.includes(outcome)) {
      return setError('A minimum five-second call duration is required.')
    }

    setSubmitting(true)
    try {
      const response = await callExistingFunction('submitTaskWork', {
        taskId: assignment.taskId,
        assignmentId,
        leadId: lead.id,
        outcome,
        ...(requeueDate ? { requeueAt: requeueDate.getTime() } : {}),
        notes: notes.trim(),
        callDuration: call.seconds,
        callSid: call.sid || null,
        callId: call.id || null,
        workerName: auth.currentUser?.displayName || auth.currentUser?.email || 'Unknown Employee',
      })
      setProgress((current) => ({ ...current, leadsProcessed: Number(response.data?.leadsProcessed || current.leadsProcessed) }))
      setSubmitted(true)
    } catch (submitError) {
      setError(errorMessage(submitError, 'Failed to submit this lead.'))
    } finally {
      setSubmitting(false)
    }
  }

  if ((!assignment && assignmentLoading) || loading) {
    return <div className="grid min-h-96 place-items-center"><LoaderCircle className="animate-spin text-indigo-600" size={30} aria-label="Loading" /></div>
  }
  if (assignmentError || !assignment) return <Alert>{errorMessage(assignmentError, 'Assignment not found.')}</Alert>

  const processed = Number(progress?.leadsProcessed || 0)
  const total = Number(progress?.totalLeads || assignment.totalLeads || 0)

  return (
    <>
      <PageHeader
        eyebrow={task?.taskCode || 'Active assignment'}
        title={task?.title || assignment.title || 'Task execution'}
        description={`${task?.clientName || assignment.clientName || 'Sherize campaign'} · ${processed}/${total} leads processed`}
        actions={
          <>
            <StatusPill status={progress?.status || assignment.status} />
            <button className={secondaryButton} onClick={() => navigate('/tasks')}>Back to tasks</button>
          </>
        }
      />

      {error && <div className="mb-5"><Alert onClose={() => setError('')}>{error}</Alert></div>}
      {overdue && <div className="mb-5"><Alert>This assignment has exceeded its TAT and can no longer accept work.</Alert></div>}

      {!lead ? (
        <CenteredCard iconSize={42} title="All available leads processed" text="There are no more leads available for this assignment." />
      ) : submitted ? (
        <CenteredCard iconSize={46} title="Lead submitted" text="The outcome was saved securely for review.">
          <button type="button" onClick={nextLead} className={`${primaryButton} mt-6`}><RefreshCw size={18} aria-hidden="true" />Next lead</button>
        </CenteredCard>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[.9fr_1.1fr]">
          <div className="space-y-5">
            <LeadCard lead={lead} deadline={deadline} />
            {guidance.map(([title, text]) => <GuidanceCard key={title} title={title} text={text} />)}
          </div>
          <div className="space-y-5">
            <CallPanel call={call} overdue={overdue} onStart={startCall} onEnd={endCall} />
            <OutcomeForm
              outcome={outcome}
              requeueAt={requeueAt}
              notes={notes}
              submitting={submitting}
              overdue={overdue}
              onSelect={selectOutcome}
              onRequeueChange={setRequeueAt}
              onNotesChange={setNotes}
              onSubmit={submit}
            />
          </div>
        </div>
      )}
    </>
  )
}
