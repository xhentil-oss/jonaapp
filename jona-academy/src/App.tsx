import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import SplashScreen from './pages/SplashScreen'
import OnboardingScreen from './pages/OnboardingScreen'
import LoginScreen from './pages/LoginScreen'
import RegisterScreen from './pages/RegisterScreen'
import ForgotPasswordScreen from './pages/ForgotPasswordScreen'
import ResetPasswordScreen from './pages/ResetPasswordScreen'
import HomeScreen from './pages/HomeScreen'
import CategoriesScreen from './pages/CategoriesScreen'
import CourseListScreen from './pages/CourseListScreen'
import CourseDetailScreen from './pages/CourseDetailScreen'
import PaywallScreen from './pages/PaywallScreen'
import LessonPlayerScreen from './pages/LessonPlayerScreen'
import MyCoursesScreen from './pages/MyCoursesScreen'
import CertificatesScreen from './pages/CertificatesScreen'
import ProfileScreen from './pages/ProfileScreen'
import SettingsScreen from './pages/SettingsScreen'
import CheckoutScreen from './pages/CheckoutScreen'
import EditProfileScreen from './pages/EditProfileScreen'
import EditPasswordScreen from './pages/EditPasswordScreen'
import EditEmailScreen from './pages/EditEmailScreen'
import DeleteAccountScreen from './pages/DeleteAccountScreen'
import AccountDeletionInfoScreen from './pages/AccountDeletionInfoScreen'
import SearchScreen from './pages/SearchScreen'
import NotificationsScreen from './pages/NotificationsScreen'
import NotificationSettingsScreen from './pages/NotificationSettingsScreen'
import HelpScreen from './pages/HelpScreen'
import TermsScreen from './pages/TermsScreen'
import VideoQualityScreen from './pages/VideoQualityScreen'
import DownloadsScreen from './pages/DownloadsScreen'
import { purchasesEnabled } from './utils/platform'

export default function App() {
  return (
    <BrowserRouter>
      <div className="app-shell">
        <Routes>
          <Route path="/" element={<SplashScreen />} />
          <Route path="/onboarding" element={<OnboardingScreen />} />
          <Route path="/login" element={<LoginScreen />} />
          <Route path="/register" element={<RegisterScreen />} />
          <Route path="/forgot-password" element={<ForgotPasswordScreen />} />
          <Route path="/reset-password" element={<ResetPasswordScreen />} />
          <Route path="/home" element={<HomeScreen />} />
          <Route path="/categories" element={<CategoriesScreen />} />
          <Route path="/courses" element={<CourseListScreen />} />
          <Route path="/course/:id" element={<CourseDetailScreen />} />
          <Route path="/paywall" element={purchasesEnabled ? <PaywallScreen /> : <Navigate to="/home" replace />} />
          <Route path="/lesson/:id" element={<LessonPlayerScreen />} />
          <Route path="/my-courses" element={<MyCoursesScreen />} />
          <Route path="/certificates" element={<CertificatesScreen />} />
          <Route path="/profile" element={<ProfileScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="/checkout/:id" element={purchasesEnabled ? <CheckoutScreen /> : <Navigate to="/home" replace />} />
          <Route path="/edit-profile" element={<EditProfileScreen />} />
          <Route path="/edit-password" element={<EditPasswordScreen />} />
          <Route path="/edit-email" element={<EditEmailScreen />} />
          <Route path="/delete-account" element={<DeleteAccountScreen />} />
          <Route path="/account-deletion-info" element={<AccountDeletionInfoScreen />} />
          <Route path="/search" element={<SearchScreen />} />
          <Route path="/notifications" element={<NotificationsScreen />} />
          <Route path="/notification-settings" element={<NotificationSettingsScreen />} />
          <Route path="/help" element={<HelpScreen />} />
          <Route path="/terms" element={<TermsScreen />} />
          <Route path="/video-quality" element={<VideoQualityScreen />} />
          <Route path="/downloads" element={<DownloadsScreen />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </div>
    </BrowserRouter>
  )
}
