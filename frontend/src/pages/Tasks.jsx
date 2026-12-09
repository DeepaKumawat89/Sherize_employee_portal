import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { collection, doc, getDoc, limit, query, where } from 'firebase/firestore'
import { ArrowRight, BriefcaseBusiness, CheckCircle2, Clock3, IndianRupee, LoaderCircle, ShieldAlert, Target, UsersRound } from 'lucide-react'
import { db } from '../services/firebase'
import { useAuth } from '../context/AuthContext'
import { usePlatform } from '../context/PlatformContext'
import { useCollection } from '../hooks/useFirestore'
import { callExistingFunction } from '../services/employee'
import { Alert, cardClass, EmptyState, primaryButton, secondaryButton, StatusPill } from '../components/ui'
import TasksHeader from '../components/tasks/TasksHeader'
import { dateValue, errorMessage, formatDateTime, isKycApproved, money, normalizeStatus } from '../shared/utils/format'

const ACTIVE_STATUSES = ['active', 'in_progress', 'accepted', 'pending', 'assigned', 'pending_admin_review']
const TERMINAL_STATUSES = new Set(['completed', 'rejected', 'revoked', 'cancelled', 'out_of_tat', 'expired', 'approved', 'out_of_tat_processing'])

const slotLimit = (item) => Number(item.totalSlots || item.maxSlots || 1)

/** An assignment is active unless it is finished or past its TAT deadline. */
function isAssignmentActive(item, now) {
  if (TERMINAL_STATUSES.has(normalizeStatus(item.status, 'active'))) return false
  const deadline = dateValue(item.tatDeadline)
  return !deadline || deadline > now
}

const isMarketplaceOpen = (item) => item.distributionMode !== 'individual' && Number(item.acceptedCount || 0) < slotLimit(item)

const matchesSearch = (item, term) => [item.taskCode, item.title, item.clientName].join(' ').toLowerCase().includes(term)

let taskExecutionModulePromise = null
function preloadTaskExecution() {
  if (!taskExecutionModulePromise) {
    taskExecutionModulePromise = import('./TaskExecution').catch((error) => {
      taskExecutionModulePromise = null
      throw error
    })
  }
  return taskExecutionModulePromise
}

const TaskCard = memo(function TaskCard({ item, assigned = false, onAction, busy, earningsEnabled }) {
  const total = Number(item.totalLeads || item.totalVolume || 0)
  const completed = Number(item.leadsProcessed || item.completedLeads || 0)
  const payout = Number(item.payout || item.payoutPerUnit || 0)
  const slots = Math.max(0, slotLimit(item) - Number(item.acceptedCount || 0))
  const percent = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0

  return (
    <article className={`${cardClass} group relative flex flex-col overflow-hidden transition duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-indigo-100/60`}>
      <div className="h-1 w-full bg-gradient-to-r from-indigo-500 to-indigo-300" />

      <div className="flex min-w-0 flex-1 flex-col p-4 min-[380px]:p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <span className="grid size-12 place-items-center rounded-2xl bg-indigo-50 text-indigo-600 transition group-hover:bg-indigo-600 group-hover:text-white">
            <BriefcaseBusiness size={22} aria-hidden="true" />
          </span>
          <StatusPill status={assigned ? item.status : 'available'} />
        </div>

        <p className="mt-5 text-xs font-black uppercase tracking-wider text-indigo-600">{item.taskCode || item.clientName || 'Sherize campaign'}</p>
        <h3 className="mt-1 text-lg font-black leading-snug text-slate-950">{item.title || 'Employee task'}</h3>
        {item.description && <p className="mt-2.5 line-clamp-3 text-sm leading-6 text-slate-500">{item.description}</p>}

        <dl className={`mt-5 grid gap-3 text-sm ${earningsEnabled ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {earningsEnabled && (
            <div className="rounded-2xl bg-emerald-50 p-3.5 ring-1 ring-inset ring-emerald-100">
              <dt className="text-xs font-semibold text-emerald-700/70">Payout</dt>
              <dd className="mt-1 flex items-center gap-0.5 text-base font-black text-emerald-700"><IndianRupee size={15} aria-hidden="true" />{money(payout).replace('₹', '')}</dd>
            </div>
          )}
          <div className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-inset ring-slate-100">
            <dt className="flex items-center gap-1.5 text-xs font-semibold text-slate-400"><Target size={12} aria-hidden="true" />{assigned ? 'Progress' : 'Open slots'}</dt>
            <dd className="mt-1 text-base font-black text-slate-900">
              {assigned ? `${completed}/${total || '—'}` : slots}
              <span className="ml-1 text-xs font-semibold text-slate-400">{assigned ? 'leads' : 'available'}</span>
            </dd>
          </div>
        </dl>

        {assigned && total > 0 && (
          <div className="mt-4">
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div className={`h-full rounded-full transition-all duration-500 ${percent >= 100 ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${percent}%` }} />
            </div>
            <p className="mt-1.5 text-right text-xs font-bold text-slate-500">{percent}% complete</p>
          </div>
        )}

        <div className="mt-auto pt-5">
          {item.tatDeadline && (
            <p className="mb-4 flex min-w-0 items-start gap-2 break-words rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold leading-5 text-amber-800 ring-1 ring-inset ring-amber-100">
              <Clock3 size={15} className="shrink-0" aria-hidden="true" />TAT {formatDateTime(item.tatDeadline)}
            </p>
          )}
          <button type="button" onClick={() => onAction(item)} disabled={busy} className={`${assigned ? primaryButton : secondaryButton} w-full`}>
            {busy ? (
              assigned ? (
                <><LoaderCircle className="animate-spin" size={18} aria-hidden="true" />Opening…</>
              ) : (
                <LoaderCircle className="animate-spin" size={18} aria-hidden="true" />
              )
            ) : assigned ? (
              <><CheckCircle2 size={18} aria-hidden="true" />Open assignment<ArrowRight size={16} aria-hidden="true" /></>
            ) : (
              <><UsersRound size={18} aria-hidden="true" />Accept task</>
            )}
          </button>
        </div>
      </div>
    </article>
  )
})

export default function Tasks() {
  const { user, profile } = useAuth()
  const platform = usePlatform()
  const navigate = useNavigate()
  const [tab, setTab] = useState('assigned')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const acceptingRef = useRef(new Set())
  const openingRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    mountedRef.current = true
    preloadTaskExecution().catch(() => {})
    return () => {
      mountedRef.current = false
    }
  }, [])

  const uid = user.uid
  const assignedQuery = useMemo(
    () => query(collection(db, 'task_assignments'), where('userId', '==', uid), where('status', 'in', ACTIVE_STATUSES), limit(100)),
    [uid],
  )
  const marketplaceQuery = useMemo(
    () => query(collection(db, 'tasks'), where('status', '==', 'active'), where('remainingSlots', '>', 0), where('totalLeads', '>', 0), limit(50)),
    [],
  )
  const { data: assignments, loading: assignmentsLoading, error: assignmentsError } = useCollection(assignedQuery)
  const { data: marketplace, loading: marketplaceLoading, error: marketplaceError } = useCollection(marketplaceQuery)

  const isAssignedTab = tab === 'assigned'
  const assignedSource = useMemo(() => {
    const now = new Date()
    return assignments.filter((item) => isAssignmentActive(item, now))
  }, [assignments])
  const marketplaceSource = useMemo(() => marketplace.filter(isMarketplaceOpen), [marketplace])
  const items = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase()
    const source = isAssignedTab ? assignedSource : marketplaceSource
    if (!term) return source
    return source.filter((item) => matchesSearch(item, term))
  }, [isAssignedTab, assignedSource, marketplaceSource, debouncedSearch])

  const loading = isAssignedTab ? assignmentsLoading : marketplaceLoading
  const queryError = isAssignedTab ? assignmentsError : marketplaceError
  const openHistory = useCallback(() => navigate('/task-history'), [navigate])

  const openAssignment = useCallback(async (assignment) => {
    if (openingRef.current) return
    setError('')
    setNotice('')

    if (!assignment?.id || !assignment?.taskId) {
      setError('This assignment cannot be opened.')
      return
    }
    if (!isAssignmentActive(assignment, new Date())) {
      setError('This assignment is no longer active.')
      return
    }

    openingRef.current = true
    setBusy(assignment.id)
    try {
      const [, taskSnapshot, progressResponse] = await Promise.all([
        preloadTaskExecution(),
        getDoc(doc(db, 'tasks', assignment.taskId)),
        callExistingFunction('getTaskAssignmentProgress', { assignmentId: assignment.id, claimLead: true }),
      ])

      if (!taskSnapshot.exists()) throw new Error('This task is no longer available.')
      const progressData = progressResponse.data
      if (progressData?.taskId && assignment.taskId && progressData.taskId !== assignment.taskId) {
        throw new Error('This assignment belongs to a different task.')
      }

      if (!mountedRef.current) return
      const taskData = { id: taskSnapshot.id, ...taskSnapshot.data() }
      navigate(`/tasks/${assignment.id}`, {
        state: { assignment, task: taskData, progress: progressData },
      })
    } catch (openError) {
      if (mountedRef.current) {
        setError(errorMessage(openError, 'Unable to open this assignment.'))
      }
    } finally {
      openingRef.current = false
      if (mountedRef.current) setBusy('')
    }
  }, [navigate])
  const browseMarketplace = useCallback(() => setTab('marketplace'), [])

  const acceptTask = useCallback(async (task) => {
    setError('')
    setNotice('')
    if (!isKycApproved(profile)) {
      return setError('You need approved KYC before accepting tasks. Complete verification to unlock work.')
    }
    if (acceptingRef.current.has(task.id)) return

    acceptingRef.current.add(task.id)
    setBusy(task.id)
    try {
      // Re-check KYC on the server copy of the profile before accepting.
      const latestProfile = await getDoc(doc(db, 'users', uid))
      if (!isKycApproved(latestProfile.data() || {})) throw new Error('Your KYC must be approved before you can accept tasks.')
      const result = await callExistingFunction('acceptMarketplaceTask', { taskId: task.id })
      setNotice(`Task accepted successfully. ${Number(result.data?.acceptedCount || 0)} slot(s) accepted.`)
      setTab('assigned')
    } catch (acceptError) {
      setError(errorMessage(acceptError, 'This task could not be accepted.'))
    } finally {
      acceptingRef.current.delete(task.id)
      setBusy('')
    }
  }, [profile, uid])

  return (
    <>
      <TasksHeader
        activeTab={tab}
        onTabChange={setTab}
        assignedCount={assignedSource.length}
        marketplaceCount={marketplaceSource.length}
        search={search}
        onSearchChange={setSearch}
        onHistoryClick={openHistory}
      />

      {notice && <div className="mb-5"><Alert type="success" onClose={() => setNotice('')}>{notice}</Alert></div>}
      {error && <div className="mb-5"><Alert onClose={() => setError('')}>{error}</Alert></div>}
      {queryError && <div className="mb-5"><Alert>{errorMessage(queryError, 'Unable to load tasks.')}</Alert></div>}

      <div id="tasks-tabpanel" role="tabpanel" aria-labelledby={`tasks-tab-${tab}`}>
        {loading ? (
          <div className="grid min-h-64 place-items-center"><LoaderCircle className="animate-spin text-indigo-600" size={28} aria-label="Loading" /></div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={isAssignedTab ? BriefcaseBusiness : ShieldAlert}
            title={isAssignedTab ? 'No active assignments' : 'No marketplace tasks'}
            description={isAssignedTab ? 'Accept a marketplace task or wait for an assignment from your team leader.' : 'New opportunities will appear here when they are published.'}
            action={isAssignedTab && <button className={primaryButton} onClick={browseMarketplace}>Browse marketplace</button>}
          />
        ) : (
          <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
            {items.map((item) => (
              <TaskCard
                key={item.id}
                item={item}
                assigned={isAssignedTab}
                busy={busy === item.id}
                onAction={isAssignedTab ? openAssignment : acceptTask}
                earningsEnabled={platform.earningsSystemEnabled}
              />
            ))}
          </div>
        )}
      </div>
    </>
  )
}