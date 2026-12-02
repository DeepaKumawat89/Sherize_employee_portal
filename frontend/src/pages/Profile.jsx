import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronRight, Copy, CreditCard, Edit3, FileText, MapPin, ShieldCheck, Trash2, TriangleAlert } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { usePlatform } from '../context/PlatformContext'
import { cardClass, PageHeader, primaryButton, StatusPill } from '../components/ui'
import { isKycApproved, money, normalizeStatus, profileMissing } from '../shared/utils/format'

const EMPTY_PROFILE = {}
const NOT_ADDED = 'Not added'
const NOT_ASSIGNED = 'Not assigned'
const COPIED_RESET_MS = 1800
const LINK_STATE = { parent: { label: 'Profile', to: '/profile' } }

const ACTIONS = [
  ['/profile/bank', 'Bank / UPI details', CreditCard],
  ['/profile/kyc', 'KYC verification', ShieldCheck],
  ['/privacy', 'Privacy policy', FileText],
  ['/terms', 'Terms of service', FileText],
]

const DELETE_ACCOUNT_MAILTO = `mailto:info@sherize.in?subject=${encodeURIComponent('Sherize Account Deletion Request')}&body=${encodeURIComponent(
  'Please delete my Sherize account and associated personal data.\n\nRegistered email or Employee ID: ',
)}`

function buildStats(profile, earningsEnabled) {
  return [
    ['Completed tasks', Number(profile.totalTasksCompleted || profile.completedTasks || 0)],
    ['Rating', Number(profile.rating || 0).toFixed(1)],
    ...(earningsEnabled ? [['Wallet balance', money(profile.walletBalance || profile.earnings)]] : []),
  ]
}

function buildDetails(profile, location) {
  const equipment = [profile.deviceType, profile.internetType, profile.headsetAvailable === 'Yes' ? 'Headset' : ''].filter(Boolean).join(' · ')
  return [
    ['Employee ID', profile.workerId || NOT_ASSIGNED],
    ['Email', profile.email || NOT_ADDED],
    ['Phone', profile.phone || profile.phoneNumber || NOT_ADDED],
    ['Gender', profile.gender || NOT_ADDED],
    ['Date of birth', profile.dateOfBirth || NOT_ADDED],
    ['Location', location || NOT_ADDED],
    ['Language', profile.language || NOT_ADDED],
    ['Education', profile.education || NOT_ADDED],
    ['Experience', profile.experience || NOT_ADDED],
    ['Equipment', equipment || NOT_ADDED],
  ]
}

function CopyIdButton({ workerId }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef(null)

  useEffect(() => () => window.clearTimeout(timerRef.current), [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(workerId)
      setCopied(true)
      window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), COPIED_RESET_MS)
    } catch {
      // Clipboard unavailable (insecure context or denied permission).
    }
  }

  return (
    <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded-lg border border-indigo-100 bg-white/80 px-2 py-1 text-xs font-bold text-slate-700 transition hover:bg-white">
      {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      {copied ? 'Copied' : 'Copy ID'}
    </button>
  )
}

const DetailItem = memo(function DetailItem({ label, value }) {
  const empty = value === NOT_ADDED || value === NOT_ASSIGNED
  return (
    <div className="min-w-0 border-l-2 border-slate-100 pl-4">
      <dt className="text-xs font-bold uppercase tracking-wider text-slate-400">{label}</dt>
      <dd className={`mt-1.5 break-words text-sm font-bold ${empty ? 'text-slate-400' : 'text-slate-900'}`}>{value}</dd>
    </div>
  )
})

const AccountLink = memo(function AccountLink({ to, label, Icon }) {
  return (
    <Link to={to} state={LINK_STATE} className="group flex items-center gap-3 rounded-xl p-3 transition hover:bg-white hover:shadow-sm">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-600 transition group-hover:bg-indigo-600 group-hover:text-white"><Icon size={19} aria-hidden="true" /></span>
      <span className="flex-1 text-sm font-bold text-slate-900">{label}</span>
      <ChevronRight size={16} className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-500" aria-hidden="true" />
    </Link>
  )
})

export default function Profile() {
  const { profile } = useAuth()
  const platform = usePlatform()
  const data = profile || EMPTY_PROFILE

  const kyc = normalizeStatus(data.kycStatus || data.kyc_status, 'unverified')
  const missing = profileMissing(data)
  const name = data.fullName || data.name || 'Employee'
  const avatar = data.profileImage || data.profileImageUrl
  const location = [data.city, data.state].filter(Boolean).join(', ')

  const stats = useMemo(() => buildStats(data, platform.earningsSystemEnabled), [data, platform.earningsSystemEnabled])
  const details = useMemo(() => buildDetails(data, location), [data, location])

  return (
    <>
      <PageHeader
        title="Profile"
        description="Review your employee information, verification and account preferences."
        actions={<Link to="/profile/edit" state={LINK_STATE} className={primaryButton}><Edit3 size={18} aria-hidden="true" />Edit profile</Link>}
      />

      <section className={`${cardClass} overflow-hidden`}>
        <div className="relative overflow-hidden bg-primary-soft p-5 text-slate-950 sm:p-8">
          <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-indigo-300/30 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 left-1/3 size-56 rounded-full bg-white/70 blur-3xl" />

          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
            <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-3xl bg-indigo-500 text-3xl font-black uppercase text-white ring-4 ring-white/80 sm:size-24 sm:text-4xl">
              {avatar ? <img src={avatar} alt="" className="size-full object-cover" /> : name[0]}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="break-words text-2xl font-black tracking-tight sm:text-3xl">{name}</h2>
                <StatusPill status={isKycApproved(data) ? 'verified' : kyc} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-indigo-700">{data.workerId || 'Employee ID pending'}</p>
                {data.workerId && <CopyIdButton workerId={data.workerId} />}
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600"><MapPin size={15} aria-hidden="true" />{location || 'Location not added'}</p>
            </div>
          </div>

          <dl className="relative mt-7 grid grid-cols-1 divide-y divide-indigo-100 rounded-2xl bg-white/70 ring-1 ring-indigo-100 min-[380px]:grid-cols-3 min-[380px]:divide-x min-[380px]:divide-y-0">
            {stats.map(([label, value]) => (
              <div key={label} className="px-4 py-4 text-center sm:px-6">
                <dt className="text-xs font-semibold text-slate-500">{label}</dt>
                <dd className="mt-1 break-words text-xl font-black sm:text-2xl">{value}</dd>
              </div>
            ))}
          </dl>
        </div>

        {missing.length > 0 && (
          <div className="flex items-start gap-3 border-b border-amber-200 bg-amber-50 px-6 py-4 text-sm text-amber-900">
            <TriangleAlert size={18} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
            <p className="leading-6"><strong>Profile incomplete:</strong> {missing.join(', ')}</p>
          </div>
        )}

        <div className="p-5 sm:p-8">
          <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-600">Personal details</h3>
          <dl className="mt-5 grid gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-3">
            {details.map(([label, value]) => <DetailItem key={label} label={label} value={value} />)}
          </dl>
        </div>

        <div className="border-t border-slate-200 bg-slate-50/60 p-3 sm:p-4">
          <h3 className="px-3 pb-2 pt-2 text-xs font-bold uppercase tracking-wider text-indigo-600">Account</h3>
          <nav className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">
            {ACTIONS.map(([path, label, Icon]) => <AccountLink key={path} to={path} label={label} Icon={Icon} />)}
            <a href={DELETE_ACCOUNT_MAILTO} className="group flex items-center gap-3 rounded-xl p-3 transition hover:bg-rose-50 hover:shadow-sm">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-600 transition group-hover:bg-rose-600 group-hover:text-white"><Trash2 size={19} aria-hidden="true" /></span>
              <span className="flex-1 text-sm font-bold text-rose-700">Request account deletion</span>
              <ChevronRight size={16} className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-rose-500" aria-hidden="true" />
            </a>
          </nav>
        </div>
      </section>
    </>
  )
}