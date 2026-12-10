import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { collection, query, where } from 'firebase/firestore'
import {
  BriefcaseBusiness,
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
  isValidIndianPhone,
  normalizeIndianPhone,
  retryApplicationConfirmationEmail,
  ALLOWED_RESUME_ACCEPT,
  submitJobApplication,
  uploadResumeFile,
  validateResumeFile,
} from '../services/jobApplication'
import { Alert, EmptyState, inputClass, primaryButton, secondaryButton, StatusPill } from '../components/ui'
import { errorMessage } from '../shared/utils/format'

export default function Jobs() {
  const { user, profile, logout } = useAuth()
  const openingsQuery = useMemo(() => query(collection(db, 'job_postings'), where('status', '==', 'open')), [])
  const { data: rawOpenings, loading, error } = useCollection(openingsQuery)
  const openings = useMemo(() => rawOpenings.filter(isJobOpenForApplication), [rawOpenings])
  const applicationsQuery = useMemo(() => user ? query(collection(db, 'job_applications'), where('applicantUid', '==', user.uid)) : null, [user])
  const { data: applications } = useCollection(applicationsQuery)

  const [selected, setSelected] = useState(null)
  const [form, setForm] = useState({ name: '', phone: '', email: '' })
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
  const fileInputRef = useRef(null)
  const titleId = useId()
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
      phone: profile?.phone || profile?.phoneNumber || '',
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

  const handleFileChange = (event) => {
    if (submitting) return
    const nextFile = event.target.files?.[0] || null
    setFormError('')
    if (uploadedResumeRef.current) {
      void cleanupPendingUpload({ user, upload: uploadedResumeRef.current })
      uploadedResumeRef.current = null
      uploadSessionRef.current = null
    }
    setUploadProgress(0)

    if (!nextFile) {
      setResumeFile(null)
      setResumeError('')
      return
    }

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

  const clearSelectedFile = () => {
    if (submitting) return
    if (uploadedResumeRef.current) {
      void cleanupPendingUpload({ user, upload: uploadedResumeRef.current })
      uploadedResumeRef.current = null
      uploadSessionRef.current = null
    }
    setResumeFile(null)
    setResumeError('')
    setUploadProgress(0)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const submit = async (event) => {
    event.preventDefault()
    if (submitting || !selected) return

    const trimmedName = form.name.trim()
    const normalizedPhone = normalizeIndianPhone(form.phone)
    const trimmedEmail = form.email.trim().toLowerCase()

    if (trimmedName.length < 2) {
      setFormError('Enter your full name (at least 2 characters).')
      return
    }
    if (!isValidIndianPhone(normalizedPhone)) {
      setFormError('Enter a valid 10-digit mobile number.')
      return
    }
    if (!isValidEmail(trimmedEmail)) {
      setFormError('Enter a valid email address to receive your confirmation.')
      return
    }

    const fileValidationError = validateResumeFile(resumeFile)
    if (fileValidationError) {
      setResumeError(fileValidationError)
      setFormError(fileValidationError)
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
        uploadedResumeRef.current = uploaded
        activeUploadTaskRef.current = null
      }

      setSubmitPhase('submitting')
      const result = await submitJobApplication({
        job: selected,
        name: trimmedName,
        phone: normalizedPhone,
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

  return <div className="min-h-screen bg-slate-50">
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-xl"><div className="mx-auto flex h-20 max-w-6xl items-center gap-3 px-4 sm:px-6"><span className="grid size-10 place-items-center rounded-xl bg-indigo-600 font-black text-white">S</span><div><strong className="block text-base text-slate-950">Sherize</strong><span className="text-xs text-slate-500">Job Portal</span></div><div className="ml-auto">{user ? <button type="button" onClick={logout} className={secondaryButton}>Sign out</button> : <Link to="/login" className={secondaryButton}><LogIn size={17} />Employee login</Link>}</div></div></header>
    <main>
      <section className="overflow-hidden bg-slate-950"><div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24"><div className="max-w-3xl"><p className="text-xs font-black uppercase tracking-[0.2em] text-indigo-300">Careers at Sherize</p><h1 className="mt-4 break-words text-3xl font-black tracking-tight text-white min-[380px]:text-4xl sm:text-6xl">Build your career from wherever you are.</h1><p className="mt-6 max-w-2xl text-base leading-8 text-slate-300 sm:text-lg">Explore verified remote opportunities, apply securely, and join our employee network after a short review.</p></div></div></section>
      <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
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
        {user && profile?.onboardingStatus === 'applicant' && <div className="mb-8 flex items-start gap-4 rounded-2xl border border-indigo-200 bg-indigo-50 p-5"><Clock3 className="mt-0.5 shrink-0 text-indigo-600" /><div><h2 className="font-bold text-indigo-950">Application workspace</h2><p className="mt-1 text-sm leading-6 text-indigo-800">Apply below and track your status. Once hired, Sherize will issue employee credentials and unlock the task workspace.</p></div></div>}
        <div className="mb-7"><p className="text-xs font-bold uppercase tracking-[0.18em] text-indigo-600">Current opportunities</p><h2 className="mt-2 text-3xl font-black tracking-tight text-slate-950">Open positions</h2></div>
        {loading ? <div className="grid min-h-64 place-items-center"><LoaderCircle className="animate-spin text-indigo-600" /></div> : error ? <Alert>{errorMessage(error, 'Unable to load openings.')}</Alert> : openings.length === 0 ? <EmptyState icon={BriefcaseBusiness} title="No openings right now" description="Please check back soon for new Sherize opportunities." /> : <div className="grid gap-5 md:grid-cols-2">{openings.map((job) => <article key={job.id} className="flex min-w-0 flex-col rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-start justify-between gap-4"><span className="grid size-12 place-items-center rounded-2xl bg-indigo-50 text-indigo-600"><BriefcaseBusiness size={22} /></span>{applied[job.id] && <StatusPill status={applied[job.id]} />}</div><h3 className="mt-5 text-xl font-black text-slate-950">{job.title || 'Employee opening'}</h3><div className="mt-3 flex flex-wrap gap-4 text-sm text-slate-500">{job.location && <span className="inline-flex items-center gap-1.5"><MapPin size={16} />{job.location}</span>}{job.payNote && <span className="inline-flex items-center gap-1.5"><IndianRupee size={16} />{job.payNote}</span>}</div>{job.description && <p className="mt-4 flex-1 text-sm leading-6 text-slate-600">{job.description}</p>}<button type="button" disabled={Boolean(applied[job.id])} onClick={() => openApplyModal(job)} className={`${primaryButton} mt-6 w-full`}>{applied[job.id] ? <><CheckCircle2 size={18} />Applied</> : <><Send size={18} />Apply now</>}</button></article>)}</div>}
      </section>
    </main>

    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={handleDialogCancel}
      className="m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:p-8"
    >
      {selected && (
        submissionOutcome ? (
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">
                  <CheckCircle2 size={22} aria-hidden="true" />
                </span>
                <div>
                  <h1 id={titleId} className="text-xl font-black text-slate-950">Application received</h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Your application and resume for <strong>{submissionOutcome.jobTitle}</strong> have been saved.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close dialog"
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X size={20} />
              </button>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="status">
              <p className="font-semibold">Confirmation email pending</p>
              <p className="mt-1 leading-6">
                {submissionOutcome.emailError} ({submissionOutcome.email})
              </p>
            </div>

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button type="button" onClick={closeModal} className={secondaryButton}>
                Done
              </button>
              <button
                type="button"
                disabled={retryingEmail}
                onClick={() => handleRetryEmail(submissionOutcome)}
                className={primaryButton}
              >
                {retryingEmail ? <LoaderCircle className="animate-spin" size={18} /> : <RefreshCw size={18} />}
                {retryingEmail ? 'Sending email…' : 'Retry confirmation email'}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} aria-labelledby={titleId} noValidate>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Apply for</p>
                <h1 id={titleId} className="mt-1 text-xl font-black text-slate-950">{selected.title}</h1>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={closeModal}
                aria-label="Close dialog"
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </div>

            {formError && <div className="mt-5"><Alert>{formError}</Alert></div>}

            <div className="mt-6 space-y-4">
              <div>
                <label htmlFor="apply-name" className="mb-1.5 block text-sm font-bold text-slate-700">
                  Full name <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <input
                  id="apply-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  enterKeyHint="next"
                  required
                  disabled={submitting}
                  autoFocus
                  value={form.name}
                  onChange={(event) => {
                    setForm((current) => ({ ...current, name: event.target.value }))
                    if (formError) setFormError('')
                  }}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="apply-phone" className="mb-1.5 block text-sm font-bold text-slate-700">
                  10-digit mobile number <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <input
                  id="apply-phone"
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  enterKeyHint="next"
                  required
                  disabled={submitting}
                  value={form.phone}
                  onChange={(event) => {
                    setForm((current) => ({ ...current, phone: event.target.value }))
                    if (formError) setFormError('')
                  }}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="apply-email" className="mb-1.5 block text-sm font-bold text-slate-700">
                  Email address <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <input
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
                  onChange={(event) => {
                    setForm((current) => ({ ...current, email: event.target.value }))
                    if (formError) setFormError('')
                  }}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="apply-resume" className="mb-1.5 block text-sm font-bold text-slate-700">
                  Upload resume <span className="text-rose-600" aria-hidden="true">*</span>
                </label>
                <p id="resume-help" className="mb-2 text-xs text-slate-500">
                  Accepted formats: PDF, DOC, DOCX (max 5 MB).
                </p>

                <div className={`rounded-2xl border border-dashed p-4 transition ${resumeError ? 'border-rose-300 bg-rose-50/40' : resumeFile ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-300 bg-slate-50/60'}`}>
                  {resumeFile ? (
                    <div className="flex items-center gap-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-indigo-600 ring-1 ring-slate-200">
                        <FileText size={19} aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-slate-900">{resumeFile.name}</p>
                        <p className="text-xs text-slate-500">{formatFileSize(resumeFile.size)}</p>
                      </div>
                      {!submitting && (
                        <button
                          type="button"
                          onClick={clearSelectedFile}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-800"
                          aria-label="Remove selected resume"
                        >
                          <X size={16} />
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="text-center">
                      <Upload className="mx-auto text-slate-400" size={20} aria-hidden="true" />
                      <p className="mt-1.5 text-xs text-slate-600">Select your resume file to attach</p>
                    </div>
                  )}

                  <div className="mt-3">
                    <label
                      htmlFor="apply-resume"
                      className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-3 text-sm font-bold transition focus-within:ring-2 focus-within:ring-indigo-500 ${submitting ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400' : 'cursor-pointer border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50'}`}
                    >
                      <Upload size={16} aria-hidden="true" />
                      {resumeFile ? 'Change resume' : 'Choose resume'}
                      <input
                        ref={fileInputRef}
                        id="apply-resume"
                        name="resume"
                        type="file"
                        accept={ALLOWED_RESUME_ACCEPT}
                        aria-describedby={resumeError ? 'resume-help resume-error' : 'resume-help'}
                        aria-invalid={Boolean(resumeError)}
                        disabled={submitting}
                        onChange={handleFileChange}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>

                {resumeError && (
                  <p id="resume-error" className="mt-1.5 text-xs font-medium text-rose-700" role="alert">
                    {resumeError}
                  </p>
                )}

                {submitting && (
                  <div className="mt-3 space-y-1.5" role="status" aria-live="polite">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                      <label htmlFor={progressId}>
                        {submitPhase === 'uploading' ? 'Uploading resume…' : 'Submitting application…'}
                      </label>
                      <span>{submitPhase === 'uploading' ? `${uploadPercent}%` : 'Saving'}</span>
                    </div>
                    <progress
                      id={progressId}
                      max={100}
                      value={submitPhase === 'uploading' ? uploadPercent : undefined}
                      className="h-2 w-full accent-indigo-600"
                    />
                  </div>
                )}
              </div>
            </div>

            <button type="submit" disabled={submitting} className={`${primaryButton} mt-6 w-full`}>
              {submitting ? <LoaderCircle className="animate-spin" size={18} /> : <Send size={18} />}
              {submitPhase === 'uploading'
                ? `Uploading resume (${uploadPercent}%)…`
                : submitPhase === 'submitting'
                  ? 'Submitting application…'
                  : 'Submit application'}
            </button>
          </form>
        )
      )}
    </dialog>
  </div>
}
