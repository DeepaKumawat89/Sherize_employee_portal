import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { collection, query, where } from 'firebase/firestore'
import {
  ArrowDown,
  BriefcaseBusiness,
  CalendarClock,
  CheckCircle2,
  Clock3,
  FileText,
  IndianRupee,
  LoaderCircle,
  LogIn,
  MailWarning,
  MapPin,
  RefreshCw,
  Send,
  Upload,
  X,
} from 'lucide-react'
import { db } from '../services/firebase'
import { useCollection } from '../hooks/useFirestore'
import { useAuth } from '../context/AuthContext'
import {
  cleanupPendingUpload,
  createUploadSession,
  formatFileSize,
  isJobOpenForApplication,
  isTransientSubmissionError,
  isValidEmail,
  normalizeIndianPhone,
  retryApplicationConfirmationEmail,
  ALLOWED_RESUME_ACCEPT,
  submitJobApplication,
  uploadResumeFile,
  validateResumeFile,
} from '../services/jobApplication'
import { Alert, EmptyState, primaryButton, secondaryButton, StatusPill } from '../components/ui'
import { errorMessage, formatDate } from '../shared/utils/format'

const dialogInputBase =
  'min-h-11 min-w-0 w-full rounded-xl border px-3.5 py-2.5 text-base text-slate-950 transition placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-0 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 sm:text-sm'
const dialogInputDefault =
  'border-slate-300 bg-white focus:border-indigo-600 focus-visible:outline-indigo-600'
const dialogInputError =
  'border-rose-500 bg-rose-50/40 focus:border-rose-600 focus-visible:outline-rose-600'
const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600'

const WORKSTATION_ILLUSTRATION = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 172" fill="none">' +
    '<rect width="280" height="172" rx="16" fill="#253650"/>' +
    '<circle cx="240" cy="28" r="38" fill="#f26a21" fill-opacity="0.12"/>' +
    '<rect x="24" y="142" width="232" height="5" rx="2.5" fill="#34445d"/>' +
    '<rect x="74" y="136" width="44" height="6" rx="3" fill="#66758d"/>' +
    '<rect x="91" y="122" width="10" height="15" rx="2" fill="#53627a"/>' +
    '<rect x="36" y="34" width="120" height="88" rx="10" fill="#17243a" stroke="#e3e9f1" stroke-width="2.5"/>' +
    '<rect x="48" y="46" width="42" height="10" rx="5" fill="#f26a21"/>' +
    '<circle cx="136" cy="51" r="2.5" fill="#66758d"/>' +
    '<circle cx="143" cy="51" r="2.5" fill="#ffa272"/>' +
    '<rect x="48" y="64" width="76" height="7" rx="3.5" fill="#ffffff"/>' +
    '<rect x="48" y="77" width="96" height="6" rx="3" fill="#98a2b3" fill-opacity="0.6"/>' +
    '<rect x="48" y="88" width="64" height="6" rx="3" fill="#98a2b3" fill-opacity="0.45"/>' +
    '<rect x="48" y="101" width="38" height="11" rx="5.5" fill="#f26a21"/>' +
    '<rect x="190" y="136" width="38" height="6" rx="3" fill="#66758d"/>' +
    '<path d="M209 136V67" stroke="#53627a" stroke-width="4" stroke-linecap="round"/>' +
    '<path d="M181 92C181 62 237 62 237 92" stroke="#ffffff" stroke-width="5.5" stroke-linecap="round"/>' +
    '<path d="M196 67C204 64 214 64 222 67" stroke="#f26a21" stroke-width="7" stroke-linecap="round"/>' +
    '<rect x="172" y="88" width="15" height="30" rx="7.5" fill="#f26a21"/>' +
    '<rect x="183" y="92" width="5" height="22" rx="2.5" fill="#ffffff"/>' +
    '<rect x="231" y="88" width="15" height="30" rx="7.5" fill="#f26a21"/>' +
    '<rect x="230" y="92" width="5" height="22" rx="2.5" fill="#ffffff"/>' +
    '<path d="M179 114C181 125 190 129 203 128" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>' +
    '<circle cx="205" cy="128" r="4" fill="#f26a21"/>' +
    '<circle cx="164" cy="52" r="3" fill="#ffa272"/>' +
  '</svg>',
)}`

function validateName(value) {
  return cleanText(value) ? '' : 'Enter your full name.'
}

function validatePhone(value) {
  const compact = cleanText(value).replace(/[\s-]+/g, '')
  return /^\d{10}$/.test(compact) ? '' : 'Enter a 10-digit mobile number.'
}

function validateEmail(value) {
  const trimmed = cleanText(value)
  if (!trimmed) return 'Enter your email address'
  return isValidEmail(trimmed) ? '' : 'Enter a valid email address.'
}

const BULLET_LINE_RE = /^(?:[-*•●▪]|\d+[.)])\s+(.+)$/
const HEADING_KEYWORD_RE = /^(?:about(?:\s+the)?\s+role|role\s+overview|overview|summary|position\s+overview|key\s+responsibilities|responsibilities|what\s+you(?:'ll|\s+will)\s+do|requirements|qualifications|eligibility|skills(?:\s+required)?|who\s+should\s+apply|compensation(?:\s*(?:&|and)\s*benefits)?|stipend(?:\s*(?:&|and)\s*(?:salary|ctc))?|salary(?:\s*(?:&|and)\s*benefits)?|benefits|perks|schedule|shift(?:\s*(?:&|and)\s*location)?|working\s+hours|internship(?:\s+details)?|selection\s+process|how\s+to\s+apply)$/i
const LABEL_VALUE_RE = /^([A-Za-z][A-Za-z0-9 &/()-]{1,34}):\s+(.+)$/

function cleanText(value) {
  if (typeof value === 'string') return value.trim()
  if (value == null) return ''
  return String(value).trim()
}

function pickFirstText(...values) {
  for (const value of values) {
    const text = cleanText(value)
    if (text) return text
  }
  return ''
}

function stripInlineMarkdown(line) {
  return cleanText(line).replace(/^#{1,4}\s+/, '').replace(/^\*\*(.+)\*\*$/, '$1').trim()
}

function extractLabeledValue(description, pattern) {
  if (!description) return ''
  const lines = description.split(/\r?\n/)
  for (const rawLine of lines) {
    const stripped = stripInlineMarkdown(rawLine.replace(/^[-*•●▪]\s+/, ''))
    const match = stripped.match(pattern)
    if (match?.[1]) return match[1].trim()
  }
  return ''
}

function extractWorkMode(job, description) {
  const explicit = pickFirstText(
    job.workMode,
    job.work_mode,
    job.workType,
    job.work_type,
    job.mode,
    job.employmentMode,
    job.workArrangement,
  )
  if (explicit) return explicit

  const labeled = extractLabeledValue(
    description,
    /^(?:work\s*mode|work\s*arrangement|mode|work\s*type|location\s*type)\s*[:\-–]\s*(.+)$/i,
  )
  if (labeled) return labeled

  const haystack = `${cleanText(job.location)}\n${description}`
  if (/\b(?:on-?\s?site|in-?\s?office|work\s+from\s+office|office[- ]based)\b/i.test(haystack)) {
    return 'On-site'
  }
  if (/\bhybrid\b/i.test(haystack)) {
    return 'Hybrid'
  }
  if (/\b(?:remote|work\s+from\s+home|wfh)\b/i.test(haystack)) {
    return 'Remote'
  }
  return ''
}

function extractShift(job, description) {
  const explicit = pickFirstText(
    job.shift,
    job.shiftTiming,
    job.shiftTimings,
    job.shift_timing,
    job.workingHours,
    job.working_hours,
    job.workHours,
    job.work_hours,
    job.timings,
    job.schedule,
  )
  if (explicit) return explicit

  const labeled = extractLabeledValue(
    description,
    /^(?:shift|shift\s*timings?|working\s*hours|work\s*hours|timings?|timing|work\s*schedule|schedule)\s*[:\-–]\s*(.+)$/i,
  )
  if (labeled) return labeled

  const shiftMatch = description.match(
    /\b((?:day|night|morning|evening|rotational|general|flexible)\s+shift(?:\s*(?:\([^)]+\)|[,–-]\s*\d{1,2}(?::\d{2})?\s*(?:AM|PM)\s*(?:-|–|to)\s*\d{1,2}(?::\d{2})?\s*(?:AM|PM)))?)/i,
  )
  if (shiftMatch?.[1]) return shiftMatch[1].trim()

  const hoursMatch = description.match(
    /\b(\d{1,2}(?::\d{2})?\s*(?:AM|PM)\s*(?:-|–|to)\s*\d{1,2}(?::\d{2})?\s*(?:AM|PM))\b/i,
  )
  if (hoursMatch?.[1]) return hoursMatch[1].trim()

  return ''
}

function formatCompensationText(raw) {
  const value = cleanText(raw)
  if (!value) return ''
  if (/^[0-9]/.test(value) && !/(?:₹|INR|Rs\.?)/i.test(value)) {
    return `₹${value}`
  }
  return value
}

function extractCompensation(job, description) {
  const parts = []
  const seen = new Set()
  const addPart = (raw) => {
    const formatted = formatCompensationText(raw)
    if (!formatted) return
    const key = formatted.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    parts.push(formatted)
  }

  addPart(job.payNote)
  addPart(job.compensation)
  addPart(job.salary)
  addPart(job.ctc)
  addPart(job.stipend)

  if (parts.length === 0) {
    const labeled = extractLabeledValue(
      description,
      /^(?:compensation|salary|stipend|ctc|pay|package)\s*[:\-–]\s*(.+)$/i,
    )
    addPart(labeled)
  }

  let combined = parts.join(' · ')
  if (
    combined &&
    !combined.toLowerCase().includes('internship') &&
    /(?:\/year|per\s*annum|p\.a\.|lpa|3,00,000)/i.test(combined) &&
    /(?:after|post[- ]?)\s*(?:the\s+)?internship/i.test(description)
  ) {
    combined = `${combined} (after internship)`
  }
  return combined
}

function formatDeadline(job) {
  const raw = job.lastDate ?? job.applicationDeadline ?? job.deadline
  if (!raw) return ''
  if (typeof raw.toDate === 'function' || raw instanceof Date) {
    const formatted = formatDate(raw)
    return formatted === 'Not recorded' ? '' : formatted
  }
  const text = cleanText(raw)
  if (!text) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const parsed = new Date(`${text}T00:00:00+05:30`)
    if (!Number.isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      }).format(parsed)
    }
  }
  const formatted = formatDate(text)
  return formatted === 'Not recorded' ? text : formatted
}

function getJobSummary(job) {
  const description = cleanText(job.description).replace(/\r\n/g, '\n')
  const location =
    cleanText(job.location) ||
    extractLabeledValue(description, /^(?:location|office\s*location|city)\s*[:\-–]\s*(.+)$/i)
  const workMode = extractWorkMode(job, description)
  const shift = extractShift(job, description)
  const compensation = extractCompensation(job, description)
  const deadline = formatDeadline(job)

  return { location, workMode, shift, compensation, deadline }
}

function isSectionHeading(rawLine) {
  const trimmed = cleanText(rawLine)
  if (!trimmed || BULLET_LINE_RE.test(trimmed)) return false

  if (/^#{1,4}\s+\S+/.test(trimmed)) return true

  const unwrapped = stripInlineMarkdown(trimmed)
  if (unwrapped.endsWith(':') && unwrapped.indexOf(':') === unwrapped.length - 1 && unwrapped.length <= 65) {
    return true
  }
  if (unwrapped.length <= 55 && !/[.,;?!]$/.test(unwrapped) && !LABEL_VALUE_RE.test(unwrapped)) {
    if (HEADING_KEYWORD_RE.test(unwrapped)) return true
    if (unwrapped === unwrapped.toUpperCase() && /[A-Z]/.test(unwrapped) && unwrapped.split(/\s+/).length <= 5) {
      return true
    }
  }
  return false
}

function parseDescriptionSections(job) {
  const sections = []
  const description = cleanText(job.description).replace(/\r\n/g, '\n')

  if (description) {
    let currentSection = { title: '', blocks: [] }
    let paragraphLines = []
    let listItems = []
    let listOrdered = false

    const flushParagraph = () => {
      if (paragraphLines.length === 0) return
      currentSection.blocks.push({ type: 'paragraph', lines: paragraphLines })
      paragraphLines = []
    }

    const flushList = () => {
      if (listItems.length === 0) return
      currentSection.blocks.push({ type: 'list', ordered: listOrdered, items: listItems })
      listItems = []
    }

    const pushSectionIfNonEmpty = () => {
      flushParagraph()
      flushList()
      if (currentSection.title || currentSection.blocks.length > 0) {
        sections.push(currentSection)
      }
    }

    for (const rawLine of description.split('\n')) {
      const trimmed = rawLine.trim()
      if (!trimmed) {
        flushParagraph()
        flushList()
        continue
      }

      if (isSectionHeading(trimmed)) {
        pushSectionIfNonEmpty()
        const headingText = stripInlineMarkdown(trimmed).replace(/:\s*$/, '')
        currentSection = { title: headingText, blocks: [] }
        continue
      }

      const bulletMatch = trimmed.match(BULLET_LINE_RE)
      if (bulletMatch) {
        flushParagraph()
        const isOrdered = /^\d+[.)]\s+/.test(trimmed)
        if (listItems.length > 0 && listOrdered !== isOrdered) {
          flushList()
        }
        listOrdered = isOrdered
        listItems.push(bulletMatch[1].trim())
        continue
      }

      flushList()
      if (LABEL_VALUE_RE.test(stripInlineMarkdown(trimmed)) && paragraphLines.length > 0) {
        flushParagraph()
      }
      paragraphLines.push(trimmed)
    }

    pushSectionIfNonEmpty()

    if (sections.length > 0 && !sections[0].title) {
      sections[0].title = 'Role overview'
    }
  }

  const extraFields = [
    { key: 'overview', title: 'Role overview' },
    { key: 'responsibilities', title: 'Key responsibilities' },
    { key: 'requirements', title: 'Requirements' },
    { key: 'qualifications', title: 'Qualifications' },
    { key: 'benefits', title: 'Benefits & perks' },
  ]

  const existingTitles = new Set(sections.map((section) => section.title.toLowerCase()))
  for (const { key, title } of extraFields) {
    const rawValue = job[key]
    if (!rawValue || existingTitles.has(title.toLowerCase())) continue
    if (Array.isArray(rawValue)) {
      const items = rawValue.map(cleanText).filter(Boolean)
      if (items.length > 0) {
        sections.push({ title, blocks: [{ type: 'list', ordered: false, items }] })
      }
    } else {
      const text = cleanText(rawValue)
      if (text) {
        sections.push({ title, blocks: [{ type: 'paragraph', lines: text.split(/\r?\n/).filter(Boolean) }] })
      }
    }
  }

  return sections
}

function renderFormattedLine(line) {
  const clean = cleanText(line)
  const labelMatch = clean.match(LABEL_VALUE_RE)
  if (labelMatch && !/^https?$/i.test(labelMatch[1])) {
    return (
      <>
        <strong className="font-semibold text-slate-900">{labelMatch[1]}:</strong>{' '}
        {renderBoldSegments(labelMatch[2])}
      </>
    )
  }
  return renderBoldSegments(clean)
}

function renderBoldSegments(text) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g)
  if (parts.length === 1) return text
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={index} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      )
    }
    return part
  })
}

export default function Jobs() {
  const { user, profile, logout } = useAuth()
  const openingsQuery = useMemo(() => query(collection(db, 'job_postings'), where('status', '==', 'open')), [])
  const { data: rawOpenings, loading, error } = useCollection(openingsQuery)
  const openings = useMemo(() => rawOpenings.filter(isJobOpenForApplication), [rawOpenings])
  const applicationsQuery = useMemo(() => user ? query(collection(db, 'job_applications'), where('applicantUid', '==', user.uid)) : null, [user])
  const { data: applications } = useCollection(applicationsQuery)

  const [selected, setSelected] = useState(null)
  const [form, setForm] = useState({ name: '', phone: '', email: '' })
  const [fieldErrors, setFieldErrors] = useState({ name: '', phone: '', email: '' })
  const [resumeFile, setResumeFile] = useState(null)
  const [resumeError, setResumeError] = useState('')
  const [uploadProgress, setUploadProgress] = useState(0)
  const [submitPhase, setSubmitPhase] = useState('idle') // 'idle' | 'uploading' | 'submitting'
  const [formError, setFormError] = useState('')
  const [submissionOutcome, setSubmissionOutcome] = useState(null) // { applicationId, email, emailStatus, emailError, retryToken, jobId, jobTitle }
  const [retryingEmail, setRetryingEmail] = useState(false)
  const [notice, setNotice] = useState(null) // { type: 'success' | 'warning', text, applicationId?, email?, retryToken? }
  const [sessionApplied, setSessionApplied] = useState({})

  const dialogRef = useRef(null)
  const uploadSessionRef = useRef(null)
  const uploadedResumeRef = useRef(null)
  const activeUploadTaskRef = useRef(null)
  const nameInputRef = useRef(null)
  const phoneInputRef = useRef(null)
  const emailInputRef = useRef(null)
  const fileInputRef = useRef(null)
  const titleId = useId()
  const nameErrorId = useId()
  const phoneErrorId = useId()
  const emailErrorId = useId()
  const resumeHelpId = useId()
  const resumeErrorId = useId()
  const progressId = useId()

  const submitting = submitPhase !== 'idle'
  const applied = useMemo(() => ({
    ...sessionApplied,
    ...Object.fromEntries(applications.map((item) => [item.jobId, item.status || 'applied'])),
  }), [applications, sessionApplied])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (selected && !dialog.open) {
      dialog.showModal()
    } else if (!selected && dialog.open) {
      dialog.close()
    }
  }, [selected])

  useEffect(() => () => {
    if (activeUploadTaskRef.current) {
      activeUploadTaskRef.current.cancel()
    }
    if (uploadedResumeRef.current) {
      void cleanupPendingUpload({ user: null, upload: uploadedResumeRef.current })
    }
  }, [])

  const resetModalState = () => {
    uploadSessionRef.current = null
    uploadedResumeRef.current = null
    activeUploadTaskRef.current = null
    setFieldErrors({ name: '', phone: '', email: '' })
    setResumeFile(null)
    setResumeError('')
    setUploadProgress(0)
    setSubmitPhase('idle')
    setFormError('')
    setSubmissionOutcome(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const openApplyModal = (job) => {
    resetModalState()
    setForm({
      name: profile?.fullName || profile?.name || '',
      phone: normalizeIndianPhone(profile?.phone || profile?.phoneNumber || ''),
      email: profile?.email || user?.email || '',
    })
    setSelected(job)
  }

  const closeModal = () => {
    if (submitting) return
    if (uploadedResumeRef.current && !submissionOutcome) {
      void cleanupPendingUpload({ user, upload: uploadedResumeRef.current })
    }
    if (submissionOutcome && submissionOutcome.emailStatus !== 'sent') {
      setNotice({
        type: 'warning',
        text: `Application received for ${submissionOutcome.jobTitle}, but the confirmation email to ${submissionOutcome.email} could not be sent yet.`,
        applicationId: submissionOutcome.applicationId,
        email: submissionOutcome.email,
        retryToken: submissionOutcome.retryToken,
      })
    }
    resetModalState()
    setSelected(null)
  }

  const handleDialogCancel = (event) => {
    if (submitting) {
      event.preventDefault()
      return
    }
    event.preventDefault()
    closeModal()
  }

  const validateTextField = (field, value) => {
    if (field === 'name') return validateName(value)
    if (field === 'phone') return validatePhone(value)
    if (field === 'email') return validateEmail(value)
    return ''
  }

  const handleFieldChange = (field) => (event) => {
    const nextValue = event.target.value
    setForm((current) => ({ ...current, [field]: nextValue }))
    if (formError) setFormError('')
    if (fieldErrors[field] && !validateTextField(field, nextValue)) {
      setFieldErrors((current) => ({ ...current, [field]: '' }))
    }
  }

  const handleFieldBlur = (field) => () => {
    const nextError = validateTextField(field, form[field])
    setFieldErrors((current) => (current[field] === nextError ? current : { ...current, [field]: nextError }))
  }

  const handleFileChange = (event) => {
    if (submitting) return
    const nextFile = event.target.files?.[0] || null
    if (!nextFile) return

    setFormError('')
    if (uploadedResumeRef.current) {
      void cleanupPendingUpload({ user, upload: uploadedResumeRef.current })
      uploadedResumeRef.current = null
      uploadSessionRef.current = null
    }
    setUploadProgress(0)

    const validationError = validateResumeFile(nextFile)
    if (validationError) {
      setResumeFile(null)
      setResumeError(validationError)
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    setResumeError('')
    setResumeFile(nextFile)
  }

  const submit = async (event) => {
    event.preventDefault()
    if (submitting || !selected) return

    const trimmedName = form.name.trim()
    const compactPhone = form.phone.trim().replace(/[\s-]+/g, '')
    const trimmedEmail = form.email.trim().toLowerCase()

    const nextFieldErrors = {
      name: validateName(form.name),
      phone: validatePhone(form.phone),
      email: validateEmail(form.email),
    }
    const nextResumeError = validateResumeFile(resumeFile)

    setFieldErrors(nextFieldErrors)
    setResumeError(nextResumeError)

    if (nextFieldErrors.name) {
      nameInputRef.current?.focus()
      return
    }
    if (nextFieldErrors.phone) {
      phoneInputRef.current?.focus()
      return
    }
    if (nextFieldErrors.email) {
      emailInputRef.current?.focus()
      return
    }
    if (nextResumeError) {
      fileInputRef.current?.focus()
      return
    }
    if (!isJobOpenForApplication(selected)) {
      setFormError('The application deadline for this opening has passed.')
      return
    }

    setFormError('')
    setResumeError('')

    try {
      let uploaded = uploadedResumeRef.current
      if (!uploaded) {
        setSubmitPhase('uploading')
        setUploadProgress(0)
        if (!uploadSessionRef.current) {
          uploadSessionRef.current = createUploadSession()
        }
        try {
          uploaded = await uploadResumeFile({
            file: resumeFile,
            jobId: selected.id,
            user,
            session: uploadSessionRef.current,
            onProgress: (value) => setUploadProgress(value),
            onTaskReady: (task) => {
              activeUploadTaskRef.current = task
            },
          })
        } catch (uploadError) {
          setResumeError(errorMessage(uploadError, 'Could not upload your resume. Please try again.'))
          fileInputRef.current?.focus()
          return
        }
        uploadedResumeRef.current = uploaded
        activeUploadTaskRef.current = null
      }

      setSubmitPhase('submitting')
      const result = await submitJobApplication({
        job: selected,
        name: trimmedName,
        phone: compactPhone,
        email: trimmedEmail,
        uploadedResume: uploaded,
      })

      setSessionApplied((current) => ({ ...current, [selected.id]: 'applied' }))
      uploadedResumeRef.current = null
      uploadSessionRef.current = null

      if (result.emailStatus === 'sent' || result.emailStatus === 'skipped') {
        setNotice({
          type: 'success',
          text: `Application and resume received for ${selected.title || 'this opening'}. A confirmation email has been sent to ${trimmedEmail}.`,
        })
        resetModalState()
        setSelected(null)
        return
      }

      setSubmissionOutcome({
        applicationId: result.id,
        email: trimmedEmail,
        emailStatus: result.emailStatus || 'failed',
        emailError: result.emailError || 'Confirmation email could not be sent right now.',
        retryToken: result.retryToken || '',
        jobId: selected.id,
        jobTitle: selected.title || 'Opening',
      })
    } catch (nextError) {
      if (uploadedResumeRef.current && !isTransientSubmissionError(nextError)) {
        const toClean = uploadedResumeRef.current
        uploadedResumeRef.current = null
        uploadSessionRef.current = null
        await cleanupPendingUpload({ user, upload: toClean })
      }
      setFormError(errorMessage(nextError, 'Could not submit your application.'))
    } finally {
      activeUploadTaskRef.current = null
      setSubmitPhase('idle')
    }
  }

  const handleRetryEmail = async (target) => {
    if (!target?.applicationId || retryingEmail) return
    setRetryingEmail(true)
    try {
      const result = await retryApplicationConfirmationEmail({
        applicationId: target.applicationId,
        retryToken: target.retryToken,
      })
      if (result.emailStatus === 'sent') {
        if (submissionOutcome) {
          setNotice({
            type: 'success',
            text: `Application received and confirmation email sent to ${submissionOutcome.email}.`,
          })
          resetModalState()
          setSelected(null)
        } else {
          setNotice({
            type: 'success',
            text: `Confirmation email sent to ${target.email}.`,
          })
        }
      } else if (submissionOutcome) {
        setSubmissionOutcome((current) => current ? {
          ...current,
          emailError: result.emailError || 'Still unable to deliver confirmation email. Try again shortly.',
          retryToken: result.retryToken || current.retryToken,
        } : null)
      } else {
        setNotice((current) => current ? {
          ...current,
          text: result.emailError || current.text,
          retryToken: result.retryToken || current.retryToken,
        } : null)
      }
    } catch (retryErr) {
      const message = errorMessage(retryErr, 'Could not resend confirmation email.')
      if (submissionOutcome) {
        setSubmissionOutcome((current) => current ? { ...current, emailError: message } : null)
      } else {
        setNotice((current) => current ? { ...current, text: message } : null)
      }
    } finally {
      setRetryingEmail(false)
    }
  }

  const uploadPercent = Math.min(100, Math.max(0, Math.round(uploadProgress * 100)))

  return <div className="min-h-dvh bg-slate-50">
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(16.5rem,25%)_minmax(0,1fr)]">
      <aside
        aria-label="Careers at Sherize"
        className="border-b border-slate-800 bg-slate-950 text-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:justify-between lg:overflow-y-auto lg:rounded-r-3xl lg:border-b-0 lg:border-r lg:border-slate-800"
      >
        <div className="px-4 py-5 sm:px-6 sm:py-6 lg:flex lg:min-h-full lg:flex-col lg:justify-between lg:px-7 lg:py-8">
          <div>
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-600 font-black text-white">
                S
              </span>
              <div className="min-w-0">
                <strong className="block truncate text-base text-white">Sherize</strong>
                <span className="block truncate text-xs text-slate-300">Job Portal</span>
              </div>
            </div>

            <div className="mt-4 lg:mt-7">
              <h1 className="break-words text-2xl font-black tracking-tight text-white sm:text-3xl lg:text-[2rem] lg:leading-tight">
                Careers at Sherize
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-slate-300">
                Explore current opportunities, review full role details, and submit your application securely.
              </p>
              <div className="mt-4 lg:mt-5">
                <a
                  href="#open-positions"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-300"
                >
                  View open positions
                  <ArrowDown size={16} aria-hidden="true" />
                </a>
              </div>
            </div>

            <div className="mt-6 hidden lg:block">
              <img
                src={WORKSTATION_ILLUSTRATION}
                alt=""
                width={280}
                height={172}
                className="h-auto w-full rounded-2xl border border-slate-800 bg-slate-800"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-t border-slate-800 pt-3 text-xs leading-5 text-slate-300 lg:mt-6 lg:block lg:pt-5 lg:text-sm">
            <p className="text-slate-400">Questions about applying?</p>
            <a
              href="mailto:hr@sherize.in"
              className="inline-block font-semibold text-indigo-300 underline decoration-indigo-300/50 underline-offset-4 transition hover:text-white hover:decoration-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-300 lg:mt-1"
            >
              hr@sherize.in
            </a>
          </div>
        </div>
      </aside>

      <main className="min-w-0 bg-slate-50">
        <section id="open-positions" className="mx-auto max-w-5xl scroll-mt-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-10">
          <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-indigo-600">Current opportunities</p>
              <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Open positions</h2>
            </div>
            <div className="shrink-0">
              {user ? (
                <button type="button" onClick={logout} className={`${secondaryButton} ${focusRing}`}>
                  Sign out
                </button>
              ) : (
                <Link to="/login" className={`${secondaryButton} ${focusRing}`}>
                  <LogIn size={17} aria-hidden="true" />
                  Employee login
                </Link>
              )}
            </div>
          </div>

        {notice && (
          <div className="mb-6">
            {notice.type === 'success' ? (
              <Alert type="success" onClose={() => setNotice(null)}>{notice.text}</Alert>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <MailWarning className="mt-0.5 shrink-0 text-amber-700" size={18} />
                  <span>{notice.text}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={retryingEmail}
                    onClick={() => handleRetryEmail(notice)}
                    className={secondaryButton}
                  >
                    {retryingEmail ? <LoaderCircle className="animate-spin" size={15} /> : <RefreshCw size={15} />}
                    Retry confirmation email
                  </button>
                  <button type="button" onClick={() => setNotice(null)} className="rounded-lg p-1.5 text-amber-700 hover:bg-amber-100" aria-label="Dismiss">
                    <X size={16} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {user && profile?.onboardingStatus === 'applicant' && (
          <div className="mb-7 flex items-start gap-4 rounded-2xl border border-indigo-200 bg-indigo-50 p-5">
            <Clock3 className="mt-0.5 shrink-0 text-indigo-600" />
            <div>
              <h2 className="font-bold text-indigo-950">Application workspace</h2>
              <p className="mt-1 text-sm leading-6 text-indigo-800">
                Apply below and track your status. Once hired, Sherize will issue employee credentials and unlock the task workspace.
              </p>
            </div>
          </div>
        )}

        {loading ? (
          <div className="grid min-h-64 place-items-center">
            <LoaderCircle className="animate-spin text-indigo-600" />
          </div>
        ) : error ? (
          <Alert>{errorMessage(error, 'Unable to load openings.')}</Alert>
        ) : openings.length === 0 ? (
          <EmptyState
            icon={BriefcaseBusiness}
            title="No openings right now"
            description="Please check back soon for new Sherize opportunities."
          />
        ) : (
          <div className="space-y-6">
            {openings.map((job) => {
              const summary = getJobSummary(job)
              const sections = parseDescriptionSections(job)
              const summaryItems = [
                summary.location && { key: 'location', label: 'Location', value: summary.location, icon: MapPin },
                summary.workMode && { key: 'workMode', label: 'Work mode', value: summary.workMode, icon: BriefcaseBusiness },
                summary.shift && { key: 'shift', label: 'Shift', value: summary.shift, icon: Clock3 },
                summary.compensation && { key: 'compensation', label: 'Compensation', value: summary.compensation, icon: IndianRupee },
                summary.deadline && { key: 'deadline', label: 'Application deadline', value: summary.deadline, icon: CalendarClock },
              ].filter(Boolean)

              return (
                <article
                  key={job.id}
                  className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7"
                >
                  <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-indigo-700">
                          <BriefcaseBusiness size={14} aria-hidden="true" />
                          Open position
                        </span>
                        {applied[job.id] && <StatusPill status={applied[job.id]} />}
                      </div>
                      <h3 className="mt-2.5 break-words text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">
                        {job.title || 'Employee opening'}
                      </h3>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(applied[job.id])}
                      onClick={() => openApplyModal(job)}
                      className={`${primaryButton} ${focusRing} w-full shrink-0 sm:w-auto sm:self-center`}
                    >
                      {applied[job.id] ? (
                        <>
                          <CheckCircle2 size={18} aria-hidden="true" />
                          Applied
                        </>
                      ) : (
                        <>
                          <Send size={18} aria-hidden="true" />
                          Apply now
                        </>
                      )}
                    </button>
                  </header>

                  {summaryItems.length > 0 && (
                    <dl className="mt-5 flex flex-wrap gap-2.5 border-y border-slate-200/80 py-4">
                      {summaryItems.map(({ key, label, value, icon: Icon }) => (
                        <div
                          key={key}
                          className="inline-flex min-w-0 max-w-full items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:text-sm"
                        >
                          <Icon size={15} className="mt-0.5 shrink-0 text-indigo-600" aria-hidden="true" />
                          <div className="min-w-0">
                            <dt className="inline font-semibold text-slate-500">{label}: </dt>
                            <dd className="inline break-words font-bold text-slate-950">{value}</dd>
                          </div>
                        </div>
                      ))}
                    </dl>
                  )}

                  {sections.length > 0 && (
                    <div
                      className={`min-w-0 space-y-6 ${
                        summaryItems.length > 0 ? 'mt-6' : 'mt-5 border-t border-slate-200/80 pt-5'
                      }`}
                    >
                      {sections.map((section, sectionIndex) => (
                        <section key={`${job.id}-section-${sectionIndex}`} className="space-y-3">
                          {section.title && (
                            <h4 className="text-base font-extrabold tracking-tight text-slate-950 sm:text-lg">
                              {section.title}
                            </h4>
                          )}
                          <div className="space-y-3 text-sm leading-7 text-slate-600 sm:text-[15px] sm:leading-7">
                            {section.blocks.map((block, blockIndex) =>
                              block.type === 'list' ? (
                                block.ordered ? (
                                  <ol
                                    key={blockIndex}
                                    className="list-decimal space-y-2 pl-5 marker:font-bold marker:text-indigo-600"
                                  >
                                    {block.items.map((item, itemIndex) => (
                                      <li key={itemIndex} className="break-words pl-1">
                                        {renderFormattedLine(item)}
                                      </li>
                                    ))}
                                  </ol>
                                ) : (
                                  <ul key={blockIndex} className="space-y-2">
                                    {block.items.map((item, itemIndex) => (
                                      <li key={itemIndex} className="flex items-start gap-2.5">
                                        <span
                                          className="mt-2.5 size-1.5 shrink-0 rounded-full bg-indigo-500"
                                          aria-hidden="true"
                                        />
                                        <span className="min-w-0 flex-1 break-words">
                                          {renderFormattedLine(item)}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )
                              ) : (
                                <div key={blockIndex} className="space-y-2">
                                  {block.lines.map((line, lineIndex) => (
                                    <p key={lineIndex} className="max-w-prose break-words">
                                      {renderFormattedLine(line)}
                                    </p>
                                  ))}
                                </div>
                              ),
                            )}
                          </div>
                        </section>
                      ))}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>
    </main>
    </div>

    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={handleDialogCancel}
      className="fixed inset-y-0 right-0 left-auto m-0 ml-auto h-dvh max-h-dvh w-full max-w-none overflow-hidden border-0 bg-white p-0 text-left shadow-2xl open:flex open:flex-col sm:max-w-[520px] sm:rounded-l-3xl sm:border-l sm:border-slate-200"
    >
      {selected && (
        submissionOutcome ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-800 bg-slate-950 px-5 py-4 text-white sm:px-6 sm:py-5">
              <div className="flex min-w-0 items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-500/15 text-emerald-300">
                  <CheckCircle2 size={20} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-300">Application status</p>
                  <h1 id={titleId} className="mt-1 text-lg font-black tracking-tight text-white sm:text-xl">
                    Application received
                  </h1>
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close dialog"
                className="-mr-1.5 -mt-1 grid size-10 shrink-0 place-items-center rounded-xl text-slate-300 transition hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-300"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-white px-5 py-5 sm:px-6">
              <p className="break-words text-sm leading-6 text-slate-700">
                Your application and resume for <strong className="text-slate-950">{submissionOutcome.jobTitle}</strong> have been saved.
              </p>

              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="status">
                <p className="font-semibold">Confirmation email pending</p>
                <p className="mt-1 break-words leading-6">
                  {submissionOutcome.emailError} ({submissionOutcome.email})
                </p>
              </div>
            </div>

            <footer className="flex shrink-0 flex-col-reverse gap-3 border-t border-slate-200 bg-white px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
              <button type="button" onClick={closeModal} className={`${secondaryButton} ${focusRing}`}>
                Done
              </button>
              <button
                type="button"
                disabled={retryingEmail}
                onClick={() => handleRetryEmail(submissionOutcome)}
                className={`${primaryButton} ${focusRing}`}
              >
                {retryingEmail ? <LoaderCircle className="animate-spin" size={18} aria-hidden="true" /> : <RefreshCw size={18} aria-hidden="true" />}
                {retryingEmail ? 'Sending email…' : 'Retry confirmation email'}
              </button>
            </footer>
          </div>
        ) : (
          <form onSubmit={submit} aria-labelledby={titleId} noValidate className="flex min-h-0 flex-1 flex-col">
            <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-800 bg-slate-950 px-5 py-4 text-white sm:px-6 sm:py-5">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-300">Apply for</p>
                <h1 id={titleId} className="mt-1 break-words text-lg font-black tracking-tight text-white sm:text-xl">
                  {selected.title || 'Employee opening'}
                </h1>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={closeModal}
                aria-label="Close dialog"
                className="-mr-1.5 -mt-1 grid size-10 shrink-0 place-items-center rounded-xl text-slate-300 transition hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-white px-5 py-5 sm:px-6">
              <div>
                <label htmlFor="apply-name" className="mb-1.5 block text-sm font-bold text-slate-800">
                  Full name <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <input
                  ref={nameInputRef}
                  id="apply-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  enterKeyHint="next"
                  required
                  disabled={submitting}
                  autoFocus
                  value={form.name}
                  onChange={handleFieldChange('name')}
                  onBlur={handleFieldBlur('name')}
                  aria-invalid={Boolean(fieldErrors.name)}
                  aria-describedby={fieldErrors.name ? nameErrorId : undefined}
                  className={`${dialogInputBase} ${fieldErrors.name ? dialogInputError : dialogInputDefault}`}
                />
                {fieldErrors.name && (
                  <p id={nameErrorId} className="mt-1.5 text-xs font-semibold text-rose-700" role="alert">
                    {fieldErrors.name}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="apply-phone" className="mb-1.5 block text-sm font-bold text-slate-800">
                  10-digit mobile number <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <input
                  ref={phoneInputRef}
                  id="apply-phone"
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  enterKeyHint="next"
                  required
                  disabled={submitting}
                  value={form.phone}
                  onChange={handleFieldChange('phone')}
                  onBlur={handleFieldBlur('phone')}
                  aria-invalid={Boolean(fieldErrors.phone)}
                  aria-describedby={fieldErrors.phone ? phoneErrorId : undefined}
                  className={`${dialogInputBase} ${fieldErrors.phone ? dialogInputError : dialogInputDefault}`}
                />
                {fieldErrors.phone && (
                  <p id={phoneErrorId} className="mt-1.5 text-xs font-semibold text-rose-700" role="alert">
                    {fieldErrors.phone}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="apply-email" className="mb-1.5 block text-sm font-bold text-slate-800">
                  Email address <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <input
                  ref={emailInputRef}
                  id="apply-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="next"
                  required
                  disabled={submitting}
                  value={form.email}
                  onChange={handleFieldChange('email')}
                  onBlur={handleFieldBlur('email')}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? emailErrorId : undefined}
                  className={`${dialogInputBase} ${fieldErrors.email ? dialogInputError : dialogInputDefault}`}
                />
                {fieldErrors.email && (
                  <p id={emailErrorId} className="mt-1.5 text-xs font-semibold text-rose-700" role="alert">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="apply-resume" className="mb-1 block text-sm font-bold text-slate-800">
                  Upload resume <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <p id={resumeHelpId} className="mb-2 text-xs text-slate-500">
                  Accepted formats: PDF, DOC, or DOCX (max 5 MB).
                </p>

                <div
                  className={`rounded-2xl border p-4 transition ${
                    resumeError
                      ? 'border-rose-400 bg-rose-50/40'
                      : resumeFile
                        ? 'border-indigo-200 bg-indigo-50/40'
                        : 'border-dashed border-slate-300 bg-slate-50/80'
                  }`}
                >
                  {resumeFile ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-indigo-200 bg-white text-indigo-600">
                        <FileText size={19} aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-slate-950">{resumeFile.name}</p>
                        <p className="text-xs text-slate-600">{formatFileSize(resumeFile.size)}</p>
                      </div>
                      <label
                        htmlFor="apply-resume"
                        className={`inline-flex min-h-9 shrink-0 items-center justify-center rounded-lg border px-3 text-xs font-bold transition focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-indigo-600 ${
                          submitting
                            ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                            : 'cursor-pointer border-slate-300 bg-white text-slate-800 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700'
                        }`}
                      >
                        Replace
                        <input
                          ref={fileInputRef}
                          id="apply-resume"
                          name="resume"
                          type="file"
                          accept={ALLOWED_RESUME_ACCEPT}
                          aria-describedby={resumeError ? `${resumeHelpId} ${resumeErrorId}` : resumeHelpId}
                          aria-invalid={Boolean(resumeError)}
                          disabled={submitting}
                          onChange={handleFileChange}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:justify-between sm:text-left">
                      <div className="flex items-center gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500">
                          <Upload size={18} aria-hidden="true" />
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-slate-800">Attach your resume</p>
                          <p className="text-xs text-slate-500">PDF, DOC, or DOCX up to 5 MB</p>
                        </div>
                      </div>
                      <label
                        htmlFor="apply-resume"
                        className={`inline-flex min-h-10 w-full shrink-0 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-bold transition focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-indigo-600 sm:w-auto ${
                          submitting
                            ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                            : 'cursor-pointer border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50'
                        }`}
                      >
                        <Upload size={15} aria-hidden="true" />
                        Choose resume
                        <input
                          ref={fileInputRef}
                          id="apply-resume"
                          name="resume"
                          type="file"
                          accept={ALLOWED_RESUME_ACCEPT}
                          aria-describedby={resumeError ? `${resumeHelpId} ${resumeErrorId}` : resumeHelpId}
                          aria-invalid={Boolean(resumeError)}
                          disabled={submitting}
                          onChange={handleFileChange}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  )}

                  {submitting && (
                    <div className="mt-3 space-y-1.5 border-t border-slate-200/80 pt-3" role="status" aria-live="polite">
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                        <label htmlFor={progressId}>
                          {submitPhase === 'uploading' ? 'Uploading resume…' : 'Resume uploaded'}
                        </label>
                        <span>{submitPhase === 'uploading' ? `${uploadPercent}%` : '100%'}</span>
                      </div>
                      <progress
                        id={progressId}
                        max={100}
                        value={submitPhase === 'uploading' ? uploadPercent : 100}
                        className="h-2 w-full accent-indigo-600"
                      />
                    </div>
                  )}
                </div>

                {resumeError && (
                  <p id={resumeErrorId} className="mt-1.5 text-xs font-semibold text-rose-700" role="alert">
                    {resumeError}
                  </p>
                )}
              </div>
            </div>

            <footer className="shrink-0 border-t border-slate-200 bg-white px-5 py-4 sm:px-6">
              {formError && (
                <div className="mb-3">
                  <Alert>{formError}</Alert>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className={`${primaryButton} ${focusRing} w-full`}
              >
                {submitting ? <LoaderCircle className="animate-spin" size={18} aria-hidden="true" /> : <Send size={18} aria-hidden="true" />}
                {submitPhase === 'uploading'
                  ? `Uploading resume (${uploadPercent}%)…`
                  : submitPhase === 'submitting'
                    ? 'Submitting application…'
                    : 'Submit application'}
              </button>
            </footer>
          </form>
        )
      )}
    </dialog>
  </div>
}
