import {
  doc,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { auth, db, functions } from './firebase'
import { reverseGeocodeCoordinates } from './geocoding'

const SESSION_EXPIRED = 'Your session has expired. Please sign in again.'
const APPROVED_KYC = ['approved', 'verified']

const IS_EMULATOR = import.meta.env.DEV && import.meta.env.VITE_USE_EMULATOR === 'true'
const FUNCTIONS_BASE_URL = IS_EMULATOR
  ? `http://127.0.0.1:5001/${import.meta.env.VITE_FIREBASE_PROJECT_ID}/us-central1`
  : 'https://us-central1-sherize-bpo.cloudfunctions.net'

export const callExistingFunction = (name, payload = {}) => httpsCallable(functions, name)(payload)

async function postAuthorized(url, payload) {
  const user = auth.currentUser
  if (!user) throw new Error(SESSION_EXPIRED)
  const token = await user.getIdToken()
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  })
  const body = await response.json().catch(() => ({}))
  return { response, body }
}

export async function callEmployeeApi(path, payload) {
  const { response, body } = await postAuthorized(`${FUNCTIONS_BASE_URL}/api/${path.replace(/^\//, '')}`, payload)
  if (!response.ok) throw new Error(body.error || body.message || 'The request could not be completed.')
  return body
}

// SherizeApp intentionally verifies email OTPs through the callable's HTTP
// endpoint. The function can revoke the current token after changing the Auth
// email, so the client must not force-refresh or reload the Firebase user.
export async function verifyExistingEmailOtp(otp, email) {
  const { response, body } = await postAuthorized(`${FUNCTIONS_BASE_URL}/verifyEmailOtp`, { data: { otp, email } })
  if (!response.ok) throw new Error(body.error?.message || body.error || 'Verification failed.')
  return body.result || body.data || body
}

export function todayKey(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

function geolocationErrorMessage(error) {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return 'Location permission is required to start your workday. Allow location access in your browser and try again.'
    case error.POSITION_UNAVAILABLE:
      return 'Your current location is unavailable. Check your device location services and try again.'
    case error.TIMEOUT:
      return 'The location request timed out. Enable device location services and try again.'
    default:
      return 'Could not get your current location. Check your browser settings and try again.'
  }
}

function getCurrentPosition() {
  if (!navigator.geolocation) {
    return Promise.reject(new Error('This browser does not support location access. Use a supported browser to start your workday.'))
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => {
        if (![coords.latitude, coords.longitude, coords.accuracy].every(Number.isFinite)) {
          reject(new Error('Your device returned an invalid location. Check location services and try again.'))
          return
        }
        resolve({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
          capturedAt: Timestamp.fromMillis(Number.isFinite(timestamp) ? timestamp : Date.now()),
        })
      },
      (error) => reject(new Error(geolocationErrorMessage(error))),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
    )
  })
}

// Closes the last segment (must be open and of the expected kind); returns its start time.
function closeOpenSegment(segments, now, expectedBreak) {
  const index = segments.length - 1
  const current = segments[index]
  if (!current || current.end || (current.type === 'break') !== expectedBreak) {
    throw new Error('The current work session is inconsistent.')
  }
  segments[index] = { ...current, end: Timestamp.fromDate(now) }
  return current.start?.toDate?.() || now
}

const secondsBetween = (start, end) => Math.floor((end - start) / 1000)

const breakEndEvent = (at, now, started) => ({
  type: 'break_end',
  at,
  durationSeconds: secondsBetween(started, now),
})

// Each transition mutates segments/events in place and returns the status fields to persist.
const TRANSITIONS = {
  start_day: ({ raw, status, segments, events, at, location }) => {
    if (status !== 'idle' || raw.startedAt) throw new Error('This work day has already started.')
    segments.push({ type: 'work', start: at, end: null })
    events.push({ type: 'start_day', at, location })
    return { status: 'active', startedAt: at }
  },

  start_break: ({ status, segments, events, at, now }) => {
    if (status !== 'active') throw new Error('A break can only start while working.')
    closeOpenSegment(segments, now, false)
    segments.push({ type: 'break', start: at, end: null })
    events.push({ type: 'break_start', at })
    return { status: 'on_break' }
  },

  resume_work: ({ status, segments, events, at, now }) => {
    if (status !== 'on_break') throw new Error('Work can only resume from an active break.')
    const started = closeOpenSegment(segments, now, true)
    events.push(breakEndEvent(at, now, started))
    segments.push({ type: 'work', start: at, end: null })
    return { status: 'active' }
  },

  end_day: ({ status, segments, events, at, now }) => {
    if (status !== 'active' && status !== 'on_break') throw new Error('This work day has already ended.')
    const onBreak = status === 'on_break'
    const started = closeOpenSegment(segments, now, onBreak)
    if (onBreak) events.push(breakEndEvent(at, now, started))
    events.push({ type: 'end_day', at })
    return { status: 'ended', endedAt: at }
  },
}

function sumSegmentSeconds(segments) {
  const totals = { work: 0, break: 0 }
  for (const segment of segments) {
    if (!segment.end || !(segment.type in totals)) continue
    totals[segment.type] += Math.max(0, secondsBetween(segment.start.toDate(), segment.end.toDate()))
  }
  return totals
}

async function assertKycApproved(transaction, uid) {
  const userSnapshot = await transaction.get(doc(db, 'users', uid))
  if (!userSnapshot.exists()) throw new Error('Your employee profile is unavailable. Contact support.')
  const userData = userSnapshot.data()
  const kycStatus = String(userData.kycStatus || userData.kyc_status || '').trim().toLowerCase()
  if (!APPROVED_KYC.includes(kycStatus)) throw new Error('KYC approval is required to start work.')
}

export async function transitionWorkSession(uid, action) {
  const firebaseUser = auth.currentUser
  if (!firebaseUser || firebaseUser.uid !== uid) throw new Error(SESSION_EXPIRED)

  const transition = TRANSITIONS[action]
  if (!transition) throw new Error('Unknown work-session action.')

  // Resolve location before opening the transaction so it is not held open during network calls.
  let location = null
  if (action === 'start_day') {
    const coordinates = await getCurrentPosition()
    const address = await reverseGeocodeCoordinates(coordinates)
    location = { ...coordinates, ...address }
  }

  const now = new Date()
  const at = Timestamp.fromDate(now)
  const date = todayKey(now)
  const reference = doc(db, 'work_sessions', `${uid}_${date}`)

  await runTransaction(db, async (transaction) => {
    const [snapshot] = await Promise.all([
      transaction.get(reference),
      action === 'start_day' ? assertKycApproved(transaction, uid) : null,
    ])

    const raw = snapshot.data() || {}
    const segments = Array.isArray(raw.segments) ? raw.segments.map((item) => ({ ...item })) : []
    const events = Array.isArray(raw.events) ? raw.events.map((item) => ({ ...item })) : []

    const update = transition({
      raw,
      status: raw.status || 'idle',
      segments,
      events,
      at,
      now,
      location,
    })

    const totals = sumSegmentSeconds(segments)
    transaction.set(reference, {
      userId: uid,
      date,
      segments,
      events,
      totalWorkedSeconds: totals.work,
      totalBreakSeconds: totals.break,
      lastEventAt: at,
      updatedAt: serverTimestamp(),
      ...(!snapshot.exists() || !raw.createdAt ? { createdAt: serverTimestamp() } : {}),
      ...update,
    }, { merge: true })
  })
}
