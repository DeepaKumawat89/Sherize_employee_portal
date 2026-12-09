import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  BriefcaseBusiness,
  CircleAlert,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserRound,
  Wallet,
  X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { errorMessage } from '../shared/utils/format'

const EMPLOYEE_ID_NORMALIZED_REGEX = /^SHR(?:\d{4}|\d{6})$/
const EMAIL_REGEX = /^\S+@\S+\.\S+$/
const MOBILE_REGEX = /^[6-9]\d{9}$/
const OTP_REGEX = /^\d{6}$/
const OTP_INPUT_ERROR_CODES = new Set([
  'auth/invalid-verification-code',
  'auth/code-expired',
  'auth/session-expired',
  'auth/invalid-verification-id',
])
const RESEND_SECONDS = 30

const isValidEmployeeId = (value) =>
  EMPLOYEE_ID_NORMALIZED_REGEX.test(value.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))

const EMPTY_ERRORS = {
  employee: { identifier: '', password: '', banner: '', retryable: false },
  email: { identifier: '', password: '', banner: '', retryable: false },
  mobile: { phone: '', otp: '', banner: '', retryable: false },
}

const LOGIN_GEO_ERRORS = {
  1: 'Location permission is required to sign in. Allow location access in your browser and try again.',
  2: 'Your current location is unavailable. Check your device location services and try again.',
  3: 'The location request timed out. Enable device location services and try again.',
}

function requestLoginLocation() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.reject(new Error('This browser does not support location access. Use a supported browser to sign in.'))
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (![coords?.latitude, coords?.longitude].every(Number.isFinite)) {
          reject(new Error('Your device returned an invalid location. Check location services and try again.'))
          return
        }
        resolve({ latitude: coords.latitude, longitude: coords.longitude })
      },
      (error) => reject(new Error(LOGIN_GEO_ERRORS[error?.code] || 'Could not get your current location. Check your browser settings and try again.')),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    )
  })
}

// Palette: Sherize orange theme (bg #FFF8F4, panel #FFF0E8, primary #F26A21, hover #D95716, heading #17243A, muted #66758D, border #F3DFD3, input #FFF8F4)
const field =
  'w-full rounded-full border border-[#E3E9F1] bg-[#FFF8F4] py-3.5 text-sm text-[#17243A] placeholder:text-[#66758D]/80 outline-none shadow-none transition focus:border-[#F26A21] focus:bg-white focus:outline-none focus:ring-0 focus:shadow-none disabled:text-[#66758D]'
const fieldInvalid = 'border-[#C85A48] bg-[#FFFDFC] focus:border-[#C85A48]'
const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-full bg-[#F26A21] px-6 py-4 text-sm font-semibold text-white shadow-[0_12px_24px_-10px_rgba(242,106,33,.5)] transition hover:bg-[#D95716] active:scale-[.99] disabled:cursor-not-allowed disabled:opacity-60'
const secondaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-full border border-[#F3DFD3] bg-white px-6 py-3.5 text-sm font-semibold text-[#17243A] transition hover:border-[#F26A21]/40 hover:bg-[#FFF0E8] disabled:cursor-not-allowed disabled:opacity-50'

const FEATURES = [
  { icon: BadgeCheck, title: 'Verified work', text: 'Complete tasks and get them approved' },
  { icon: Wallet, title: 'Transparent payouts', text: 'Track every earning in one place' },
]

const TABS = [
  { id: 'employee', label: 'Employee ID' },
  { id: 'email', label: 'Email' },
]

const Divider = memo(function Divider({ label = 'or' }) {
  return (
    <div className="flex items-center gap-4 py-1">
      <span className="h-px flex-1 bg-[#F3DFD3]" />
      <span className="text-xs font-medium text-[#66758D]">{label}</span>
      <span className="h-px flex-1 bg-[#F3DFD3]" />
    </div>
  )
})

const InlineError = memo(function InlineError({ message, onDismiss, onRetry, retryDisabled }) {
  if (!message) return null
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl border border-[#E5C9C2] bg-[#FBF1EE] px-3 py-2 text-xs text-[#8A3B2E]">
      <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="flex-1 leading-5">
        <p>{message}</p>
        {onRetry && (
          <button
            type="button"
            disabled={retryDisabled}
            onClick={onRetry}
            className="mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-[#8A3B2E]/25 bg-white px-3 py-1 text-[11px] font-semibold text-[#8A3B2E] transition hover:bg-[#FBF1EE] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw size={12} aria-hidden="true" />
            Retry
          </button>
        )}
      </div>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="rounded p-0.5 hover:bg-[#8A3B2E]/10">
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  )
})

const FieldError = memo(function FieldError({ id, message }) {
  if (!message) return null
  return (
    <p id={id} role="alert" className="mt-1.5 flex items-start gap-1.5 px-2 text-xs leading-4 text-[#8A3B2E]">
      <CircleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  )
})

const BrandPanel = memo(function BrandPanel() {
  return (
    <section className="relative hidden h-full flex-col justify-between overflow-hidden rounded-[24px] bg-[#FFF0E8] p-10 md:flex">
      <div className="pointer-events-none absolute -bottom-24 -right-24 size-80 rounded-full border border-[#FFC7A8]/50 bg-white/50" />
      <div className="pointer-events-none absolute -bottom-4 -right-4 size-44 rounded-full border border-[#FFC7A8]/50 bg-white/50" />

      <div className="relative flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-2xl bg-[#F26A21] text-xl font-black text-white shadow-sm">S</span>
        <div>
          <strong className="block leading-tight text-[#17243A]">Sherize</strong>
          <span className="text-xs font-medium text-[#D95716]">Employee Portal</span>
        </div>
      </div>

      <div className="relative my-10">
        <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#F26A21]">
          <Sparkles size={14} aria-hidden="true" /> Employee workspace
        </p>
        <h1 className="mt-4 text-4xl font-black leading-[1.1] tracking-tight text-[#17243A] lg:text-5xl">
          Work with focus.
          <span className="block text-[#F26A21]">Earn with confidence.</span>
        </h1>
        <p className="mt-5 max-w-sm text-sm leading-7 text-[#66758D]">
          Access assigned campaigns, complete verified work, track payouts and manage your Sherize employee profile securely.
        </p>

        <ul className="mt-8 space-y-4">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex items-center gap-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-[#FFE4D5] bg-white text-[#F26A21] shadow-sm">
                <Icon size={19} aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-bold text-[#17243A]">{title}</p>
                <p className="mt-0.5 text-xs text-[#66758D]">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <p className="relative inline-flex items-center gap-2 text-xs text-[#66758D]">
        <span className="size-2 rounded-full bg-[#F26A21]" /> Secure employee portal
      </p>
    </section>
  )
})

const MethodTabs = memo(function MethodTabs({ active, disabled, onSelect }) {
  return (
    <div role="tablist" className="grid h-full grid-cols-2 gap-1 rounded-full border border-[#F3DFD3] bg-[#FFF0E8] p-1">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          disabled={disabled}
          aria-selected={active === tab.id}
          onClick={() => onSelect(tab.id)}
          className={`rounded-full px-3 py-2.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
            active === tab.id ? 'bg-[#F26A21] text-white shadow-sm' : 'text-[#66758D] hover:text-[#F26A21]'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
})

export default function Login() {
  const { loginWithEmail, loginWithEmployeeId, sendPhoneOtp, confirmPhoneOtp, resetPhoneOtp } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [method, setMethod] = useState('employee')
  const [employeeId, setEmployeeId] = useState('')
  const [email, setEmail] = useState('')
  const [employeePassword, setEmployeePassword] = useState('')
  const [emailPassword, setEmailPassword] = useState('')
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState(() => ({
    employee: { ...EMPTY_ERRORS.employee, banner: location.state?.error || '' },
    email: { ...EMPTY_ERRORS.email },
    mobile: { ...EMPTY_ERRORS.mobile },
  }))
  const [resend, setResend] = useState(0)

  const submittingRef = useRef(false)
  const transientLocationRef = useRef(null)
  const employeeIdRef = useRef(null)
  const emailRef = useRef(null)
  const employeePasswordRef = useRef(null)
  const emailPasswordRef = useRef(null)
  const phoneRef = useRef(null)
  const otpRef = useRef(null)

  const isMobile = method === 'mobile'
  const isEmployee = method === 'employee'
  const activeErrors = errors[method]

  const dismissError = useCallback(() => {
    setErrors((prev) => ({
      ...prev,
      [method]: { ...prev[method], banner: '', retryable: false },
    }))
  }, [method])

  const clearFieldError = useCallback((targetMethod, fieldName) => {
    setErrors((prev) => {
      const target = prev[targetMethod]
      if (!target[fieldName] && !target.banner && !target.retryable) return prev
      return {
        ...prev,
        [targetMethod]: { ...target, [fieldName]: '', banner: '', retryable: false },
      }
    })
  }, [])

  useEffect(() => {
    if (!resend) return undefined
    const timer = window.setInterval(() => setResend((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [resend])

  const switchMethod = useCallback((next) => {
    if (submittingRef.current || loading) return
    if (method === 'mobile' && next !== 'mobile') {
      resetPhoneOtp()
      transientLocationRef.current = null
      setOtpSent(false)
      setOtp('')
      setResend(0)
      setErrors((prev) => ({
        ...prev,
        mobile: { ...EMPTY_ERRORS.mobile },
      }))
    }
    setMethod(next)
  }, [loading, method, resetPhoneOtp])

  const submitCredentials = async (event) => {
    event?.preventDefault()
    if (submittingRef.current || loading) return

    const activeMethod = isEmployee ? 'employee' : 'email'
    const rawIdentifier = isEmployee ? employeeId : email
    const trimmedIdentifier = rawIdentifier.trim()
    const activePassword = isEmployee ? employeePassword : emailPassword

    let identifierError = ''
    if (!trimmedIdentifier) {
      identifierError = isEmployee ? 'Enter your Employee ID.' : 'Enter your email address.'
    } else if (isEmployee && !isValidEmployeeId(trimmedIdentifier)) {
      identifierError = 'Enter a valid Employee ID (for example, SHR-9855).'
    } else if (!isEmployee && !EMAIL_REGEX.test(trimmedIdentifier)) {
      identifierError = 'Enter a valid email address.'
    }

    const passwordError = activePassword ? '' : 'Enter your password.'

    if (identifierError || passwordError) {
      setErrors((prev) => ({
        ...prev,
        [activeMethod]: { identifier: identifierError, password: passwordError, banner: '', retryable: false },
      }))
      if (identifierError) {
        ;(isEmployee ? employeeIdRef : emailRef).current?.focus()
      } else {
        ;(isEmployee ? employeePasswordRef : emailPasswordRef).current?.focus()
      }
      return
    }

    setErrors((prev) => ({
      ...prev,
      [activeMethod]: { ...EMPTY_ERRORS[activeMethod] },
    }))
    submittingRef.current = true
    setLoading(true)
    try {
      try {
        transientLocationRef.current = await requestLoginLocation()
      } catch (locationError) {
        transientLocationRef.current = null
        setErrors((prev) => ({
          ...prev,
          [activeMethod]: {
            ...prev[activeMethod],
            banner: errorMessage(locationError, 'Location permission is required to sign in.'),
            retryable: true,
          },
        }))
        return
      }

      if (isEmployee) await loginWithEmployeeId(employeeId, employeePassword)
      else await loginWithEmail(email, emailPassword)
      navigate('/', { replace: true })
    } catch (loginError) {
      setErrors((prev) => ({
        ...prev,
        [activeMethod]: {
          ...prev[activeMethod],
          banner: errorMessage(loginError, 'Login failed. Please try again.'),
          retryable: false,
        },
      }))
    } finally {
      submittingRef.current = false
      setLoading(false)
    }
  }

  const requestOtp = async () => {
    if (submittingRef.current || loading) return

    let phoneError = ''
    if (!phone) {
      phoneError = 'Enter your mobile number.'
    } else if (!MOBILE_REGEX.test(phone)) {
      phoneError = 'Enter a valid 10-digit Indian mobile number.'
    }

    if (phoneError) {
      setErrors((prev) => ({
        ...prev,
        mobile: { phone: phoneError, otp: '', banner: '', retryable: false },
      }))
      phoneRef.current?.focus()
      return
    }

    setErrors((prev) => ({
      ...prev,
      mobile: { ...EMPTY_ERRORS.mobile },
    }))
    submittingRef.current = true
    setLoading(true)
    try {
      try {
        transientLocationRef.current = await requestLoginLocation()
      } catch (locationError) {
        transientLocationRef.current = null
        setErrors((prev) => ({
          ...prev,
          mobile: {
            ...prev.mobile,
            banner: errorMessage(locationError, 'Location permission is required to send OTP.'),
            retryable: true,
          },
        }))
        return
      }

      // A resend starts a new Firebase confirmation session. Never leave the
      // previous confirmation active if the new request fails.
      setOtpSent(false)
      setOtp('')
      await sendPhoneOtp(`+91${phone}`)
      setOtpSent(true)
      setResend(RESEND_SECONDS)
    } catch (otpError) {
      const code = otpError?.code || otpError?.cause?.code
      const message = errorMessage(otpError, 'Could not send OTP. Please try again.')
      if (code === 'auth/invalid-phone-number') {
        setErrors((prev) => ({
          ...prev,
          mobile: { phone: message, otp: '', banner: '', retryable: false },
        }))
        phoneRef.current?.focus()
      } else {
        setErrors((prev) => ({
          ...prev,
          mobile: { ...prev.mobile, banner: message, retryable: false },
        }))
      }
    } finally {
      submittingRef.current = false
      setLoading(false)
    }
  }

  const verifyOtp = async () => {
    if (submittingRef.current || loading) return

    let otpError = ''
    if (!otp) {
      otpError = 'Enter the 6-digit OTP.'
    } else if (!OTP_REGEX.test(otp)) {
      otpError = 'Enter a valid 6-digit OTP.'
    }

    if (otpError) {
      setErrors((prev) => ({
        ...prev,
        mobile: { ...prev.mobile, otp: otpError, banner: '', retryable: false },
      }))
      otpRef.current?.focus()
      return
    }

    setErrors((prev) => ({
      ...prev,
      mobile: { ...prev.mobile, otp: '', banner: '', retryable: false },
    }))
    submittingRef.current = true
    setLoading(true)
    try {
      if (!transientLocationRef.current) {
        try {
          transientLocationRef.current = await requestLoginLocation()
        } catch (locationError) {
          setErrors((prev) => ({
            ...prev,
            mobile: {
              ...prev.mobile,
              banner: errorMessage(locationError, 'Location permission is required to verify OTP.'),
              retryable: true,
            },
          }))
          return
        }
      }

      const result = await confirmPhoneOtp(otp)
      if (result.needsRegistration) navigate('/verify-email', { replace: true, state: { registration: true } })
      else navigate('/', { replace: true })
    } catch (verifyError) {
      const code = verifyError?.code || verifyError?.cause?.code
      const message = errorMessage(verifyError, 'Could not verify OTP. Please try again.')
      if (OTP_INPUT_ERROR_CODES.has(code) || /incorrect otp|otp.*expired|has expired/i.test(message)) {
        setErrors((prev) => ({
          ...prev,
          mobile: { ...prev.mobile, otp: message, banner: '', retryable: false },
        }))
        otpRef.current?.focus()
      } else {
        setErrors((prev) => ({
          ...prev,
          mobile: { ...prev.mobile, otp: '', banner: message, retryable: false },
        }))
      }
    } finally {
      submittingRef.current = false
      setLoading(false)
    }
  }

  const submitMobile = (event) => {
    event.preventDefault()
    return otpSent ? verifyOtp() : requestOtp()
  }

  const IdentifierIcon = isEmployee ? UserRound : Mail
  const credentialErrorId = isEmployee ? 'employee-id-error' : 'email-error'
  const passwordErrorId = isEmployee ? 'employee-password-error' : 'email-password-error'

  return (
    <div className="relative flex min-h-dvh min-w-0 items-start justify-center overflow-x-hidden bg-[#FFF8F4] p-2 sm:p-4 md:h-dvh md:items-center md:overflow-hidden">
      <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-[#FFE4D5]/80 blur-2xl" />
      <div className="pointer-events-none absolute -bottom-28 -left-24 size-96 rounded-full bg-[#FFD5BC]/60 blur-2xl" />

      <div className="relative grid min-h-[calc(100dvh-1rem)] w-full max-w-5xl gap-0 overflow-hidden rounded-[24px] border border-[#F3DFD3] bg-white p-2 shadow-[0_30px_80px_-20px_rgba(242,106,33,.18),0_8px_24px_-12px_rgba(23,36,58,.08)] sm:min-h-[calc(100dvh-2rem)] sm:rounded-[32px] sm:p-3 md:h-[min(760px,calc(100dvh-2rem))] md:min-h-0 md:grid-cols-[1fr_1fr]">
        <BrandPanel />

        <section className="relative flex min-h-0 min-w-0 flex-col overflow-y-auto px-3 py-4 sm:px-8 sm:py-5 md:h-full md:px-10 lg:px-12">
          <div className="mb-3 flex shrink-0 items-center gap-3 md:hidden">
            <span className="grid size-10 place-items-center rounded-xl bg-[#F26A21] font-black text-white">S</span>
            <div>
              <strong className="block leading-tight text-[#17243A]">Sherize</strong>
              <span className="text-xs font-medium text-[#D95716]">Employee Portal</span>
            </div>
          </div>

          <p className="shrink-0 text-[11px] font-bold uppercase tracking-[0.2em] text-[#F26A21]">Secure employee access</p>
          <h2 className="mt-3 shrink-0 text-3xl font-black tracking-tight text-[#17243A] sm:text-4xl">Welcome back</h2>
          <p className="mt-2 shrink-0 text-sm leading-6 text-[#66758D]">
            {isMobile ? 'Sign in with your verified mobile number.' : 'Enter your credentials to continue to your workspace.'}
          </p>

          {!isMobile && (
            <div className="mt-4 h-[46px] shrink-0">
              <MethodTabs active={method} disabled={loading} onSelect={switchMethod} />
            </div>
          )}

          <div className="mt-3 shrink-0">
            {!isMobile ? (
              <form className="mt-4 space-y-4" noValidate onSubmit={submitCredentials}>
                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-[#17243A]">{isEmployee ? 'Employee ID' : 'Email address'}</span>
                  <span className="relative block">
                    <IdentifierIcon className="absolute left-5 top-4 text-[#66758D]" size={18} aria-hidden="true" />
                    <input
                      ref={isEmployee ? employeeIdRef : emailRef}
                      key={isEmployee ? 'employee' : 'email'}
                      value={isEmployee ? employeeId : email}
                      onChange={(event) => {
                        const nextValue = event.target.value
                        if (isEmployee) setEmployeeId(nextValue)
                        else setEmail(nextValue)
                        clearFieldError(isEmployee ? 'employee' : 'email', 'identifier')
                      }}
                      aria-invalid={Boolean(activeErrors.identifier)}
                      aria-describedby={activeErrors.identifier ? credentialErrorId : undefined}
                      className={`${field} scroll-mt-4 pl-12 pr-5 ${isEmployee ? 'uppercase placeholder:normal-case' : ''} ${
                        activeErrors.identifier ? fieldInvalid : ''
                      }`}
                      placeholder={isEmployee ? 'Enter the ID' : 'Enter the email'}
                      autoComplete="username"
                    />
                  </span>
                  <FieldError id={credentialErrorId} message={activeErrors.identifier} />
                </label>

                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-[#17243A]">Password</span>
                  <span className="relative block">
                    <LockKeyhole className="absolute left-5 top-4 text-[#66758D]" size={18} aria-hidden="true" />
                    <input
                      ref={isEmployee ? employeePasswordRef : emailPasswordRef}
                      key={isEmployee ? 'employee-password' : 'email-password'}
                      type={showPassword ? 'text' : 'password'}
                      value={isEmployee ? employeePassword : emailPassword}
                      onChange={(event) => {
                        const nextValue = event.target.value
                        if (isEmployee) setEmployeePassword(nextValue)
                        else setEmailPassword(nextValue)
                        clearFieldError(isEmployee ? 'employee' : 'email', 'password')
                      }}
                      aria-invalid={Boolean(activeErrors.password)}
                      aria-describedby={activeErrors.password ? passwordErrorId : undefined}
                      className={`${field} scroll-mt-4 pl-12 pr-12 ${activeErrors.password ? fieldInvalid : ''}`}
                      placeholder="Enter your password"
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="absolute right-4 top-3 rounded-full p-1.5 text-[#66758D] transition hover:text-[#F26A21]"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                    </button>
                  </span>
                  <FieldError id={passwordErrorId} message={activeErrors.password} />
                </label>

                <InlineError
                  message={activeErrors.banner}
                  onDismiss={dismissError}
                  onRetry={activeErrors.retryable ? () => submitCredentials() : undefined}
                  retryDisabled={loading}
                />

                <button type="submit" disabled={loading} className={`${primaryBtn} w-full`}>
                  {loading && <LoaderCircle className="animate-spin" size={18} aria-hidden="true" />}
                  Login
                  {!loading && <ArrowRight size={18} aria-hidden="true" />}
                </button>

                <Divider />

                <button type="button" disabled={loading} onClick={() => switchMethod('mobile')} className={`${secondaryBtn} w-full`}>
                  <Phone size={17} className="text-[#F26A21]" aria-hidden="true" />
                  Register with mobile number
                </button>
              </form>
            ) : (
              <form className="mt-4 space-y-3" noValidate onSubmit={submitMobile}>
                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-[#17243A]">Mobile number</span>
                  <span className="relative block">
                    <Phone className="absolute left-5 top-4 text-[#66758D]" size={18} aria-hidden="true" />
                    <span className="absolute left-12 top-3.5 border-r border-[#E3E9F1] pr-3 text-sm font-semibold text-[#17243A]">+91</span>
                    <input
                      ref={phoneRef}
                      inputMode="numeric"
                      maxLength={10}
                      value={phone}
                      disabled={otpSent || loading}
                      onChange={(event) => {
                        setPhone(event.target.value.replace(/\D/g, ''))
                        clearFieldError('mobile', 'phone')
                      }}
                      aria-invalid={Boolean(errors.mobile.phone)}
                      aria-describedby={errors.mobile.phone ? 'mobile-phone-error' : undefined}
                      className={`${field} scroll-mt-4 pl-[6.25rem] pr-5 ${errors.mobile.phone ? fieldInvalid : ''}`}
                      placeholder="Mobile Number"
                    />
                  </span>
                  <FieldError id="mobile-phone-error" message={errors.mobile.phone} />
                </label>

                {otpSent && (
                  <label className="block">
                    <span className="mb-2 block text-sm font-semibold text-[#17243A]">6-digit OTP</span>
                    <input
                      ref={otpRef}
                      inputMode="numeric"
                      maxLength={6}
                      value={otp}
                      onChange={(event) => {
                        setOtp(event.target.value.replace(/\D/g, ''))
                        clearFieldError('mobile', 'otp')
                      }}
                      aria-invalid={Boolean(errors.mobile.otp)}
                      aria-describedby={errors.mobile.otp ? 'mobile-otp-error' : undefined}
                      className={`${field} scroll-mt-4 px-5 text-center text-xl font-black tracking-[0.45em] ${
                        errors.mobile.otp ? fieldInvalid : ''
                      }`}
                      placeholder="000000"
                      autoFocus
                    />
                    <FieldError id="mobile-otp-error" message={errors.mobile.otp} />
                  </label>
                )}

                <InlineError
                  message={errors.mobile.banner}
                  onDismiss={dismissError}
                  onRetry={errors.mobile.retryable ? () => (otpSent ? verifyOtp() : requestOtp()) : undefined}
                  retryDisabled={loading}
                />

                <button type="submit" disabled={loading} className={`${primaryBtn} w-full`}>
                  {loading && <LoaderCircle className="animate-spin" size={18} aria-hidden="true" />}
                  {otpSent ? 'Verify OTP' : 'Send OTP'}
                  {!loading && <ArrowRight size={18} aria-hidden="true" />}
                </button>

                {otpSent && (
                  <button type="button" disabled={loading || resend > 0} onClick={requestOtp} className={`${secondaryBtn} w-full`}>
                    {resend ? `Resend in 00:${String(resend).padStart(2, '0')}` : 'Resend OTP'}
                  </button>
                )}

                <Divider />

                <button type="button" disabled={loading} onClick={() => switchMethod('employee')} className={`${secondaryBtn} w-full`}>
                  <ArrowLeft size={17} className="text-[#F26A21]" aria-hidden="true" />
                  Back to Employee ID / Email login
                </button>
              </form>
            )}
          </div>

          {/* Keep Firebase's verifier target mounted while the OTP form changes
              between send, resend, and code-entry states. */}
          <div id="employee-recaptcha" className="shrink-0" />

          <div className="mt-auto flex shrink-0 flex-col items-center bg-white pt-5">
            <p className="flex items-center justify-center gap-2 text-center text-xs text-[#66758D]">
              <ShieldCheck size={15} className="text-[#F26A21]" aria-hidden="true" /> Protected by secure authentication
            </p>

            <button
              type="button"
              onClick={() => navigate('/jobs')}
              className="mt-2 inline-flex min-h-11 items-center gap-2 text-center text-sm font-semibold text-[#17243A] transition hover:text-[#F26A21]"
            >
              <BriefcaseBusiness size={16} className="text-[#F26A21]" aria-hidden="true" />
              Looking for work? View openings
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}