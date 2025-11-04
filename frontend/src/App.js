import { BrowserRouter, Routes, Route } from "react-router-dom";

import { AuthProvider } from "./contexts/AuthContext";
import ProtectedRoute from "./components/ProtectedRoute";
import DoctorRoute from "./components/DoctorRoute";

import LandingPage from "./pages/LandingPage";
import AuthPage from "./pages/AuthPage";
import ChatDashboard from "./pages/ChatDashboard";
import ChatPage from "./pages/ChatPage";
import SummaryPage from "./pages/SummaryPage";

import DoctorAuthPage from "./pages/DoctorAuthPage";
import DoctorDashboard from "./pages/DoctorDashboard";
import DoctorReviewPage from "./pages/DoctorReviewPage";
import ThankYouPage from "./pages/ThankYouPage";

import "./App.css";

import { Toaster } from 'sonner'; // NEW: Import for global toasts (install sonner if missing: npm install sonner)

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          {/* Public Routes */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/doctor-auth" element={<DoctorAuthPage />} />
          <Route path="/thank-you" element={<ThankYouPage />} />

          {/* Protected Patient Routes */}
          <Route
            path="/chat-dashboard"
            element={
              <ProtectedRoute>
                <ChatDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/chat/:conversationId"
            element={
              <ProtectedRoute>
                <ChatPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/summary/:conversationId"
            element={
              <ProtectedRoute>
                <SummaryPage />
              </ProtectedRoute>
            }
          />

          {/* Doctor Protected Routes */}
          <Route
            path="/doctor/dashboard"
            element={
              <ProtectedRoute>
                <DoctorRoute>
                  <DoctorDashboard />
                </DoctorRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/doctor/patient/:conversationId"
            element={
              <ProtectedRoute>
                <DoctorRoute>
                  <DoctorReviewPage />
                </DoctorRoute>
              </ProtectedRoute>
            }
          />
        </Routes>
        {/* NEW: Global Toaster for sonner toasts (shows popups on any page) */}
        <Toaster 
          position="top-right"  // Popup corner: top-right, bottom-center, etc.
          richColors  // Optional: colorful (green success, red error)
          toastOptions={{ 
            duration: 4000,  // Show 4 seconds; adjust for longer/shorter
            style: { background: 'white', color: '#333' }  // Optional: custom styling
          }} 
        />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
