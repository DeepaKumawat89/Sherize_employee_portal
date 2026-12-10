import { deleteObject, ref, uploadBytesResumable } from 'firebase/storage'
import { storage } from './firebase'
import { callExistingFunction } from './employee'

export const MAX_RESUME_BYTES = 5 * 1024 * 1024 // 5 MB
export const ALLOWED_RESUME_EXTENSIONS = new Set(['pdf', 'doc', 'docx'])
export const RESUME_MIME_BY_EXTENSION = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
export const ALLOWED_RESUME_ACCEPT = '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_PATTERN = /^[6-9]\d{9}$/
const TRANSIENT_CODES = new Set(['functions/unavailable', 'functions/deadline-exceeded', 'functions/internal'])

export function normalizeIndianPhone(raw) {
  return String(raw || '')
    .replace(/\D/g, '')
    .replace(/^0+/, '')
    .replace(/^91(?=\d{10}$)/, '')
}

export function isValidEmail(value) {
  return EMAIL_PATTERN.test(String(value || '').trim().toLowerCase())
}

export function isValidIndianPhone(value) {
  return PHONE_PATTERN.test(normalizeIndianPhone(value))
}

export function getFileExtension(name) {
  const clean = String(name || '').trim().toLowerCase()
  const idx = clean.lastIndexOf('.')
  return idx >= 0 ? clean.slice(idx + 1) : ''
}

export function sanitizeResumeFileName(name, fallbackExt = 'pdf') {
  const ext = getFileExtension(name) || fallbackExt
  const base = String(name || 'resume')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80) || 'resume'
  return `${base}.${ext}`
}

export function formatFileSize(bytes) {
  const size = Number(bytes || 0)
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(2)} MB`
}

export function resolveResumeContentType(file) {
  if (!file) return ''
  const ext = getFileExtension(file.name)
  const canonical = RESUME_MIME_BY_EXTENSION[ext] || ''
  const rawType = String(file.type || '').trim().toLowerCase()
  if (rawType && Object.values(RESUME_MIME_BY_EXTENSION).includes(rawType)) {
    return rawType
  }
  return canonical
}

export function validateResumeFile(file) {
  if (!file) return 'Upload your resume (PDF, DOC, or DOCX up to 5 MB).'
  const ext = getFileExtension(file.name)
  if (!ALLOWED_RESUME_EXTENSIONS.has(ext)) {
    return 'Unsupported file format. Upload a PDF, DOC, or DOCX file.'
  }
  const rawType = String(file.type || '').trim().toLowerCase()
  if (rawType && rawType !== 'application/octet-stream' && !Object.values(RESUME_MIME_BY_EXTENSION).includes(rawType)) {
    return 'Unsupported file type. Upload a PDF, DOC, or DOCX file.'
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return 'The selected resume file is empty.'
  }
  if (file.size > MAX_RESUME_BYTES) {
    return 'Resume size must be 5 MB or smaller.'
  }
  return ''
}

function todayIstDateString() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
}

export function isJobOpenForApplication(job = {}) {
  if (job.status !== 'open') return false
  const todayIst = todayIstDateString()
  const lastDate = typeof job.lastDate === 'string' ? job.lastDate.trim() : ''
  if (lastDate && /^\d{4}-\d{2}-\d{2}$/.test(lastDate) && lastDate < todayIst) {
    return false
  }
  const deadline = job.applicationDeadline ?? job.deadline
  if (!deadline) return true
  if (typeof deadline.toDate === 'function') return deadline.toDate().getTime() >= Date.now()
  if (typeof deadline === 'string') {
    const trimmed = deadline.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed >= todayIst
    const ms = Date.parse(trimmed)
    return !Number.isFinite(ms) || ms >= Date.now()
  }
  return true
}

function randomToken(byteLength = 16) {
  const bytes = new Uint8Array(byteLength)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function createUploadSession() {
  return {
    submissionId: `sub_${randomToken(12)}`,
    uploadToken: `tok_${randomToken(16)}`,
  }
}

export async function cleanupPendingUpload({ user, upload }) {
  if (!upload?.resumePath) return
  if (user?.uid) {
    try {
      await deleteObject(ref(storage, upload.resumePath))
      return
    } catch {
      // Fall through to backend cleanup
    }
  }
  try {
    await callExistingFunction('submitPublicApplication', {
      action: 'cleanupUpload',
      jobId: upload.jobId,
      submissionId: upload.submissionId,
      uploadToken: upload.uploadToken,
      resumePath: upload.resumePath,
    })
  } catch {
    // Best-effort cleanup
  }
}

export function uploadResumeFile({
  file,
  jobId,
  user,
  session,
  onProgress,
  onTaskReady,
}) {
  const ext = getFileExtension(file.name)
  const contentType = resolveResumeContentType(file)
  const safeName = sanitizeResumeFileName(file.name, ext)
  const resumePath = user?.uid
    ? `job_resumes/users/${user.uid}/${jobId}/${session.submissionId}/${safeName}`
    : `job_resumes/public/${jobId}/${session.submissionId}/${safeName}`

  const storageRef = ref(storage, resumePath)
  const customMetadata = {
    jobId,
    submissionId: session.submissionId,
    uploadToken: session.uploadToken,
    ...(user?.uid ? { ownerUid: user.uid } : {}),
  }

  const uploadTask = uploadBytesResumable(storageRef, file, {
    contentType,
    customMetadata,
  })
  onTaskReady?.(uploadTask)

  return new Promise((resolve, reject) => {
    uploadTask.on(
      'state_changed',
      (snapshot) => {
        const progress = snapshot.totalBytes > 0
          ? snapshot.bytesTransferred / snapshot.totalBytes
          : 0
        onProgress?.(progress)
      },
      (error) => reject(error),
      () => {
        onProgress?.(1)
        resolve({
          jobId,
          submissionId: session.submissionId,
          uploadToken: session.uploadToken,
          resumePath,
          resumeFileName: file.name,
          resumeContentType: contentType,
          resumeSize: file.size,
        })
      },
    )
  })
}

export function isTransientSubmissionError(error) {
  return TRANSIENT_CODES.has(error?.code)
}

export async function submitJobApplication({
  job,
  name,
  phone,
  email,
  uploadedResume,
}) {
  const response = await callExistingFunction('submitPublicApplication', {
    flowVersion: 2,
    clientPlatform: 'employee_portal',
    jobId: job.id,
    jobTitle: job.title || 'Opening',
    name: name.trim(),
    phone: normalizeIndianPhone(phone),
    email: email.trim().toLowerCase(),
    submissionId: uploadedResume.submissionId,
    uploadToken: uploadedResume.uploadToken,
    resumePath: uploadedResume.resumePath,
    resumeFileName: uploadedResume.resumeFileName,
    resumeContentType: uploadedResume.resumeContentType,
    resumeSize: uploadedResume.resumeSize,
  })
  return response?.data || { success: true }
}

export async function retryApplicationConfirmationEmail({ applicationId, retryToken }) {
  const response = await callExistingFunction('submitPublicApplication', {
    action: 'retryEmail',
    applicationId,
    retryToken,
  })
  return response?.data || { success: true }
}
