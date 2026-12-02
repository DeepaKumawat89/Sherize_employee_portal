import { memo, useCallback, useMemo, useState } from 'react'
import { collection, limit, query, where } from 'firebase/firestore'
import { ChevronDown, ChevronUp, History } from 'lucide-react'
import { db } from '../services/firebase'
import { useAuth } from '../context/AuthContext'
import { usePlatform } from '../context/PlatformContext'
import { useCollection } from '../hooks/useFirestore'
import { EmptyState, PageHeader, StatusPill, cardClass } from '../components/ui'
import { dateValue, formatDate, money, normalizeStatus } from '../shared/utils/format'

const TERMINAL_STATUSES = new Set(['completed', 'rejected', 'revoked', 'cancelled', 'out_of_tat', 'expired', 'approved'])
const EARNING_STATUSES = new Set(['completed', 'approved'])
const HISTORY_LIMIT = 200

const assignedTime = (item) => dateValue(item.assignedAt || item.acceptedAt)?.getTime() || 0

/** Finished assignments, or ones past their TAT deadline, grouped by assigned date (newest first). */
function groupHistory(assignments) {
  const now = new Date()
  const groups = new Map()

  assignments
    .filter((item) => {
      const deadline = dateValue(item.tatDeadline)
      return TERMINAL_STATUSES.has(normalizeStatus(item.status)) || Boolean(deadline && deadline < now)
    })
    .sort((a, b) => assignedTime(b) - assignedTime(a))
    .forEach((item) => {
      const label = formatDate(item.assignedAt || item.acceptedAt)
      const group = groups.get(label) || { label, items: [], earned: 0 }
      group.items.push(item)
      if (EARNING_STATUSES.has(normalizeStatus(item.status))) group.earned += Number(item.payout || 0)
      groups.set(label, group)
    })

  return [...groups.values()]
}

const HistoryRow = memo(function HistoryRow({ item, earningsEnabled }) {
  return (
    <article className="flex flex-col gap-3 border-b border-slate-100 p-5 last:border-0 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">{item.taskCode || item.clientName || 'Task'}</p>
        <h3 className="mt-1 font-bold text-slate-900">{item.title || item.taskTitle || 'Employee task'}</h3>
        <p className="mt-1 text-xs text-slate-500">{Number(item.leadsProcessed || 0)} leads processed</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end sm:gap-3">
        <StatusPill status={item.status} />
        {earningsEnabled && <strong className="text-sm text-slate-900">{money(item.payout)}</strong>}
      </div>
    </article>
  )
})

const HistoryGroup = memo(function HistoryGroup({ label, items, earned, open, onToggle, earningsEnabled }) {
  const count = `${items.length} task${items.length === 1 ? '' : 's'}`
  return (
    <section className={`${cardClass} overflow-hidden`}>
      <button
        type="button"
        onClick={() => onToggle(label)}
        aria-expanded={open}
        className="flex w-full min-w-0 items-center gap-3 p-4 text-left min-[380px]:gap-4 sm:p-5 hover:bg-slate-50"
      >
        <div className="min-w-0 flex-1">
          <h2 className="font-black text-slate-950">{label}</h2>
          <p className="mt-1 text-xs text-slate-500">{count}{earningsEnabled ? ` · ${money(earned)} earned` : ''}</p>
        </div>
        {open ? <ChevronUp size={20} aria-hidden="true" /> : <ChevronDown size={20} aria-hidden="true" />}
      </button>
      {open && (
        <div className="border-t border-slate-200">
          {items.map((item) => <HistoryRow key={item.id} item={item} earningsEnabled={earningsEnabled} />)}
        </div>
      )}
    </section>
  )
})

export default function TaskHistory() {
  const { user } = useAuth()
  const platform = usePlatform()
  const [expanded, setExpanded] = useState(() => new Set())

  const historyQuery = useMemo(
    () => query(collection(db, 'task_assignments'), where('userId', '==', user.uid), limit(HISTORY_LIMIT)),
    [user.uid],
  )
  const { data, loading } = useCollection(historyQuery)
  const groups = useMemo(() => groupHistory(data), [data])

  const toggle = useCallback((label) => {
    setExpanded((current) => {
      const next = new Set(current)
      if (!next.delete(label)) next.add(label)
      return next
    })
  }, [])

  return (
    <>
      <PageHeader eyebrow="Work record" title="Task history" description="Review completed, expired, revoked and reviewed assignments." />

      {!loading && groups.length === 0 ? (
        <EmptyState icon={History} title="No history yet" description="Completed assignments will appear here." />
      ) : (
        <div className="space-y-4">
          {groups.map(({ label, items, earned }) => (
            <HistoryGroup
              key={label}
              label={label}
              items={items}
              earned={earned}
              open={expanded.has(label)}
              onToggle={toggle}
              earningsEnabled={platform.earningsSystemEnabled}
            />
          ))}
        </div>
      )}
    </>
  )
}