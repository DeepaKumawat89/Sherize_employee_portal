import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  RecaptchaVerifier,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signOut,
  updatePassword,
} from 'firebase/auth'
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore'
import { auth, db } from '../services/firebase'
import { callExistingFunction } from '../services/employee'
import { errorMessage } from '../shared/utils/format'

const AuthContext = createContext(null)
const NON_EMPLOYEE_ROLES = new Set(['admin', 'super_admin', 'task_review_admin', 'kyc_admin', 'payment_admin', 'support_admin', 'developer', 'team_leader', 'team_lead', 'client'])

function rolesOf(profile = {}) {
  return new Set([profile.role, ...(Array.isArray(profile.roles) ? profile.roles : [])].filter(Boolean).map((role) => String(role).toLowerCase()))
}

function isEmployeeProfile(profile = {}) {
  const roles = rolesOf(profile)
  return ![...roles].some((role) => NON_EMPLOYEE_ROLES.has(role))
}

function isRegistrationComplete(profile, firebaseUser) {
  return Boolean(profile?.email && (profile.fullName || profile.name) && (profile.emailVerified === true || firebaseUser?.emailVerified === true) && (
    profile.passwordSetAt || firebaseUser?.providerData?.some((provider) => provider.providerId === 'password')
  ))
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [restoreError, setRestoreError] = useState('')
  const confirmationRef = useRef(null)
  const recaptchaRef = useRef(null)

  const clearPhoneRecaptcha = () => {
    if (recaptchaRef.current) {
      recaptchaRef.current.clear()
      recaptchaRef.current = null
    }
    // The modular SDK intentionally leaves invisible verifier containers
    // untouched when clear() is called. This dedicated container holds only
    // Firebase's widget, so remove its old iframe before the next render.
    document.getElementById('employee-recaptcha')?.replaceChildren()
  }

  // The login page can be unmounted while a phone flow is active (for
  // example, after navigation or an auth restore). Do not leave a verifier
  // instance or its iframe attached to the old page.
  useEffect(() => () => {
    confirmationRef.current = null
    recaptchaRef.current?.clear()
    recaptchaRef.current = null
    document.getElementById('employee-recaptcha')?.replaceChildren()
  }, [])

  const loadProfile = useCallback(async (firebaseUser) => {
    const snapshot = await getDoc(doc(db, 'users', firebaseUser.uid))
    if (!snapshot.exists()) throw new Error('Your employee profile is unavailable. Contact support.')
    const nextProfile = { uid: firebaseUser.uid, ...snapshot.data() }
    if (!isEmployeeProfile(nextProfile)) {
      await signOut(auth)
      throw new Error('This portal is available to employees only.')
    }
    setProfile(nextProfile)
    return nextProfile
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

  // Keep server-reviewed employee fields (KYC, onboarding, role and account
  // status) current just like SherizeApp's profile streams.
  useEffect(() => {
    if (!user) return undefined
    return onSnapshot(doc(db, 'users', user.uid), async (snapshot) => {
      if (!snapshot.exists()) {
        setProfile(null)
        setRestoreError('Your employee profile is unavailable. Contact support.')
        return
      }
      const nextProfile = { uid: user.uid, ...snapshot.data() }
      if (!isEmployeeProfile(nextProfile)) {
        setProfile(null)
        setRestoreError('This portal is available to employees only.')
        await signOut(auth)
        return
      }
      setProfile(nextProfile)
      setRestoreError('')
    }, (error) => setRestoreError(errorMessage(error, 'Unable to refresh your employee profile.')))
  }, [user])

  const loginWithEmail = async (email, password) => {
    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password)
      await loadProfile(credential.user)
    } catch (error) {
      const code = error?.code
      if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(code)) throw new Error('Incorrect email or password.')
      if (code === 'auth/user-disabled') throw new Error('This account has been disabled. Contact support.')
      throw new Error(errorMessage(error, 'Login failed. Please try again.'))
    }
  }

  const completePasswordRegistration = async (name, password) => {
    const firebaseUser = auth.currentUser
    if (!firebaseUser) throw new Error('Your session has expired. Please verify your phone number again.')
    const snapshot = await getDoc(doc(db, 'users', firebaseUser.uid))
    const currentProfile = snapshot.exists() ? snapshot.data() : null
    if (!currentProfile || !isEmployeeProfile(currentProfile)) {
      await signOut(auth)
      throw new Error('This portal is available to employees only.')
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
    await setDoc(doc(db, 'users', firebaseUser.uid), {
      fullName: name.trim(),
      name: name.trim(),
      passwordSetAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }, { merge: true })
    await loadProfile(firebaseUser)
  }

  const loginWithEmployeeId = async (employeeId, password) => {
    try {
      const normalizedId = employeeId.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (!/^SHR(?:\d{4}|\d{6})$/.test(normalizedId)) throw new Error('Enter a valid Employee ID (for example, SHR-9855).')
      const response = await callExistingFunction('resolveEmployeeLogin', { employeeId: employeeId.trim() })
      const loginEmail = String(response.data?.loginEmail || `${normalizedId.toLowerCase()}@sherize.app`).trim().toLowerCase()
      await loginWithEmail(loginEmail, password)
    } catch (error) {
      if (error?.code === 'functions/invalid-argument') throw new Error('Enter a valid Employee ID (for example, SHR-9855).')
      if (/incorrect|invalid-credential|user-not-found/i.test(error?.message || '')) throw new Error('Employee ID or password is incorrect.')
      throw error
    }
  }

  const sendPhoneOtp = async (phone) => {
    confirmationRef.current = null
    try {
      // Reuse the verifier across sends, as the working Flutter Web flow does.
      // Recreating it before every request can leave Firebase with a stale
      // challenge token, especially on resend.
      if (!recaptchaRef.current) {
        recaptchaRef.current = new RecaptchaVerifier(auth, 'employee-recaptcha', { size: 'invisible' })
      }
      const verifier = recaptchaRef.current
      await verifier.render()
      confirmationRef.current = await signInWithPhoneNumber(auth, phone.trim(), verifier)
    } catch (error) {
      confirmationRef.current = null
      // Firebase consumes verifier responses even when the SMS request fails.
      // Discard it so the next click always renders and submits a fresh token.
      clearPhoneRecaptcha()
      if (['auth/invalid-app-credential', 'auth/captcha-check-failed', 'auth/app-not-authorized'].includes(error?.code)) {
        throw new Error('Phone verification could not validate this website. Try again. If it continues, the website domain may need to be added to Firebase Authentication authorized domains.')
      }
      if (error?.code === 'auth/invalid-phone-number') throw new Error('Enter a valid phone number with country code.')
      if (error?.code === 'auth/too-many-requests') throw new Error('Too many OTP requests. Wait a few minutes and try again.')
      if (error?.code === 'auth/network-request-failed') throw new Error('Network error. Check your connection and try again.')
      if (error?.code === 'auth/operation-not-allowed') throw new Error('Phone sign-in is not enabled for this Firebase project.')
      throw error
    }
  }

  const confirmPhoneOtp = async (otp) => {
    if (!confirmationRef.current) throw new Error('OTP session expired. Request a new code.')
    let credential
    try {
      credential = await confirmationRef.current.confirm(otp.trim())
    } catch (error) {
      if (['auth/code-expired', 'auth/session-expired', 'auth/invalid-verification-id'].includes(error?.code)) {
        confirmationRef.current = null
        throw new Error('This OTP has expired. Request a new code and try again.')
      }
      if (error?.code === 'auth/invalid-verification-code') throw new Error('Incorrect OTP. Enter the latest code from your SMS.')
      throw error
    }
    confirmationRef.current = null
    clearPhoneRecaptcha()
    const userReference = doc(db, 'users', credential.user.uid)
    const existing = await getDoc(userReference)
    const workerId = existing.data()?.workerId || `SHR-${Math.floor(1000 + Math.random() * 9000)}`
    await setDoc(userReference, {
      uid: credential.user.uid,
      phoneNumber: credential.user.phoneNumber || '',
      phoneVerified: true,
      phoneVerifiedAt: serverTimestamp(),
      role: existing.data()?.role || 'worker',
      workerId,
      ...(!existing.exists() ? { createdAt: serverTimestamp() } : {}),
    }, { merge: true })
    const nextProfile = await loadProfile(credential.user)
    return { profile: nextProfile, needsRegistration: !isRegistrationComplete(nextProfile, credential.user) }
  }

  const resetPhoneOtp = () => {
    confirmationRef.current = null
    clearPhoneRecaptcha()
  }

  const logout = () => {
    resetPhoneOtp()
    return signOut(auth)
  }
  const refreshProfile = () => auth.currentUser ? loadProfile(auth.currentUser) : Promise.resolve(null)

  const value = {
    user,
    profile,
    registrationComplete: isRegistrationComplete(profile, user),
    loading,
    restoreError,
    loginWithEmail,
    loginWithEmployeeId,
    completePasswordRegistration,
    sendPhoneOtp,
    confirmPhoneOtp,
    resetPhoneOtp,
    logout,
    refreshProfile,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
