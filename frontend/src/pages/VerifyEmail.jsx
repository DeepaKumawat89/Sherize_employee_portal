import { memo, useCallback, useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import {
  CheckCircle2,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { callExistingFunction } from '../services/employee'
import { errorMessage } from '../shared/utils/format'
import SplashScreen from '../components/SplashScreen'

const EMAIL_REGEX = /^\S+@\S+\.\S+$/
const OTP_REGEX = /^\d{6}$/
const RESEND_SECONDS = 30

// Palette: bg #FAF7F2, text #242424, muted #8B8580, border #E5DED5
const inputClass =
  'min-h-12 w-full min-w-0 rounded-xl border border-[#E5DED5] bg-white px-4 text-base text-[#242424] outline-none placeholder:text-[#8B8580] focus:border-[#8B8580] disabled:cursor-not-allowed disabled:opacity-70 sm:text-sm'
const primaryButton =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#242424] px-6 text-sm font-semibold text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60'
const secondaryButton =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[#E5DED5] bg-white px-6 text-sm font-semibold text-[#242424] transition hover:bg-[#FAF7F2] disabled:cursor-not-allowed disabled:opacity-50'
const labelClass = 'mb-2 block text-sm font-semibold text-[#242424]'

const PASSWORD_RULES = [
  [(value) => value.length >= 8, 'Password must be at least 8 characters.'],
  [(value) => /[A-Z]/.test(value), 'Password must include an uppercase letter.'],
  [(value) => /[a-z]/.test(value), 'Password must include a lowercase letter.'],
  [(value) => /\d/.test(value), 'Password must include a number.'],
  [(value) => /[^A-Za-z0-9]/.test(value), 'Password must include a special character.'],
]

/** Returns the first failed password rule, or '' when the password is valid. */
const passwordError = (value) => PASSWORD_RULES.find(([passes]) => !passes(value))?.[1] || ''
const isValidEmail = (value) => EMAIL_REGEX.test(value.trim())

const BusyIcon = ({ loading, Icon }) =>
  loading ? <LoaderCircle className="animate-spin" size={18} aria-hidden="true" /> : <Icon size={18} aria-hidden="true" />

const Field = memo(function Field({
  label,
  Icon,
  className = '',
  hint,
  inputExtra = '',
  rightSlot = null,
  rightPaddingClass = 'pr-12',
  ...inputProps
}) {
  return (
    <label className={`block min-w-0 ${className}`.trim()}>
      <span className={labelClass}>{label}</span>
      <span className="relative block min-w-0">
        {Icon && <Icon className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#8B8580]" size={18} aria-hidden="true" />}
        <input
          {...inputProps}
          className={`${inputClass} ${Icon ? 'pl-11' : ''} ${rightSlot ? rightPaddingClass : ''} ${inputExtra}`.trim()}
        />
        {rightSlot}
      </span>
      {hint}
    </label>
  )
})

export default function VerifyEmail() {
  const navigate = useNavigate()
  const location = useLocation()
  const {
    user,
    profile,
    loading: authLoading,
    credentialLoginPending,
    registrationComplete,
    verifyRegistrationEmailOtp,
    completePasswordRegistration,
    logout,
  } = useAuth()

  const isChangeEmail = Boolean(location.state?.changeEmail)
  const savedName = profile?.fullName || profile?.name || ''
  const savedEmail = location.state?.email || profile?.email || user?.email || ''

  const [nameDraft, setNameDraft] = useState(null)
  const [emailDraft, setEmailDraft] = useState(null)
  const [otp, setOtp] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)

  const [otpSent, setOtpSent] = useState(false)
  const [resend, setResend] = useState(0)
  const [verifiedInSession, setVerifiedInSession] = useState(false)
  const [verifiedSnapshot, setVerifiedSnapshot] = useState(null)

  const [sendingOtp, setSendingOtp] = useState(false)
  const [verifyingOtp, setVerifyingOtp] = useState(false)
  const [completing, setCompleting] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')

  const name = nameDraft ?? savedName
  const email = emailDraft ?? savedEmail
  const isBusy = sendingOtp || verifyingOtp || completing || signingOut

  const alreadyVerifiedOnAccount = Boolean(
    !isChangeEmail && (profile?.emailVerified === true || user?.emailVerified === true),
  )
  const isEmailVerified = verifiedInSession || alreadyVerifiedOnAccount

  useEffect(() => {
    if (!resend) return undefined
    const timer = window.setInterval(() => setResend((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [resend])

  const toggleShowPasswords = useCallback(() => setShowPasswords((value) => !value), [])

  const validateRegistrationFields = useCallback(() => {
    if (name.trim().length < 2) return 'Enter your full name (at least 2 characters).'
    if (!isValidEmail(email)) return 'Enter a valid email address.'
    const pwErr = passwordError(password)
    if (pwErr) return pwErr
    if (password !== confirmPassword) return 'Password and Confirm Password do not match.'
    return ''
  }, [confirmPassword, email, name, password])

  const sendOtp = async () => {
    if (isBusy) return
    setError('')
    if (!isValidEmail(email)) {
      setError('Enter a valid email address.')
      return
    }

    setSendingOtp(true)
    try {
      await callExistingFunction('sendEmailOtp', { email: email.trim() })
      setOtpSent(true)
      setResend(RESEND_SECONDS)
    } catch (sendError) {
      setError(errorMessage(sendError, 'Could not send verification OTP.'))
    } finally {
      setSendingOtp(false)
    }
  }

  const verifyOtp = async () => {
    if (isBusy) return
    setError('')

    if (!isValidEmail(email)) {
      setError('Enter a valid email address.')
      return
    }
    if (!OTP_REGEX.test(otp)) {
      setError('Enter the 6-digit email OTP.')
      return
    }

    setVerifyingOtp(true)
    try {
      const normalizedEmail = email.trim().toLowerCase()
      const candidatePassword = !passwordError(password) && password === confirmPassword ? password : ''
      const result = await verifyRegistrationEmailOtp({
        otp: otp.trim(),
        email: normalizedEmail,
        fullName: name.trim(),
        password: candidatePassword,
      })
      setVerifiedInSession(true)
      setVerifiedSnapshot(result?.usedUserPassword ? { email: normalizedEmail, password: candidatePassword } : null)
      setOtp('')
    } catch (verifyError) {
      setError(errorMessage(verifyError, 'Incorrect or expired OTP.'))
    } finally {
      setVerifyingOtp(false)
    }
  }

  const completeRegistration = async (event) => {
    event.preventDefault()
    if (isBusy) return
    setError('')

    if (!isEmailVerified) {
      setError('Please verify your email OTP before completing registration.')
      return
    }

    const detailsError = validateRegistrationFields()
    if (detailsError) {
      setError(detailsError)
      return
    }

    const normalizedEmail = email.trim().toLowerCase()
    const skipPasswordUpdate = Boolean(
      verifiedInSession &&
      verifiedSnapshot?.email === normalizedEmail &&
      verifiedSnapshot?.password === password,
    )

    setCompleting(true)
    try {
      const updatedProfile = await completePasswordRegistration(name, password, { skipPasswordUpdate })
      if (isChangeEmail && location.state?.returnTo) {
        navigate(location.state.returnTo, { replace: true })
      } else if (updatedProfile?.onboardingStatus === 'applicant') {
        navigate('/jobs', { replace: true })
      } else {
        navigate('/', { replace: true })
      }
    } catch (registerError) {
      setError(errorMessage(registerError, 'Could not complete registration. Please try again.'))
    } finally {
      setCompleting(false)
    }
  }

  const leave = async () => {
    if (isBusy) return
    setError('')
    if (isChangeEmail) {
      navigate(location.state?.returnTo || '/profile', { replace: true })
      return
    }
    setSigningOut(true)
    try {
      await logout()
      navigate('/login', { replace: true })
    } catch (logoutError) {
      setError(errorMessage(logoutError, 'Could not sign out. Please try again.'))
    } finally {
      setSigningOut(false)
    }
  }

  if (authLoading && !credentialLoginPending && !isBusy) return <SplashScreen />
  if (!user && !credentialLoginPending && !isBusy) return <Navigate to="/login" replace />
  if (registrationComplete && !isChangeEmail && !verifiedInSession && !credentialLoginPending && !isBusy) {
    return <Navigate to={profile?.onboardingStatus === 'applicant' ? '/jobs' : '/'} replace />
  }

  const passwordsMatch = Boolean(confirmPassword) && password === confirmPassword
  const passwordType = showPasswords ? 'text' : 'password'

  return (
    <main className="min-h-dvh overflow-x-hidden bg-[#FAF7F2] px-4 py-6 sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-2xl">
        <header className="border-b border-[#E5DED5] pb-5 sm:pb-6">
          <p className="text-xs font-bold uppercase tracking-[.18em] text-[#8B8580]">
            {isChangeEmail ? 'Email update' : 'Employee registration'}
          </p>
          <h1 className="mt-2 text-2xl font-black tracking-tight text-[#242424] sm:text-3xl">
            {isChangeEmail ? 'Verify your new email address' : 'Complete your employee account'}
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-[#756F69]">
            Enter your details, verify your email with the 6-digit OTP, and complete your registration to open your workspace.
          </p>
        </header>

        <form onSubmit={completeRegistration} noValidate className="pt-5 sm:pt-6">
          {error && (
            <div role="alert" className="mb-5 rounded-xl border border-[#E5C9C2] bg-[#FBF1EE] px-4 py-3 text-sm text-[#8A3B2E]">
              {error}
            </div>
          )}

          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              label="Full Name"
              Icon={UserRound}
              className="sm:col-span-2"
              required
              autoComplete="name"
              disabled={isBusy}
              value={name}
              onChange={(event) => setNameDraft(event.target.value)}
              placeholder="Enter your full name"
            />

            <div className="sm:col-span-2">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <Field
                  label="Email Address"
                  Icon={MailCheck}
                  className="flex-1"
                  type="email"
                  required
                  autoComplete="email"
                  disabled={isBusy || isEmailVerified}
                  value={email}
                  onChange={(event) => {
                    setEmailDraft(event.target.value)
                    if (otpSent) {
                      setOtpSent(false)
                      setOtp('')
                    }
                  }}
                  placeholder="name@example.com"
                  rightPaddingClass="pr-28"
                  rightSlot={
                    isEmailVerified ? (
                      <span className="pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 size={14} aria-hidden="true" />
                        Verified
                      </span>
                    ) : null
                  }
                />
                {!isEmailVerified && (
                  <button
                    type="button"
                    disabled={isBusy || (otpSent && resend > 0)}
                    onClick={sendOtp}
                    className={`${secondaryButton} w-full shrink-0 sm:w-auto sm:min-w-[160px]`}
                  >
                    <BusyIcon loading={sendingOtp} Icon={otpSent ? RefreshCw : MailCheck} />
                    {otpSent ? (resend ? `Resend 00:${String(resend).padStart(2, '0')}` : 'Resend OTP') : 'Send OTP'}
                  </button>
                )}
              </div>
            </div>

            {otpSent && !isEmailVerified && (
              <div className="sm:col-span-2">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <Field
                    label="Email OTP"
                    className="flex-1"
                    inputExtra="text-center text-lg font-black tracking-[0.25em] sm:tracking-[0.4em]"
                    inputMode="numeric"
                    maxLength={6}
                    disabled={isBusy}
                    value={otp}
                    onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    autoFocus
                  />
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={verifyOtp}
                    className={`${secondaryButton} w-full shrink-0 sm:w-auto sm:min-w-[160px]`}
                  >
                    <BusyIcon loading={verifyingOtp} Icon={ShieldCheck} />
                    Verify OTP
                  </button>
                </div>
                <span className="mt-1.5 block text-xs text-[#8B8580]">
                  Enter the 6-digit OTP sent to {email.trim()}.
                </span>
              </div>
            )}

            <Field
              label="Password"
              Icon={LockKeyhole}
              required
              autoComplete="new-password"
              type={passwordType}
              disabled={isBusy}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Create a password"
              rightSlot={
                <button
                  type="button"
                  onClick={toggleShowPasswords}
                  aria-label={showPasswords ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#8B8580] hover:text-[#242424]"
                >
                  {showPasswords ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              }
              hint={
                <span className="mt-2 block text-xs leading-5 text-[#8B8580]">
                  At least 8 characters with uppercase, lowercase, a number, and a special character.
                </span>
              }
            />

            <Field
              label="Confirm Password"
              Icon={LockKeyhole}
              required
              autoComplete="new-password"
              type={passwordType}
              disabled={isBusy}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Re-enter your password"
              rightSlot={
                <button
                  type="button"
                  onClick={toggleShowPasswords}
                  aria-label={showPasswords ? 'Hide password confirmation' : 'Show password confirmation'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#8B8580] hover:text-[#242424]"
                >
                  {showPasswords ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              }
              hint={
                confirmPassword && (
                  <span className={`mt-2 block text-xs ${passwordsMatch ? 'text-emerald-700' : 'text-[#8A3B2E]'}`}>
                    {passwordsMatch ? 'Passwords match' : 'Passwords do not match'}
                  </span>
                )
              }
            />
          </div>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <button type="submit" disabled={isBusy || !isEmailVerified} className={`${primaryButton} w-full sm:w-auto`}>
              <BusyIcon loading={completing} Icon={ShieldCheck} />
              Complete Registration
            </button>
            <button type="button" disabled={isBusy} onClick={leave} className={`${secondaryButton} w-full sm:w-auto`}>
              {isChangeEmail ? 'Back to profile' : 'Sign out'}
            </button>
          </div>
        </form>
      </div>
    </main>
  )
}
