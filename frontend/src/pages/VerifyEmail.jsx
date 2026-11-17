import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { doc, getDoc } from 'firebase/firestore'
import { ArrowRight, Check, LoaderCircle, LockKeyhole, MailCheck, RefreshCw, ShieldCheck, UserRound } from 'lucide-react'
import { auth, db } from '../services/firebase'
import { useAuth } from '../context/AuthContext'
import { callExistingFunction, verifyExistingEmailOtp } from '../services/employee'
import { errorMessage } from '../shared/utils/format'

const inputClass = 'min-h-12 w-full rounded-xl border border-[#E5DED5] bg-[#F1EEEA] px-4 text-sm text-[#242424] outline-none placeholder:text-[#8B8580] focus:border-[#8B8580] disabled:opacity-70'
const primaryButton = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#242424] px-6 text-sm font-semibold text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60'
const secondaryButton = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[#E5DED5] bg-white px-6 text-sm font-semibold text-[#242424] transition hover:bg-[#FAF7F2] disabled:cursor-not-allowed disabled:opacity-50'

export default function VerifyEmail() {
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [resend, setResend] = useState(0)
  const [registration, setRegistration] = useState(Boolean(location.state?.registration))
  const [verified, setVerified] = useState(false)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const { completePasswordRegistration, logout } = useAuth()

  const passwordError = (value) => {
    if (value.length < 8) return 'Password must be at least 8 characters.'
    if (!/[A-Z]/.test(value)) return 'Password must include an uppercase letter.'
    if (!/[a-z]/.test(value)) return 'Password must include a lowercase letter.'
    if (!/\d/.test(value)) return 'Password must include a number.'
    if (!/[^A-Za-z0-9]/.test(value)) return 'Password must include a special character.'
    return ''
  }

  useEffect(() => {
    const user = auth.currentUser
    if (!user) { navigate('/login', { replace: true }); return }
    getDoc(doc(db, 'users', user.uid)).then((snapshot) => {
      const data = snapshot.data() || {}
      const hasPasswordLogin = user.providerData?.some((provider) => provider.providerId === 'password')
      const emailVerified = data.emailVerified === true || user.emailVerified === true
      const registrationComplete = Boolean((data.fullName || data.name) && (data.passwordSetAt || hasPasswordLogin))
      if (emailVerified && !location.state?.changeEmail) {
        if (!registrationComplete) {
          setVerified(true)
          setRegistration(true)
          setName(data.fullName || data.name || '')
        } else navigate('/', { replace: true })
      } else {
        setEmail(location.state?.email || data.email || user.email || '')
        setName(data.fullName || data.name || '')
      }
    }).catch(() => {})
  }, [location.state, navigate])

  useEffect(() => {
    if (!resend) return undefined
    const timer = window.setInterval(() => setResend((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [resend])

  const send = async () => {
    setError('')
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Enter a valid email address.'); return }
    setLoading(true)
    try {
      await callExistingFunction('sendEmailOtp', { email: email.trim() })
      setSent(true)
      setResend(30)
    } catch (nextError) { setError(errorMessage(nextError, 'Could not send verification OTP.')) } finally { setLoading(false) }
  }

  const verify = async (event) => {
    event.preventDefault()
    setError('')
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Enter a valid email address.'); return }
    if (!/^\d{6}$/.test(otp)) { setError('Enter the 6-digit OTP.'); return }
    setLoading(true)
    try {
      await verifyExistingEmailOtp(otp, email.trim())
      if (registration) setVerified(true)
      else navigate(location.state?.returnTo || '/', { replace: true })
    } catch (nextError) { setError(errorMessage(nextError, 'Incorrect or expired OTP.')) } finally { setLoading(false) }
  }

  const setupPassword = async (event) => {
    event.preventDefault()
    setError('')
    if (!name.trim()) { setError('Enter your name.'); return }
    const validation = passwordError(password)
    if (validation) { setError(validation); return }
    if (password !== confirmPassword) { setError('Password and Confirm Password do not match.'); return }
    setLoading(true)
    try {
      await completePasswordRegistration(name, password)
      navigate('/', { replace: true })
    } catch (nextError) { setError(errorMessage(nextError, 'Could not complete registration. Please try again.')) } finally { setLoading(false) }
  }

  const setupStep = verified

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-x-hidden bg-[#FAF7F2] px-4 py-8 sm:px-6">
      <div className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-[#EDE4D8]/70 blur-2xl" />
      <div className="pointer-events-none absolute -bottom-28 -left-24 size-80 rounded-full bg-[#EDE4D8]/70 blur-2xl" />
      <section className="relative w-full max-w-3xl overflow-hidden rounded-[28px] border border-[#E5DED5] bg-white shadow-[0_24px_70px_-28px_rgba(36,36,36,.3)]">
        <header className="border-b border-[#E5DED5] bg-[#EDE4D8]/70 px-6 py-6 sm:px-10 sm:py-8">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-[#242424] text-lg font-black text-white">S</span>
            <div><strong className="block text-[#242424]">Sherize</strong><span className="text-xs text-[#8B8580]">Employee Portal</span></div>
          </div>
          <p className="mt-7 text-xs font-bold uppercase tracking-[.18em] text-[#8B8580]">{registration ? 'Employee registration' : 'Account verification'}</p>
          <h1 className="mt-2 text-2xl font-black tracking-tight text-[#242424] sm:text-3xl">{setupStep ? 'Set up your employee profile' : 'Verify your email address'}</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-[#756F69]">{setupStep ? 'Your email is verified. Add your name and create a password for future sign-ins.' : registration ? 'Verify your email first, then complete your profile and password setup.' : 'Verify your email address to continue.'}</p>
          <div className="mt-6 grid max-w-md grid-cols-2 gap-3" aria-label="Registration steps">
            <div className={`flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold ${!setupStep ? 'bg-[#242424] text-white' : 'bg-white text-[#242424]'}`}><span className="grid size-5 place-items-center rounded-full bg-white/20">{setupStep ? <Check size={13} /> : '1'}</span>Email verification</div>
            <div className={`flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold ${setupStep ? 'bg-[#242424] text-white' : 'bg-white text-[#8B8580]'}`}><span className="grid size-5 place-items-center rounded-full bg-black/5">2</span>Profile & password</div>
          </div>
        </header>

        <form onSubmit={setupStep ? setupPassword : verify} className="px-6 py-6 sm:px-10 sm:py-8">
          {error && <div role="alert" className="mb-5 rounded-xl border border-[#E5C9C2] bg-[#FBF1EE] px-4 py-3 text-sm text-[#8A3B2E]">{error}</div>}
          {setupStep ? (
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="sm:col-span-2"><span className="mb-2 block text-sm font-semibold text-[#242424]">Employee name</span><span className="relative block"><UserRound className="absolute left-4 top-4 text-[#8B8580]" size={18} /><input required autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} className={`${inputClass} pl-11`} placeholder="Your full name" /></span></label>
              <label><span className="mb-2 block text-sm font-semibold text-[#242424]">Password</span><span className="relative block"><LockKeyhole className="absolute left-4 top-4 text-[#8B8580]" size={18} /><input required autoComplete="new-password" type={showPasswords ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} className={`${inputClass} pl-11`} placeholder="Create a password" /></span><span className="mt-2 block text-xs leading-5 text-[#8B8580]">At least 8 characters with uppercase, lowercase, a number, and a special character.</span></label>
              <label><span className="mb-2 block text-sm font-semibold text-[#242424]">Confirm password</span><input required autoComplete="new-password" type={showPasswords ? 'text' : 'password'} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className={inputClass} placeholder="Re-enter your password" />{confirmPassword && <span className={`mt-2 block text-xs ${password === confirmPassword ? 'text-emerald-700' : 'text-[#8A3B2E]'}`}>{password === confirmPassword ? 'Passwords match' : 'Passwords do not match'}</span>}</label>
              <button type="button" onClick={() => setShowPasswords((value) => !value)} className="justify-self-start text-sm font-semibold text-[#756F69] hover:text-[#242424]">{showPasswords ? 'Hide passwords' : 'Show passwords'}</button>
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="sm:col-span-2"><span className="mb-2 block text-sm font-semibold text-[#242424]">Email address</span><span className="relative block"><MailCheck className="absolute left-4 top-4 text-[#8B8580]" size={18} /><input type="email" value={email} disabled={sent} onChange={(event) => setEmail(event.target.value)} className={`${inputClass} pl-11`} placeholder="name@example.com" /></span></label>
              {sent && <label className="sm:col-span-2"><span className="mb-2 block text-sm font-semibold text-[#242424]">6-digit verification code</span><input inputMode="numeric" maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))} className={`${inputClass} text-center text-xl font-black tracking-[.45em]`} placeholder="000000" autoFocus /></label>}
            </div>
          )}

          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            {setupStep ? <button type="submit" disabled={loading} className={`${primaryButton} w-full sm:w-auto`}>{loading ? <LoaderCircle className="animate-spin" size={18} /> : <ShieldCheck size={18} />}Complete registration</button> : sent ? <><button type="submit" disabled={loading} className={`${primaryButton} w-full sm:w-auto`}>{loading ? <LoaderCircle className="animate-spin" size={18} /> : <ArrowRight size={18} />}Verify email</button><button type="button" disabled={loading || resend > 0} onClick={send} className={`${secondaryButton} w-full sm:w-auto`}><RefreshCw size={17} />{resend ? `Resend in 00:${String(resend).padStart(2, '0')}` : 'Resend code'}</button></> : <button type="button" disabled={loading} onClick={send} className={`${primaryButton} w-full sm:w-auto`}>{loading ? <LoaderCircle className="animate-spin" size={18} /> : <MailCheck size={18} />}Send verification code</button>}
            <button type="button" onClick={async () => { if (registration) await logout(); navigate('/login', { replace: true }) }} className={`${secondaryButton} w-full sm:w-auto`}>{registration ? 'Sign out' : 'Back to login'}</button>
          </div>
          <p className="mt-6 flex items-center gap-2 text-xs text-[#8B8580]"><ShieldCheck size={15} className="text-[#242424]" />Protected by secure authentication</p>
        </form>
      </section>
    </main>
  )
}
