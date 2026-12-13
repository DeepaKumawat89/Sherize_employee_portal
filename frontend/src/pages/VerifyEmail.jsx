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

// Palette: bg #FAF7F2, panel #FFF5ED -> #FFEFE2, accent #F26A21, heading #122347, muted #5B687E, border #E5DED5
const inputClass =
  'min-h-12 w-full min-w-0 rounded-xl border border-[#E5DED5] bg-white px-4 text-base text-[#242424] outline-none placeholder:text-[#8B8580] focus:border-[#8B8580] disabled:cursor-not-allowed disabled:opacity-70 sm:text-sm'
const primaryButton =
  'inline-flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#242424] px-6 text-sm font-semibold text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60'
const secondaryButton =
  'inline-flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#E5DED5] bg-white px-6 text-sm font-semibold text-[#242424] transition hover:bg-[#FAF7F2] disabled:cursor-not-allowed disabled:opacity-50'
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

const RegistrationIllustration = memo(function RegistrationIllustration() {
  return (
    <svg
      viewBox="0 0 320 265"
      className="mx-auto mt-5 block w-full max-w-[190px] sm:mt-8 sm:max-w-[260px] lg:mt-10 lg:max-w-[300px]"
      aria-hidden="true"
    >
      {/* Ground shadow */}
      <ellipse cx="164" cy="242" rx="112" ry="12" fill="#F2D9C2" opacity="0.65" />

      {/* Left botanical leaves */}
      <path
        d="M84 222 C44 218, 26 196, 22 174 C52 170, 76 186, 86 218 Z"
        fill="#FCE0C8"
      />
      <path
        d="M90 218 C52 198, 42 158, 46 124 C74 140, 88 174, 92 214 Z"
        fill="#F9D2B3"
      />

      {/* Right botanical leaves */}
      <path
        d="M226 174 C232 134, 256 96, 286 78 C294 114, 276 152, 234 176 Z"
        fill="#F9D2B3"
      />
      <path
        d="M234 190 C258 164, 288 152, 304 152 C296 176, 274 194, 236 194 Z"
        fill="#FCE0C8"
      />

      {/* Tilted clipboard */}
      <g transform="rotate(-6 154 132)">
        {/* Clipboard body */}
        <rect
          x="74"
          y="36"
          width="160"
          height="198"
          rx="18"
          fill="#FFFFFF"
          stroke="#F26C21"
          strokeWidth="7"
        />

        {/* Clipboard top clip */}
        <path
          d="M137 22 C137 14, 145 10, 154 10 C163 10, 171 14, 171 22 L175 28 L133 28 Z"
          fill="#4A5C7C"
        />
        <rect x="115" y="23" width="78" height="22" rx="8" fill="#5A6D8E" />
        <circle cx="154" cy="21" r="2.8" fill="#FFFFFF" opacity="0.7" />

        {/* Profile avatar circle */}
        <circle cx="154" cy="92" r="31" fill="#ECF1F7" />
        <clipPath id="verify-avatar-clip">
          <circle cx="154" cy="92" r="31" />
        </clipPath>
        <g clipPath="url(#verify-avatar-clip)">
          {/* Shoulders / shirt */}
          <path
            d="M124 126 C126 108, 140 102, 154 102 C168 102, 182 108, 184 126 Z"
            fill="#3B82DC"
          />
          {/* Neck */}
          <rect x="148" y="94" width="12" height="12" rx="5" fill="#D9B7AB" />
          {/* Head */}
          <ellipse cx="154" cy="83" rx="12.5" ry="14.5" fill="#E3C4B8" />
          {/* Hair */}
          <path
            d="M141 82 C140 70, 147 65, 155 65 C164 65, 169 72, 167 82 C164 76, 159 74, 152 75 C147 76, 143 78, 141 82 Z"
            fill="#172A4E"
          />
        </g>

        {/* Checklist rows */}
        <path
          d="M100 148 L106 154 L117 142"
          fill="none"
          stroke="#F26C21"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="128" y="145" width="76" height="7.5" rx="3.75" fill="#D9E0E8" />

        <path
          d="M100 172 L106 178 L117 166"
          fill="none"
          stroke="#F26C21"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="128" y="169" width="60" height="7.5" rx="3.75" fill="#D9E0E8" />

        <path
          d="M100 196 L106 202 L117 190"
          fill="none"
          stroke="#F26C21"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="128" y="193" width="70" height="7.5" rx="3.75" fill="#D9E0E8" />
      </g>

      {/* Orange verification shield */}
      <g transform="translate(192 126)">
        <path
          d="M44 4 L82 18 C83 54, 71 81, 44 96 C17 81, 5 54, 6 18 Z"
          fill="#F26A1B"
        />
        <path
          d="M44 4 L44 96 C17 81, 5 54, 6 18 Z"
          fill="#FF832B"
        />
        <path
          d="M27 49 L40 62 L63 36"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="8.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  )
})

const RegistrationShowcase = memo(function RegistrationShowcase({ isChangeEmail }) {
  return (
    <aside className="rounded-[24px] border border-[#F5E3D4] bg-gradient-to-b from-[#FFF7F0] to-[#FFF0E4] p-5 sm:rounded-[28px] sm:p-8 lg:p-10">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#F26A21]">
        {isChangeEmail ? 'Email update' : 'Employee registration'}
      </p>
      <h1 className="mt-2.5 text-2xl font-black leading-[1.12] tracking-tight text-[#122347] sm:mt-3 sm:text-[32px] lg:text-[34px]">
        {isChangeEmail ? 'Verify your new email address' : 'Complete your employee account'}
      </h1>
      <p className="mt-3 max-w-md text-sm leading-6 text-[#5B687E] sm:mt-3.5">
        Enter your details, verify your email with the 6-digit OTP, and complete your registration to access your workspace.
      </p>
      <RegistrationIllustration />
    </aside>
  )
})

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
    <main className="min-h-dvh overflow-x-hidden bg-[#FAF7F2] px-4 py-5 sm:px-6 sm:py-8 lg:flex lg:items-center lg:px-8 lg:py-10">
      <div className="mx-auto grid w-full max-w-2xl grid-cols-1 items-center gap-6 sm:gap-8 lg:max-w-5xl lg:grid-cols-[0.9fr_1.1fr] lg:gap-12">
        <RegistrationShowcase isChangeEmail={isChangeEmail} />

        <form onSubmit={completeRegistration} noValidate className="min-w-0">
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
