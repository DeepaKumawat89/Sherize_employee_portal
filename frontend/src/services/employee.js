import { doc, runTransaction, serverTimestamp, Timestamp } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { auth, db, functions } from './firebase'
import { reverseGeocodeCoordinates } from './geocoding'

const SESSION_EXPIRED = 'Your session has expired. Please sign in again.'
const KYC_APPROVED = new Set(['approved', 'verified'])

const USE_EMULATOR = import.meta.env.DEV && import.meta.env.VITE_USE_EMULATOR === 'true'
const FUNCTIONS_BASE_URL = USE_EMULATOR
  ? `http://127.0.0.1:5001/${import.meta.env.VITE_FIREBASE_PROJECT_ID}/us-central1`
  : 'https://us-central1-sherize-bpo.cloudfunctions.net'

/* ----------------------------- HTTP helpers ----------------------------- */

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

export const callExistingFunction = (name, payload = {}) => httpsCallable(functions, name)(payload)

export async function callEmployeeApi(path, payload) {
  const { response, body } = await postAuthorized(`${FUNCTIONS_BASE_URL}/api/${path.replace(/^\//, '')}`, payload)
  if (!response.ok) throw new Error(body.error || body.message || 'The request could not be completed.')
  return body
}

// The callable is hit over HTTP on purpose: it may revoke the current token after
// changing the Auth email, so the client must not force-refresh or reload the user.
export async function verifyExistingEmailOtp({ otp, email, fullName, password }) {
  const { response, body } = await postAuthorized(`${FUNCTIONS_BASE_URL}/verifyEmailOtp`, {
    data: { otp, email, fullName, password },
  })
  if (!response.ok) throw new Error(body.error?.message || body.error || 'Verification failed.')
  return body.result || body.data || body
}

/* ------------------------------- Utilities ------------------------------ */

const pad = (value) => String(value).padStart(2, '0')

export const todayKey = (date = new Date()) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

const GEO_ERRORS = {
  1: 'Location permission is required to start your workday. Allow location access in your browser and try again.',
  2: 'Your current location is unavailable. Check your device location services and try again.',
  3: 'The location request timed out. Enable device location services and try again.',
}

function getCurrentPosition() {
  if (!navigator.geolocation) {
    return Promise.reject(new Error('This browser does not support location access. Use a supported browser to start your workday.'))
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => {
        const { latitude, longitude, accuracy } = coords
        if (![latitude, longitude, accuracy].every(Number.isFinite)) {
          reject(new Error('Your device returned an invalid location. Check location services and try again.'))
          return
        }
        resolve({
          latitude,
          longitude,
          accuracy,
          capturedAt: Timestamp.fromMillis(Number.isFinite(timestamp) ? timestamp : Date.now()),
        })
      },
      (error) => reject(new Error(GEO_ERRORS[error.code] || 'Could not get your current location. Check your browser settings and try again.')),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
    )
  })
}

/* --------------------------- Work-session logic -------------------------- */

const elapsedSeconds = (from, to) => Math.floor((to - from) / 1000)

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

function sumSegmentSeconds(segments) {
  const totals = { work: 0, break: 0 }
  for (const { type, start, end } of segments) {
    if (end && type in totals) totals[type] += Math.max(0, elapsedSeconds(start.toDate(), end.toDate()))
  }
  return totals
}

// Each transition mutates `segments`/`events` and returns the fields to merge into the session.
const TRANSITIONS = {
  start_day({ raw, status, segments, events, at, location }) {
    if (status !== 'idle' || raw.startedAt) throw new Error('This work day has already started.')
    segments.push({ type: 'work', start: at, end: null })
    events.push({ type: 'start_day', at, location })
    return { status: 'active', startedAt: at }
  },

  start_break({ status, segments, events, at, now }) {
    if (status !== 'active') throw new Error('A break can only start while working.')
    closeOpenSegment(segments, now, false)
    segments.push({ type: 'break', start: at, end: null })
    events.push({ type: 'break_start', at })
    return { status: 'on_break' }
  },

  resume_work({ status, segments, events, at, now }) {
    if (status !== 'on_break') throw new Error('Work can only resume from an active break.')
    const started = closeOpenSegment(segments, now, true)
    events.push({ type: 'break_end', at, durationSeconds: elapsedSeconds(started, now) })
    segments.push({ type: 'work', start: at, end: null })
    return { status: 'active' }
  },

  end_day({ status, segments, events, at, now }) {
    if (status !== 'active' && status !== 'on_break') throw new Error('This work day has already ended.')
    const onBreak = status === 'on_break'
    const started = closeOpenSegment(segments, now, onBreak)
    if (onBreak) events.push({ type: 'break_end', at, durationSeconds: elapsedSeconds(started, now) })
    events.push({ type: 'end_day', at })
    return { status: 'ended', endedAt: at }
  },
}

async function assertKycApproved(transaction, uid) {
  const userSnapshot = await transaction.get(doc(db, 'users', uid))
  if (!userSnapshot.exists()) throw new Error('Your employee profile is unavailable. Contact support.')
  const { kycStatus, kyc_status: legacyKycStatus } = userSnapshot.data()
  const status = String(kycStatus || legacyKycStatus || '').trim().toLowerCase()
  if (!KYC_APPROVED.has(status)) throw new Error('KYC approval is required to start work.')
}

export async function transitionWorkSession(uid, action) {
  if (auth.currentUser?.uid !== uid) throw new Error(SESSION_EXPIRED)

  const transition = TRANSITIONS[action]
  if (!transition) throw new Error('Unknown work-session action.')

  const now = new Date()
  const at = Timestamp.fromDate(now)
  const date = todayKey(now)
  const reference = doc(db, 'work_sessions', `${uid}_${date}`)

  let location = null
  if (action === 'start_day') {
    const coordinates = await getCurrentPosition()
    const placeName = await reverseGeocodeCoordinates(coordinates)
    location = { ...coordinates, placeName }
  }

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference)
    if (action === 'start_day') await assertKycApproved(transaction, uid)

    const raw = snapshot.data() || {}
    const segments = Array.isArray(raw.segments) ? [...raw.segments] : []
    const events = Array.isArray(raw.events) ? [...raw.events] : []

    const update = transition({ raw, status: raw.status || 'idle', segments, events, at, now, location })
    const totals = sumSegmentSeconds(segments)

    transaction.set(
      reference,
      {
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
      },
      { merge: true },
    )
  })
}

export async function resolveAndStoreCheckInAddress(uid, date, coordinates) {
  if (auth.currentUser?.uid !== uid) throw new Error(SESSION_EXPIRED)

  const latitude = Number(coordinates?.latitude)
  const longitude = Number(coordinates?.longitude)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error('The saved check-in coordinates are invalid.')
  }

  const placeName = await reverseGeocodeCoordinates({ latitude, longitude })
  const reference = doc(db, 'work_sessions', `${uid}_${date}`)

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference)
    if (!snapshot.exists()) return

    const events = Array.isArray(snapshot.data().events)
      ? snapshot.data().events.map((event) => ({ ...event }))
      : []
    const checkInIndex = events.findIndex((event) => event.type === 'start_day')
    if (checkInIndex < 0) return

    const event = events[checkInIndex]
    const location = event.location && typeof event.location === 'object' ? event.location : {}
    if (typeof location.placeName === 'string' && location.placeName.trim()) return

    events[checkInIndex] = {
      ...event,
      location: { ...location, latitude, longitude, placeName },
    }
    transaction.update(reference, { events, updatedAt: serverTimestamp() })
  })

  return placeName
}
