import { memo, useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { collection, doc, limit, orderBy, query, where } from 'firebase/firestore'
import { ArrowDownLeft, ArrowUpRight, Banknote, Clock3, IndianRupee, LoaderCircle, WalletCards, X } from 'lucide-react'
import { db } from '../services/firebase'
import { useAuth } from '../context/AuthContext'
import { usePlatform } from '../context/PlatformContext'
import { useCollection, useDocument } from '../hooks/useFirestore'
import { callExistingFunction } from '../services/employee'
import { Alert, cardClass, EmptyState, inputClass, PageHeader, PopupSelect, primaryButton, secondaryButton, StatusPill } from '../components/ui'
import { dateValue, errorMessage, formatDateTime, isKycApproved, money, profileMissing } from '../shared/utils/format'

const DEFAULT_MIN_WITHDRAWAL = 100
const PENDING_STATUSES = ['pending_admin_review', 'pending_payment']

const FILTERS = [
  ['all', 'All'],
  ['credit', 'Credits'],
  ['debit', 'Debits'],
]

const STAT_CARDS = [
  ['balance', 'Available balance', WalletCards, 'bg-indigo-50 text-indigo-700'],
  ['totalEarned', 'Lifetime earned', IndianRupee, 'bg-emerald-50 text-emerald-700'],
  ['today', 'Earned today', ArrowDownLeft, 'bg-sky-50 text-sky-700'],
  ['pending', 'Pending review', Clock3, 'bg-amber-50 text-amber-700'],
]

const PAYMENT_OPTIONS = [
  { value: 'upi', label: 'UPI' },
  { value: 'bank_account', label: 'Bank account' },
]

const labelClass = 'mb-2 block text-sm font-bold text-slate-700'

const sumBy = (items, pick) => items.reduce((sum, item) => sum + Number(pick(item) || 0), 0)

const StatCard = memo(function StatCard({ label, value, Icon, color }) {
  return (
    <article className={`${cardClass} p-5`}>
      <span className={`grid size-11 place-items-center rounded-xl ${color}`}><Icon size={20} aria-hidden="true" /></span>
      <p className="mt-4 text-sm font-semibold text-slate-500">{label}</p>
      <strong className="mt-1 block break-words text-xl font-black text-slate-950 min-[380px]:text-2xl">{money(value)}</strong>
    </article>
  )
})

const TransactionRow = memo(function TransactionRow({ item }) {
  const credit = item.type === 'credit'
  return (
    <article className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 border-b border-slate-100 p-4 last:border-0 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:px-6">
      <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${credit ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
        {credit ? <ArrowDownLeft size={20} aria-hidden="true" /> : <ArrowUpRight size={20} aria-hidden="true" />}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-sm font-bold text-slate-900">{item.title || item.description || (credit ? 'Task payout' : 'Withdrawal')}</h3>
        <p className="mt-1 text-xs text-slate-500">{formatDateTime(item.createdAt)}</p>
      </div>
      <div className="col-start-2 text-left sm:col-start-auto sm:text-right">
        <strong className={`block text-sm ${credit ? 'text-emerald-700' : 'text-slate-900'}`}>
          {credit ? '+' : '-'}{money(Math.abs(Number(item.amount || 0)))}
        </strong>
        <span className="mt-1 inline-block"><StatusPill status={item.status || 'success'} /></span>
      </div>
    </article>
  )
})

function WithdrawalModal({ balance, minAmount, values, busy, onField, onClose, onSubmit }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/60 p-3 backdrop-blur-sm sm:p-4">
      <form
        onSubmit={onSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="withdrawal-title"
        className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:p-8"
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Secure payout</p>
            <h2 id="withdrawal-title" className="mt-1 text-xl font-black text-slate-950">Request withdrawal</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X size={20} aria-hidden="true" /></button>
        </div>
        <p className="mt-3 text-sm leading-6 text-slate-500">Available {money(balance)} · Minimum {money(minAmount)}</p>

        <div className="mt-6 space-y-4">
          <label className="block">
            <span className={labelClass}>Amount</span>
            <input type="number" min={minAmount} max={balance} step="1" value={values.amount} onChange={(event) => onField('amount', event.target.value)} className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Payment method</span>
            <PopupSelect value={values.paymentMethod} onChange={(method) => onField('paymentMethod', method)} options={PAYMENT_OPTIONS} />
          </label>
          <label className="block">
            <span className={labelClass}>Payment details</span>
            <textarea
              rows={3}
              value={values.paymentDetails}
              onChange={(event) => onField('paymentDetails', event.target.value)}
              className={`${inputClass} py-3`}
              placeholder={values.paymentMethod === 'upi' ? 'name@upi' : 'Account number and IFSC code'}
            />
          </label>
        </div>

        <button type="submit" disabled={busy} className={`${primaryButton} mt-6 w-full`}>
          {busy ? <LoaderCircle className="animate-spin" size={18} aria-hidden="true" /> : <Banknote size={18} aria-hidden="true" />}
          Submit request
        </button>
      </form>
    </div>
  )
}

export default function Earnings() {
  const { user, profile } = useAuth()
  const platform = usePlatform()
  const [filter, setFilter] = useState('all')
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [withdrawal, setWithdrawal] = useState({ amount: '', paymentMethod: 'upi', paymentDetails: '' })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  const uid = user.uid
  const minAmount = Number(platform.minWithdrawalAmount || DEFAULT_MIN_WITHDRAWAL)

  const walletRef = useMemo(() => doc(db, 'worker_wallets', uid), [uid])
  const transactionQuery = useMemo(() => {
    const constraints = [where('userId', '==', uid)]
    if (filter === 'credit' || filter === 'debit') constraints.push(where('type', '==', filter))
    constraints.push(orderBy('createdAt', 'desc'), limit(50))
    return query(collection(db, 'transactions'), ...constraints)
  }, [uid, filter])
  const pendingQuery = useMemo(
    () => query(collection(db, 'task_submissions'), where('userId', '==', uid), where('status', 'in', PENDING_STATUSES), limit(100)),
    [uid],
  )

  const { data: wallet } = useDocument(walletRef)
  const { data: transactions, loading, error: transactionError } = useCollection(transactionQuery)
  const { data: pending } = useCollection(pendingQuery)

  const balance = Number(wallet?.balance || 0)
  const kycApproved = isKycApproved(profile)
  const missing = profileMissing(profile)
  const canWithdraw = kycApproved && missing.length === 0 && balance >= minAmount

  const pendingAmount = useMemo(() => sumBy(pending, (item) => item.payout), [pending])
  const today = useMemo(() => {
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    const startTime = start.getTime()
    return sumBy(
      transactions.filter((item) => item.type === 'credit' && item.status !== 'failed' && (dateValue(item.createdAt)?.getTime() || 0) >= startTime),
      (item) => item.amount,
    )
  }, [transactions])

  const statValues = { balance: wallet?.balance, totalEarned: wallet?.totalEarned, today, pending: pendingAmount }

  const updateWithdrawal = useCallback((name, value) => setWithdrawal((current) => ({ ...current, [name]: value })), [])
  const closeWithdrawal = useCallback(() => setWithdrawOpen(false), [])

  const openWithdrawal = () => {
    if (!kycApproved) return setError('Complete KYC approval before requesting a withdrawal.')
    if (missing.length) return setError(`Complete your profile before withdrawing: ${missing.join(', ')}.`)
    updateWithdrawal('amount', String(Math.floor(balance)))
    setWithdrawOpen(true)
  }

  const requestWithdrawal = async (event) => {
    event.preventDefault()
    if (busy) return

    const amount = Number(withdrawal.amount)
    const paymentDetails = withdrawal.paymentDetails.trim()
    if (!Number.isFinite(amount) || amount < minAmount) return setError(`Minimum withdrawal is ${money(minAmount)}.`)
    if (amount > balance) return setError('Amount exceeds your withdrawable balance.')
    if (!paymentDetails) return setError('Enter the payment details for this withdrawal.')

    setBusy(true)
    setError('')
    try {
      const response = await callExistingFunction('requestWithdrawal', { amount, paymentMethod: withdrawal.paymentMethod, paymentDetails })
      setNotice(response.data?.message || 'Withdrawal requested successfully.')
      setWithdrawOpen(false)
    } catch (requestError) {
      setError(errorMessage(requestError, 'Withdrawal request failed.'))
    } finally {
      setBusy(false)
    }
  }

  if (!platform.earningsSystemEnabled) {
    return <EmptyState icon={WalletCards} title="Earnings are not available right now" description="Your earnings history remains safe and will return when the system is enabled." />
  }

  return (
    <>
      <PageHeader
        eyebrow="Employee finance"
        title="Earnings"
        description="Track approved payouts, pending work and withdrawal activity."
        actions={<button type="button" onClick={openWithdrawal} disabled={!canWithdraw} className={primaryButton}><Banknote size={18} aria-hidden="true" />Withdraw funds</button>}
      />

      {notice && <div className="mb-5"><Alert type="success" onClose={() => setNotice('')}>{notice}</Alert></div>}
      {error && <div className="mb-5"><Alert onClose={() => setError('')}>{error}</Alert></div>}
      {transactionError && <div className="mb-5"><Alert>{errorMessage(transactionError, 'Unable to load transactions.')}</Alert></div>}

      {!kycApproved && (
        <div className="mb-6 flex flex-col gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:flex-row sm:items-center">
          <div className="flex-1">
            <h2 className="font-black text-amber-900">KYC approval required</h2>
            <p className="mt-1 text-sm leading-6 text-amber-800">You can track earnings now, but withdrawals unlock after identity verification.</p>
          </div>
          <Link to="/profile/kyc" className={`${secondaryButton} w-full sm:w-auto`}>Complete KYC</Link>
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {STAT_CARDS.map(([key, label, Icon, color]) => <StatCard key={key} label={label} value={statValues[key]} Icon={Icon} color={color} />)}
      </section>

      <section className={`${cardClass} mt-6 overflow-hidden`}>
        <header className="flex flex-col gap-4 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <h2 className="text-lg font-black text-slate-950">Transaction history</h2>
            <p className="mt-1 text-sm text-slate-500">Latest credits and withdrawal debits</p>
          </div>
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {FILTERS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                aria-pressed={filter === value}
                className={`rounded-lg px-3 py-2 text-xs font-bold ${filter === value ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        {loading ? (
          <div className="grid min-h-52 place-items-center"><LoaderCircle className="animate-spin text-indigo-600" aria-label="Loading" /></div>
        ) : transactions.length === 0 ? (
          <div className="p-6"><EmptyState icon={WalletCards} title="No transactions" description="Approved earnings and withdrawals appear here." /></div>
        ) : (
          <div>{transactions.map((item) => <TransactionRow key={item.id} item={item} />)}</div>
        )}
      </section>

      {withdrawOpen && (
        <WithdrawalModal
          balance={wallet?.balance || 0}
          minAmount={minAmount}
          values={withdrawal}
          busy={busy}
          onField={updateWithdrawal}
          onClose={closeWithdrawal}
          onSubmit={requestWithdrawal}
        />
      )}
    </>
  )
}
