import { lazy, Suspense, useEffect } from 'react'
import { Navigate, BrowserRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { PlatformProvider } from './context/PlatformContext'
import PortalLayout from './components/layout/PortalLayout'
import SplashScreen from './components/SplashScreen'

// Pages are code-split so each route loads only when visited
const Login = lazy(() => import('./pages/Login'))
const Jobs = lazy(() => import('./pages/Jobs'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Tasks = lazy(() => import('./pages/Tasks'))
const TaskExecution = lazy(() => import('./pages/TaskExecution'))
const TaskHistory = lazy(() => import('./pages/TaskHistory'))
const Earnings = lazy(() => import('./pages/Earnings'))
const Profile = lazy(() => import('./pages/Profile'))
const EditProfile = lazy(() => import('./pages/EditProfile'))
const Kyc = lazy(() => import('./pages/Kyc'))
const BankDetails = lazy(() => import('./pages/BankDetails'))
const Inbox = lazy(() => import('./pages/Inbox'))
const Notifications = lazy(() => import('./pages/Notifications'))
const Help = lazy(() => import('./pages/Help'))
const Legal = lazy(() => import('./pages/Legal'))
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'))

const REGISTRATION_STATE = { registration: true }

// Guards authenticated routes and redirects incomplete users to the right step
function ProtectedArea() {
  const { user, profile, loading, restoreError, registrationComplete } = useAuth()
  const location = useLocation()

  if (loading) return <SplashScreen />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (restoreError || !profile) return <Navigate to="/login" replace state={{ error: restoreError }} />
  if (!registrationComplete) return <Navigate to="/verify-email" replace state={REGISTRATION_STATE} />
  if (profile.onboardingStatus === 'applicant') return <Navigate to="/jobs" replace />

  return <PortalLayout />
}

// Keeps signed-in users away from public pages such as login
function PublicOnly({ children }) {
  const { user, profile, loading, credentialLoginPending, registrationComplete } = useAuth()

  if (credentialLoginPending) return children
  if (loading) return <SplashScreen />
  if (user && profile) {
    if (profile.onboardingStatus === 'applicant') return <Navigate to="/jobs" replace />
    if (!registrationComplete) return <Navigate to="/verify-email" replace state={REGISTRATION_STATE} />
    return <Navigate to="/" replace />
  }

  return children
}

function EmployeePortalRoutes() {
  const { loading, credentialLoginPending } = useAuth()

  if (loading && !credentialLoginPending) return <SplashScreen />

  return (
    <Suspense fallback={<SplashScreen />}>
      <Routes>
        <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/jobs" element={<Jobs />} />
        <Route element={<ProtectedArea />}>
          <Route index element={<Dashboard />} />
          <Route path="tasks" element={<Tasks />} />
          <Route path="tasks/:assignmentId" element={<TaskExecution />} />
          <Route path="task-history" element={<TaskHistory />} />
          <Route path="earnings" element={<Earnings />} />
          <Route path="profile" element={<Profile />} />
          <Route path="profile/edit" element={<EditProfile />} />
          <Route path="profile/kyc" element={<Kyc />} />
          <Route path="profile/bank" element={<BankDetails />} />
          <Route path="inbox" element={<Inbox />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="settings" element={<Navigate to="/profile" replace />} />
          <Route path="help" element={<Help />} />
          <Route path="privacy" element={<Legal type="privacy" />} />
          <Route path="terms" element={<Legal type="terms" />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}

function ScrollToTop() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [pathname])

  return null
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <PlatformProvider>
          <ScrollToTop />
          <EmployeePortalRoutes />
        </PlatformProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
