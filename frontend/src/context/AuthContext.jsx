import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  RecaptchaVerifier,
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signOut,
  updatePassword,
} from 'firebase/auth'
import { collection, deleteField, doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore'
import { auth, db } from '../services/firebase'
import { callExistingFunction } from '../services/employee'
import { errorMessage } from '../shared/utils/format'

const AuthContext = createContext(null)

const RECAPTCHA_CONTAINER_ID = 'employee-recaptcha'
const LOGIN_METHODS = new Set(['employee_id', 'email', 'phone_otp'])
const NON_EMPLOYEE_ROLES = new Set(['admin', 'super_admin', 'task_review_admin', 'kyc_admin', 'payment_admin', 'support_admin', 'developer', 'team_leader', 'team_lead', 'client'])

const INVALID_CREDENTIAL_CODES = new Set(['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'])
const RECAPTCHA_FAILURE_CODES = new Set(['auth/invalid-app-credential', 'auth/captcha-check-failed', 'auth/app-not-authorized'])
const OTP_EXPIRED_CODES = new Set(['auth/code-expired', 'auth/session-expired', 'auth/invalid-verification-id'])
const UNREACHABLE_CODES = new Set(['functions/unavailable', 'functions/deadline-exceeded'])
const SERVICE_ERROR_CODES = new Set(['functions/internal', 'functions/unknown', 'auth/internal-error'])

const INVALID_EMPLOYEE_ID_MESSAGE = 'Enter a valid Employee ID (for example, SHR-9855).'
const BAD_EMPLOYEE_CREDENTIALS_MESSAGE = 'Employee ID or password is incorrect.'
const EMPLOYEES_ONLY_MESSAGE = 'This portal is available to employees only.'
const PROFILE_UNAVAILABLE_MESSAGE = 'Your employee profile is unavailable. Contact support.'

function createAuthError(message, code, cause) {
  const err = new Error(message, cause ? { cause } : undefined)
  if (code) err.code = code
  return err
}

const sessionKeyFor = (uid) => `employee-login-session-v2:${uid}`
const employeeNameOf = (profile) => String(profile.fullName || profile.name || '')

function rolesOf(profile = {}) {
  return new Set([profile.role, ...(Array.isArray(profile.roles) ? profile.roles : [])].filter(Boolean).map((role) => String(role).toLowerCase()))
}

function isEmployeeProfile(profile = {}) {
  for (const role of rolesOf(profile)) {
    if (NON_EMPLOYEE_ROLES.has(role)) return false
  }
  return true
}

function isRegistrationComplete(profile, firebaseUser) {
  return Boolean(profile?.email && (profile.fullName || profile.name) && (profile.emailVerified === true || firebaseUser?.emailVerified === true) && (
    profile.passwordSetAt || firebaseUser?.providerData?.some((provider) => provider.providerId === 'password')
  ))
}

// Error mappers: turn Firebase errors into user-facing messages
function toEmailLoginError(error) {
  const code = error?.code
  if (INVALID_CREDENTIAL_CODES.has(code)) return createAuthError('Incorrect email or password.', code, error)
  if (code === 'auth/invalid-email') return createAuthError('Enter a valid email address.', code, error)
  if (code === 'auth/user-disabled') return createAuthError('This account has been disabled. Contact support.', code, error)
  if (code === 'auth/too-many-requests') return createAuthError('Too many login attempts. Try again later.', code, error)
  if (code === 'auth/network-request-failed') return createAuthError('No internet connection. Please try again.', code, error)
  if (SERVICE_ERROR_CODES.has(code) || code === 'auth/operation-not-allowed') {
    return createAuthError('Unable to sign in right now. Please try again.', code, error)
  }
  return createAuthError(errorMessage(error, 'Login failed. Please try again.'), code, error)
}

function toEmployeeIdLoginError(error) {
  const code = error?.code
  if (code === 'functions/invalid-argument') return createAuthError(INVALID_EMPLOYEE_ID_MESSAGE, code, error)
  if (code === 'functions/failed-precondition') return createAuthError('Employee login is not configured. Contact support.', code, error)
  if (code === 'functions/resource-exhausted' || code === 'auth/too-many-requests') {
    return createAuthError('Too many login attempts. Try again later.', code, error)
  }
  if (UNREACHABLE_CODES.has(code) || code === 'auth/network-request-failed') {
    return createAuthError('Unable to reach Sherize. Check your internet and try again.', code, error)
  }
  if (SERVICE_ERROR_CODES.has(code)) {
    return createAuthError('Employee login service is temporarily unavailable. Please try again.', code, error)
  }
  if (code === 'functions/unauthenticated' || String(code || '').startsWith('auth/')) {
    return createAuthError(BAD_EMPLOYEE_CREDENTIALS_MESSAGE, code, error)
  }
  if (/incorrect|invalid-credential|user-not-found/i.test(error?.message || '')) {
    return createAuthError(BAD_EMPLOYEE_CREDENTIALS_MESSAGE, code, error)
  }
  return error
}

function toPhoneSendError(error) {
  const code = error?.code
  if (RECAPTCHA_FAILURE_CODES.has(code)) {
    return createAuthError(
      'Phone verification could not validate this website. Try again. If it continues, the website domain may need to be added to Firebase Authentication authorized domains.',
      code,
      error,
    )
  }
  if (code === 'auth/invalid-phone-number') return createAuthError('Enter a valid 10-digit Indian mobile number.', code, error)
  if (code === 'auth/too-many-requests' || code === 'auth/quota-exceeded') {
    return createAuthError('Too many OTP requests. Wait a few minutes and try again.', code, error)
  }
  if (code === 'auth/network-request-failed') return createAuthError('Network error. Check your connection and try again.', code, error)
  if (code === 'auth/operation-not-allowed') return createAuthError('Phone sign-in is not enabled for this Firebase project.', code, error)
  if (SERVICE_ERROR_CODES.has(code)) return createAuthError('Could not send OTP right now. Please try again.', code, error)
  return error
}

function toOtpConfirmError(error) {
  const code = error?.code
  if (OTP_EXPIRED_CODES.has(code)) return createAuthError('This OTP has expired. Request a new code and try again.', code, error)
  if (code === 'auth/invalid-verification-code') return createAuthError('Incorrect OTP. Enter the latest code from your SMS.', code, error)
  if (code === 'auth/too-many-requests' || code === 'functions/resource-exhausted') {
    return createAuthError('Too many OTP attempts. Wait a few minutes and try again.', code, error)
  }
  if (code === 'auth/network-request-failed' || UNREACHABLE_CODES.has(code)) {
    return createAuthError('Network error. Check your connection and try again.', code, error)
  }
  if (SERVICE_ERROR_CODES.has(code)) {
    return createAuthError('Could not verify OTP right now. Please try again.', code, error)
  }
  return error
}

// Moves a legacy in-profile login entry into the employee_login_history collection
function legacySessionRecord(uid, index, legacySession, employeeProfile) {
  const sessionId = typeof legacySession.sessionId === 'string' && legacySession.sessionId
    ? legacySession.sessionId
    : `legacy-${uid}-${index}`
  return {
    sessionId,
    data: {
      userId: uid,
      sessionId,
      employeeId: String(legacySession.employeeId || employeeProfile.workerId || employeeProfile.employeeId || ''),
      employeeName: employeeNameOf(employeeProfile),
      loginMethod: LOGIN_METHODS.has(legacySession.loginMethod) ? legacySession.loginMethod : 'unknown',
      loginAt: legacySession.loginAt,
      logoutAt: legacySession.logoutAt || null,
      ...(typeof legacySession.placeName === 'string' ? { placeName: legacySession.placeName } : {}),
      migratedFromProfile: true,
    },
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [credentialLoginPending, setCredentialLoginPending] = useState(false)
  const [restoreError, setRestoreError] = useState('')
  const confirmationRef = useRef(null)
  const recaptchaRef = useRef(null)
  const activeLoginSessionRef = useRef(null)

  const clearPhoneRecaptcha = useCallback(() => {
    if (recaptchaRef.current) {
      recaptchaRef.current.clear()
      recaptchaRef.current = null
    }
    // clear() leaves the verifier's iframe behind; this container holds only
    // Firebase's widget, so empty it before the next render.
    document.getElementById(RECAPTCHA_CONTAINER_ID)?.replaceChildren()
  }, [])

  // The login page can unmount mid phone flow; do not leave a verifier attached
  useEffect(() => () => {
    confirmationRef.current = null
    clearPhoneRecaptcha()
  }, [clearPhoneRecaptcha])

  const loadProfile = useCallback(async (firebaseUser) => {
    const snapshot = await getDoc(doc(db, 'users', firebaseUser.uid))
    if (!snapshot.exists()) throw new Error(PROFILE_UNAVAILABLE_MESSAGE)
    const nextProfile = { uid: firebaseUser.uid, ...snapshot.data() }
    if (!isEmployeeProfile(nextProfile)) {
      await signOut(auth)
      throw new Error(EMPLOYEES_ONLY_MESSAGE)
    }
    setProfile(nextProfile)
    return nextProfile
  }, [])

  const recordLogin = useCallback(async (firebaseUser, loginMethod, placeName = '', employeeProfile = {}) => {
    const uid = firebaseUser.uid
    const userReference = doc(db, 'users', uid)
    const sessionReference = doc(collection(db, 'employee_login_history'))
    const sessionId = sessionReference.id
    const sessionKey = sessionKeyFor(uid)
    sessionStorage.setItem(sessionKey, sessionId)
    activeLoginSessionRef.current = { uid, sessionId }

    try {
      const batch = writeBatch(db)
      const legacyHistory = Array.isArray(employeeProfile.loginHistory) ? employeeProfile.loginHistory : []
      legacyHistory.forEach((legacySession, index) => {
        if (!legacySession.loginAt?.toDate) return
        const record = legacySessionRecord(uid, index, legacySession, employeeProfile)
        batch.set(doc(db, 'employee_login_history', record.sessionId), record.data)
      })

      batch.set(sessionReference, {
        userId: uid,
        sessionId,
        employeeId: String(employeeProfile.workerId || employeeProfile.employeeId || ''),
        employeeName: employeeNameOf(employeeProfile),
        loginMethod,
        loginAt: serverTimestamp(),
        logoutAt: null,
        ...(placeName ? { placeName } : {}),
      })
      batch.update(userReference, {
        loginHistory: deleteField(),
        lastLoginAt: deleteField(),
        lastLogoutAt: deleteField(),
        lastLoginMethod: deleteField(),
      })
      await batch.commit()
    } catch (error) {
      sessionStorage.removeItem(sessionKey)
      activeLoginSessionRef.current = null
      throw error
    }
  }, [])

  const recordLogout = useCallback(async (firebaseUser) => {
    const uid = firebaseUser.uid
    const sessionKey = sessionKeyFor(uid)
    const sessionId = activeLoginSessionRef.current?.uid === uid
      ? activeLoginSessionRef.current.sessionId
      : sessionStorage.getItem(sessionKey)
    if (sessionId) {
      await updateDoc(doc(db, 'employee_login_history', sessionId), { logoutAt: serverTimestamp() })
    }

    sessionStorage.removeItem(sessionKey)
    if (activeLoginSessionRef.current?.uid === uid) activeLoginSessionRef.current = null
  }, [])

  useEffect(() => onAuthStateChanged(auth, async (firebaseUser) => {
    setLoading(true)
    setRestoreError('')
    setUser(firebaseUser)
    if (!firebaseUser) {
      setProfile(null)
      setLoading(false)
      return
    }
    try {
      await loadProfile(firebaseUser)
    } catch (error) {
      setProfile(null)
      setRestoreError(errorMessage(error, 'Unable to restore your employee workspace.'))
    } finally {
      setLoading(false)
    }
  }), [loadProfile])

  // Keep server-reviewed fields (KYC, onboarding, role, account status) current
  useEffect(() => {
    if (!user) return undefined
    return onSnapshot(doc(db, 'users', user.uid), async (snapshot) => {
      if (!snapshot.exists()) {
        setProfile(null)
        setRestoreError(PROFILE_UNAVAILABLE_MESSAGE)
        return
      }
      const nextProfile = { uid: user.uid, ...snapshot.data() }
      if (!isEmployeeProfile(nextProfile)) {
        setProfile(null)
        setRestoreError(EMPLOYEES_ONLY_MESSAGE)
        await signOut(auth)
        return
      }
      setProfile(nextProfile)
      setRestoreError('')
    }, (error) => setRestoreError(errorMessage(error, 'Unable to refresh your employee profile.')))
  }, [user])

  const loginWithEmail = useCallback(async (email, password, loginMethod = 'email') => {
    setCredentialLoginPending(true)
    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password)
      const employeeProfile = await loadProfile(credential.user)
      if (employeeProfile.onboardingStatus !== 'applicant') {
        // Audit storage must not delay or invalidate authentication
        void recordLogin(credential.user, loginMethod, '', employeeProfile).catch(() => {})
      }
    } catch (error) {
      throw toEmailLoginError(error)
    } finally {
      setCredentialLoginPending(false)
    }
  }, [loadProfile, recordLogin])

  const completePasswordRegistration = useCallback(async (name, password) => {
    const firebaseUser = auth.currentUser
    if (!firebaseUser) throw new Error('Your session has expired. Please verify your phone number again.')
    const snapshot = await getDoc(doc(db, 'users', firebaseUser.uid))
    const currentProfile = snapshot.exists() ? snapshot.data() : null
    if (!currentProfile || !isEmployeeProfile(currentProfile)) {
      await signOut(auth)
      throw new Error(EMPLOYEES_ONLY_MESSAGE)
    }
    if (!currentProfile.email || currentProfile.emailVerified !== true) {
      throw new Error('Verify your email address before setting a password.')
    }
    try {
      await updatePassword(firebaseUser, password)
    } catch (error) {
      if (error?.code === 'auth/requires-recent-login') {
        throw new Error('Your session expired. Sign in with your phone again to finish setup.')
      }
      throw new Error(errorMessage(error, 'Could not set your password. Please try again.'))
    }
    const trimmedName = name.trim()
    await setDoc(doc(db, 'users', firebaseUser.uid), {
      fullName: trimmedName,
      name: trimmedName,
      passwordSetAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }, { merge: true })
    await loadProfile(firebaseUser)
  }, [loadProfile])

  const loginWithEmployeeId = useCallback(async (employeeId, password) => {
    setCredentialLoginPending(true)
    try {
      const normalizedId = employeeId.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (!/^SHR(?:\d{4}|\d{6})$/.test(normalizedId)) throw new Error(INVALID_EMPLOYEE_ID_MESSAGE)
      const response = await callExistingFunction('resolveEmployeeLogin', {
        employeeId: employeeId.trim(),
        password,
      })
      const customToken = String(response.data?.customToken || '')
      if (!customToken) throw new Error(BAD_EMPLOYEE_CREDENTIALS_MESSAGE)
      const credential = await signInWithCustomToken(auth, customToken)
      const employeeProfile = await loadProfile(credential.user)
      if (employeeProfile.onboardingStatus !== 'applicant') {
        // Audit storage must not delay or invalidate authentication
        void recordLogin(credential.user, 'employee_id', '', employeeProfile).catch(() => {})
      }
    } catch (error) {
      throw toEmployeeIdLoginError(error)
    } finally {
      setCredentialLoginPending(false)
    }
  }, [loadProfile, recordLogin])

  const sendPhoneOtp = useCallback(async (phone) => {
    confirmationRef.current = null
    try {
      // Reuse the verifier across sends; recreating it can leave a stale challenge token on resend
      if (!recaptchaRef.current) {
        recaptchaRef.current = new RecaptchaVerifier(auth, RECAPTCHA_CONTAINER_ID, { size: 'invisible' })
      }
      const verifier = recaptchaRef.current
      await verifier.render()
      confirmationRef.current = await signInWithPhoneNumber(auth, phone.trim(), verifier)
    } catch (error) {
      confirmationRef.current = null
      // Firebase consumes the verifier response even on failure; discard it so the next send is fresh
      clearPhoneRecaptcha()
      throw toPhoneSendError(error)
    }
  }, [clearPhoneRecaptcha])

  const confirmPhoneOtp = useCallback(async (otp) => {
    if (!confirmationRef.current) throw createAuthError('OTP session expired. Request a new code.', 'auth/session-expired')
    let credential
    try {
      credential = await confirmationRef.current.confirm(otp.trim())
    } catch (error) {
      if (OTP_EXPIRED_CODES.has(error?.code)) confirmationRef.current = null
      throw toOtpConfirmError(error)
    }
    confirmationRef.current = null
    clearPhoneRecaptcha()

    try {
      await callExistingFunction('ensureEmployeeId')
    } catch (error) {
      if (error?.code === 'functions/resource-exhausted') {
        throw createAuthError('Too many attempts. Try again later.', error.code, error)
      }
      if (UNREACHABLE_CODES.has(error?.code)) {
        throw createAuthError('Unable to reach Sherize. Check your internet and try again.', error.code, error)
      }
      throw createAuthError('Unable to complete mobile verification right now. Please try again.', error?.code, error)
    }
    const userReference = doc(db, 'users', credential.user.uid)
    const existing = await getDoc(userReference)
    const existingData = existing.data()
    await setDoc(userReference, {
      uid: credential.user.uid,
      phoneNumber: credential.user.phoneNumber || '',
      phoneVerified: true,
      phoneVerifiedAt: serverTimestamp(),
      role: existingData?.role || 'worker',
      ...(!existing.exists() ? { createdAt: serverTimestamp() } : {}),
    }, { merge: true })

    const nextProfile = await loadProfile(credential.user)
    try {
      await recordLogin(credential.user, 'phone_otp', '', nextProfile)
    } catch (error) {
      try {
        await signOut(auth)
      } catch (signOutError) {
        throw new Error(
          `Could not save the sign-in record. ${errorMessage(signOutError, 'Your session could not be closed; please sign out manually.')}`,
          { cause: signOutError },
        )
      }
      throw new Error('Could not save the sign-in record. Please try again.', { cause: error })
    }
    return { profile: nextProfile, needsRegistration: !isRegistrationComplete(nextProfile, credential.user) }
  }, [clearPhoneRecaptcha, loadProfile, recordLogin])

  const resetPhoneOtp = useCallback(() => {
    confirmationRef.current = null
    clearPhoneRecaptcha()
  }, [clearPhoneRecaptcha])

  const logout = useCallback(async () => {
    resetPhoneOtp()
    const firebaseUser = auth.currentUser
    if (firebaseUser) await recordLogout(firebaseUser)
    await signOut(auth)
  }, [recordLogout, resetPhoneOtp])

  const refreshProfile = useCallback(
    () => (auth.currentUser ? loadProfile(auth.currentUser) : Promise.resolve(null)),
    [loadProfile],
  )

  // Memoized so consumers re-render only when something they read actually changes
  const value = useMemo(() => ({
    user,
    profile,
    registrationComplete: isRegistrationComplete(profile, user),
    loading,
    credentialLoginPending,
    restoreError,
    loginWithEmail,
    loginWithEmployeeId,
    completePasswordRegistration,
    sendPhoneOtp,
    confirmPhoneOtp,
    resetPhoneOtp,
    logout,
    refreshProfile,
  }), [
    user, profile, loading, credentialLoginPending, restoreError,
    loginWithEmail, loginWithEmployeeId, completePasswordRegistration,
    sendPhoneOtp, confirmPhoneOtp, resetPhoneOtp, logout, refreshProfile,
  ])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
