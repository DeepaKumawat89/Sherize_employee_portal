import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { doc, serverTimestamp, setDoc } from 'firebase/firestore'
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage'
import { Camera, LoaderCircle, Save, UserRound } from 'lucide-react'
import { db, storage } from '../services/firebase'
import { useAuth } from '../context/AuthContext'
import { Alert, cardClass, inputClass, PageHeader, PopupSelect, primaryButton } from '../components/ui'
import { errorMessage, imageFileError } from '../shared/utils/format'

const MAX_PHOTO_BYTES = 5 * 1024 * 1024
const MIN_AGE = 18
const EMAIL_REGEX = /^\S+@\S+\.\S+$/

const INITIAL_FORM = {
  fullName: '', email: '', phone: '', gender: '', dateOfBirth: '', houseNumber: '', area: '', landmark: '',
  city: '', state: '', pincode: '', language: '', education: '', experience: '', headsetAvailable: 'No',
  deviceType: '', internetType: '',
}

const select = (name, label, options, placeholder = 'Select') => ({ name, label, options, placeholder })
const text = (name, label, type = 'text') => ({ name, label, type })

const BASIC_FIELDS = [
  text('fullName', 'Full name'),
  text('email', 'Email address', 'email'),
  text('phone', 'Phone number', 'tel'),
  text('dateOfBirth', 'Date of birth', 'date'),
  select('gender', 'Gender', ['Female', 'Male', 'Other']),
]

const ADDRESS_FIELDS = [
  text('houseNumber', 'House number'),
  text('area', 'Area / street'),
  text('landmark', 'Landmark'),
  text('pincode', 'Pincode'),
  text('city', 'City'),
  text('state', 'State'),
]

const WORK_FIELDS = [
  select('language', 'Preferred language', ['English', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam']),
  select('education', 'Education', ['Uneducated', 'Below SSC', 'SSC', 'Intermediate', 'Graduation', 'Post Graduation']),
  text('experience', 'Work experience'),
  select('headsetAvailable', 'Headset available', ['Yes', 'No'], undefined),
  select('deviceType', 'Device type', ['Android', 'iPhone', 'Laptop', 'Desktop']),
  select('internetType', 'Internet type', ['WiFi', 'Mobile Data', 'Broadband']),
]

const labelTextClass = 'mb-2 block text-sm font-bold text-slate-700'

const Field = memo(function Field({ spec, value, onText, onSelect }) {
  if (spec.options) {
    return (
      <label>
        <span className={labelTextClass}>{spec.label}</span>
        <PopupSelect
          name={spec.name}
          value={value}
          onChange={(next) => onSelect(spec.name, next)}
          placeholder={spec.placeholder}
          options={spec.options}
        />
      </label>
    )
  }
  return (
    <label className="block">
      <span className={labelTextClass}>{spec.label}</span>
      <input name={spec.name} type={spec.type} value={value} onChange={onText} className={inputClass} />
    </label>
  )
})

function Section({ title, children }) {
  return (
    <section className={`${cardClass} p-5 sm:p-6`}>
      <h2 className="text-lg font-black text-slate-950">{title}</h2>
      <div className="mt-5 grid gap-4 md:grid-cols-2">{children}</div>
    </section>
  )
}

/** Returns an error message, or '' when the form is valid. */
function validate(form, isEmailChanged, requestedEmail) {
  if (!form.fullName.trim()) return 'Full name is required.'
  if (isEmailChanged && !EMAIL_REGEX.test(requestedEmail)) return 'Enter a valid email address.'
  if (form.phone && form.phone.replace(/\D/g, '').length < 10) return 'Phone number must contain at least 10 digits.'
  if (form.dateOfBirth) {
    const cutoff = new Date()
    cutoff.setFullYear(cutoff.getFullYear() - MIN_AGE)
    if (new Date(form.dateOfBirth) > cutoff) return `You must be at least ${MIN_AGE} years old.`
  }
  return ''
}

export default function EditProfile() {
  const { user, profile, refreshProfile } = useAuth()
  const navigate = useNavigate()
  const savedImage = profile?.profileImage || profile?.profileImageUrl || ''
  const [form, setForm] = useState(INITIAL_FORM)
  const [photo, setPhoto] = useState(null)
  const [preview, setPreview] = useState(savedImage)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const objectUrlRef = useRef('')

  useEffect(() => {
    setForm(Object.fromEntries(Object.keys(INITIAL_FORM).map((key) => [key, profile?.[key] ?? INITIAL_FORM[key]])))
  }, [profile])

  // Release the temporary preview URL on unmount.
  useEffect(() => () => { if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current) }, [])

  const changeText = useCallback((event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
  }, [])

  const changeSelect = useCallback((name, value) => setForm((current) => ({ ...current, [name]: value })), [])

  const choosePhoto = (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    const validation = imageFileError(file, MAX_PHOTO_BYTES)
    if (validation) {
      setError(validation)
      event.target.value = ''
      return
    }
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    objectUrlRef.current = URL.createObjectURL(file)
    setError('')
    setPhoto(file)
    setPreview(objectUrlRef.current)
  }

  const save = async (event) => {
    event.preventDefault()
    if (saving) return

    const requestedEmail = form.email.trim().toLowerCase()
    const currentEmail = String(profile?.email || user.email || '').trim().toLowerCase()
    const emailChanged = requestedEmail !== currentEmail

    const validationError = validate(form, emailChanged, requestedEmail)
    setError(validationError)
    if (validationError) return

    setSaving(true)
    try {
      let profileImage = savedImage
      if (photo) {
        const reference = ref(storage, `profile/${user.uid}/profile.jpg`)
        await uploadBytes(reference, photo, { contentType: photo.type })
        profileImage = await getDownloadURL(reference)
      }

      // Email changes go through the verification flow, so it is not written here.
      const profileFields = Object.fromEntries(Object.entries(form).filter(([key]) => key !== 'email'))
      await setDoc(
        doc(db, 'users', user.uid),
        { ...profileFields, ...(profileImage ? { profileImage } : {}), updatedAt: serverTimestamp() },
        { merge: true },
      )
      await refreshProfile()

      if (emailChanged) {
        navigate('/verify-email', { replace: true, state: { changeEmail: true, email: requestedEmail, returnTo: '/profile' } })
      } else {
        navigate('/profile', { replace: true })
      }
    } catch (saveError) {
      setError(errorMessage(saveError, 'Failed to save your profile.'))
    } finally {
      setSaving(false)
    }
  }

  const renderFields = (specs) =>
    specs.map((spec) => <Field key={spec.name} spec={spec} value={form[spec.name]} onText={changeText} onSelect={changeSelect} />)

  return (
    <>
      <PageHeader eyebrow="Account details" title="Edit profile" description="Keep your personal, address and work information accurate." />

      {error && <div className="mb-5"><Alert onClose={() => setError('')}>{error}</Alert></div>}

      <form onSubmit={save} className="min-w-0 space-y-6">
        <section className={`${cardClass} flex flex-col items-center gap-5 p-5 sm:flex-row sm:p-6`}>
          <span className="grid size-24 place-items-center overflow-hidden rounded-3xl bg-indigo-100 text-2xl font-black text-indigo-700">
            {preview ? <img src={preview} alt="Profile preview" className="size-full object-cover" /> : <UserRound size={34} aria-hidden="true" />}
          </span>
          <div className="text-center sm:text-left">
            <h2 className="font-black text-slate-950">Profile photo</h2>
            <p className="mt-1 text-sm text-slate-500">Use a clear square image, up to 5 MB.</p>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">
              <Camera size={17} aria-hidden="true" />Choose image
              <input type="file" accept="image/*" className="sr-only" onChange={choosePhoto} />
            </label>
          </div>
        </section>

        <Section title="Basic information">{renderFields(BASIC_FIELDS)}</Section>
        <Section title="Address">{renderFields(ADDRESS_FIELDS)}</Section>
        <Section title="Work preferences and equipment">{renderFields(WORK_FIELDS)}</Section>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className={`${primaryButton} w-full sm:w-auto`}>
            {saving ? <LoaderCircle className="animate-spin" size={18} aria-hidden="true" /> : <Save size={18} aria-hidden="true" />}
            Save profile
          </button>
        </div>
      </form>
    </>
  )
}