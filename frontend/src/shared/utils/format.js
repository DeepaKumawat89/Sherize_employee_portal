const NOT_RECORDED = 'Not recorded'
const APPROVED_KYC = new Set(['approved', 'verified'])
const DEFAULT_IMAGE_TYPES = ['image/jpeg', 'image/png']

const DATE_OPTIONS = { day: '2-digit', month: 'short', year: 'numeric' }

// Formatters are costly to construct, so the fixed ones are created once.
const dateFormatter = new Intl.DateTimeFormat('en-IN', DATE_OPTIONS)
const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', { ...DATE_OPTIONS, hour: '2-digit', minute: '2-digit' })
const moneyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
})

const isFilled = (value) => Boolean(value) && Boolean(String(value).trim())

export function dateValue(value) {
  if (!value) return null
  if (typeof value.toDate === 'function') return value.toDate()
  if (value instanceof Date) return value
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function formatDate(value, options = {}) {
  const date = dateValue(value)
  if (!date) return NOT_RECORDED
  const formatter = Object.keys(options).length
    ? new Intl.DateTimeFormat('en-IN', { ...DATE_OPTIONS, ...options })
    : dateFormatter
  return formatter.format(date)
}

export function formatDateTime(value) {
  const date = dateValue(value)
  return date ? dateTimeFormatter.format(date) : NOT_RECORDED
}

export const money = (value) => moneyFormatter.format(Number(value) || 0)

export function errorMessage(error, fallback = 'Something went wrong. Please try again.') {
  const message = error?.message || error?.details || ''
  return String(message).replace(/^Firebase:\s*/i, '').replace(/^\[[^\]]+\]\s*/, '') || fallback
}

export const normalizeStatus = (value, fallback = 'pending') => String(value || fallback).trim().toLowerCase()

export function profileMissing(profile = {}) {
  const bank = profile.bankDetails || {}
  const paymentReady = (bank.paymentMode || 'upi') === 'upi'
    ? isFilled(bank.upiId)
    : isFilled(bank.accountNumber) && isFilled(bank.ifscCode)

  return [
    ['Full name', profile.fullName || profile.name],
    ['Email', profile.email],
    ['Phone', profile.phone || profile.phoneNumber],
    ['Gender', profile.gender],
    ['Date of birth', profile.dateOfBirth],
    ['City', profile.city],
    ['Bank / UPI details', paymentReady],
  ]
    .filter(([, value]) => !isFilled(value))
    .map(([label]) => label)
}

export const isKycApproved = (profile = {}) =>
  APPROVED_KYC.has(normalizeStatus(profile.kycStatus || profile.kyc_status, 'unverified'))

export function imageFileError(file, maxBytes, allowedTypes = DEFAULT_IMAGE_TYPES) {
  if (!file) return ''
  if (!allowedTypes.includes(file.type)) return 'Choose a JPEG or PNG image.'
  if (file.size >= maxBytes) return `Image size must be less than ${Math.round(maxBytes / 1024 / 1024)} MB.`
  return ''
}