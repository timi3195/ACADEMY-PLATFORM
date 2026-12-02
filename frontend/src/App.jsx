import React from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import Dashboard from './pages/Dashboard'
import Login from './pages/Login'
import Register from './pages/Register'
import Notes from './pages/Notes'
import PastQuestions from './pages/PastQuestions'
import Courses from './pages/Courses'
import CourseDetail from './pages/CourseDetail'
import CourseMaterials from './pages/CourseMaterials'
import AdminPanel from './pages/AdminPanel'
import AI from './pages/AI'
import { AuthProvider, useAuth } from './utils/auth'
import OAuthCallback from './pages/OAuthCallback'
import VerifyEmail from './pages/VerifyEmail'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import AIChatPage from './pages/AIChatPage'
import AnalyticsDashboard from './pages/AnalyticsDashboard'
import LecturerDashboard from './pages/LecturerDashboard'
import LecturerQuestionExtractions from './pages/LecturerQuestionExtractions'
import ManualQuestionEditor from './pages/ManualQuestionEditor'
import CBTQuiz from './pages/CBTQuiz'
import ExaminationHistory from './pages/ExaminationHistory'
import LandingPage from './pages/LandingPage'
import MainLayout from './layouts/MainLayout'
import AuthLayout from './layouts/AuthLayout'
import RouteScrollReset from './layouts/RouteScrollReset'

export function getDashboardPathForUser(user) {
  const role = typeof user?.role === 'string' ? user.role.toLowerCase() : ''
  if (role === 'admin') return '/admin'
  // Students and lecturers currently share the protected dashboard.
  return '/dashboard'
}

function HomeRoute() {
  const { user, loading } = useAuth()
  if (loading) return <div className="flex items-center justify-center h-screen">Loading...</div>
  if (!user) return <LandingPage />
  return <Navigate to={getDashboardPathForUser(user)} replace />
}

function Protected({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="flex items-center justify-center h-screen">Loading...</div>
  if (!user) return <Navigate to="/login" replace />
  return <MainLayout>{children}</MainLayout>
}

function PublicOnly({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="flex items-center justify-center h-screen">Loading...</div>
  if (user) return <Navigate to="/" replace />
  return <AuthLayout>{children}</AuthLayout>
}

function AdminOnly({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="flex items-center justify-center h-screen">Loading...</div>
  if (!user) return <Navigate to="/login" replace />
  if (user.role?.toLowerCase() !== 'admin') {
    return (
      <MainLayout>
        <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 flex items-center justify-center px-6 py-12">
          <div className="max-w-xl w-full bg-white rounded-3xl shadow-xl border border-gray-200 p-10 text-center">
            <h1 className="text-3xl font-bold text-gray-900 mb-4">Access Denied</h1>
            <p className="text-gray-600 mb-6">You need an administrator account to access this page.</p>
            <p className="text-sm text-gray-500">If you should have admin access, check your account role or ask a platform administrator to promote your user.</p>
          </div>
        </div>
      </MainLayout>
    )
  }
  return <MainLayout>{children}</MainLayout>
}

export default function App() {
  return (
    <AuthProvider>
      <RouteScrollReset />
      <Routes>
        <Route path="/" element={<HomeRoute />} />

        {/* Public Routes */}
        <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
        <Route path="/register" element={<PublicOnly><Register /></PublicOnly>} />
        <Route path="/auth/callback" element={<OAuthCallback />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/forgot-password" element={<PublicOnly><ForgotPassword /></PublicOnly>} />
        <Route path="/reset-password" element={<PublicOnly><ResetPassword /></PublicOnly>} />

        {/* Protected Routes */}
        <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
        <Route path="/courses" element={<Protected><Courses /></Protected>} />
        <Route path="/courses/:courseId" element={<Protected><CourseDetail /></Protected>} />
        <Route path="/courses/:courseId/materials" element={<Protected><CourseMaterials /></Protected>} />
        <Route path="/notes" element={<Protected><Notes /></Protected>} />
        <Route path="/past-questions" element={<Protected><PastQuestions /></Protected>} />
        <Route path="/cbt" element={<Protected><CBTQuiz /></Protected>} />
        <Route path="/examination-history" element={<Protected><ExaminationHistory /></Protected>} />
        <Route path="/ai" element={<Protected><AI /></Protected>} />
        <Route path="/ai-chat" element={<Protected><AIChatPage /></Protected>} />
        <Route path="/analytics" element={<Protected><AnalyticsDashboard /></Protected>} />
        <Route path="/admin" element={<AdminOnly><AdminPanel /></AdminOnly>} />
        <Route path="/admin/content" element={<AdminOnly><LecturerDashboard /></AdminOnly>} />
        <Route path="/admin/question-extractions" element={<AdminOnly><LecturerQuestionExtractions /></AdminOnly>} />
        <Route path="/admin/questions" element={<AdminOnly><ManualQuestionEditor /></AdminOnly>} />
        <Route path="/admin/questions/:questionId/edit" element={<AdminOnly><ManualQuestionEditor /></AdminOnly>} />

        {/* Catch all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  )
}
