import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { supabaseConfigured } from './lib/supabase';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import SubjectPage from './pages/SubjectPage';
import CategoryPage from './pages/CategoryPage';
import RevisionPage from './pages/RevisionPage';
import TasksPage from './pages/TasksPage';
import InterviewPrepPage from './pages/InterviewPrepPage';
import CodingPage from './pages/CodingPage';
import LibraryPage from './pages/LibraryPage';
import CapturePage from './pages/CapturePage';
import SharedFolderPage from './pages/SharedFolderPage';

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div className="auth-page">
        <p className="loading-text">Loading...</p>
      </div>
    );
  }
  if (!user) {
    const from = `${location.pathname}${location.search || ''}`;
    return <Navigate to="/login" state={{ from }} replace />;
  }
  return children;
}

function PublicRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to="/dashboard" replace />;
  return children;
}

const guard = (el) => <ProtectedRoute>{el}</ProtectedRoute>;

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
      <Route path="/register" element={<PublicRoute><Register /></PublicRoute>} />
      <Route path="/share/:token" element={<SharedFolderPage />} />
      <Route path="/dashboard" element={guard(<Dashboard />)} />
      <Route path="/library" element={guard(<LibraryPage />)} />
      <Route path="/capture" element={guard(<CapturePage />)} />
      <Route path="/subjects/:subjectId" element={guard(<SubjectPage />)} />
      <Route path="/categories/:categoryId" element={guard(<CategoryPage />)} />
      <Route path="/revision" element={guard(<RevisionPage />)} />
      <Route path="/prep" element={guard(<InterviewPrepPage />)} />
      <Route path="/coding" element={guard(<CodingPage />)} />
      <Route path="/tasks" element={guard(<TasksPage />)} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      {!supabaseConfigured && (
        <div className="alert" style={{ margin: '16px auto', maxWidth: 960 }} role="alert">
          Supabase isn&apos;t configured. Copy <code>client/.env.example</code> to <code>client/.env</code> and fill in your project URL and anon key.
        </div>
      )}
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
