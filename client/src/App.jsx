import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { appBase } from './api';
import { AuthProvider, useAuth } from './AuthContext';
import { Shell } from './components';
import { MessageProvider } from './MessageDialog';
import Welcome from './pages/Welcome';
import AdminHome from './pages/AdminHome';
import AdminSignup from './pages/AdminSignup';
import Login from './pages/Login';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import Feed from './pages/Feed';
import Thread from './pages/Thread';
import Employees from './pages/Employees';
import Profile from './pages/Profile';
import Overview from './pages/Overview';
import Articles from './pages/Articles';
import ArticleDetail from './pages/ArticleDetail';
import Approvals from './pages/Approvals';
import Rewards from './pages/Rewards';
import Thoughts from './pages/Thoughts';

function Protected({ children, adminOnly = false }) {
  const { user, loading, logout } = useAuth();
  if (loading) {
    return (
      <div className="auth-page compact">
        <p className="muted">Loading…</p>
      </div>
    );
  }
  if (!user) return <Navigate to="/" replace />;
  if (adminOnly && user.role !== 'admin') {
    return <Navigate to="/home" replace />;
  }
  return (
    <Shell user={user} onLogout={logout}>
      {children}
    </Shell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MessageProvider>
        <BrowserRouter basename={appBase || '/'}>
        <Routes>
          <Route path="/" element={<Welcome />} />
          <Route path="/admin" element={<AdminHome />} />
          <Route path="/admin/signup" element={<AdminSignup />} />
          <Route path="/admin/login" element={<Login mode="admin" />} />
          <Route path="/employee/login" element={<Navigate to="/login" replace />} />
          <Route path="/login" element={<Login mode="any" />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route
            path="/discussions"
            element={
              <Protected>
                <Feed />
              </Protected>
            }
          />
          <Route
            path="/home"
            element={
              <Protected>
                <Overview />
              </Protected>
            }
          />
          <Route path="/overview" element={<Navigate to="/home" replace />} />
          <Route
            path="/articles"
            element={
              <Protected>
                <Articles />
              </Protected>
            }
          />
          <Route
            path="/articles/:id"
            element={
              <Protected>
                <ArticleDetail />
              </Protected>
            }
          />
          <Route
            path="/rewards"
            element={
              <Protected>
                <Rewards />
              </Protected>
            }
          />
          <Route
            path="/rewards/:key"
            element={
              <Protected>
                <Rewards />
              </Protected>
            }
          />
          <Route
            path="/thoughts"
            element={
              <Protected>
                <Thoughts />
              </Protected>
            }
          />
          <Route path="/chat" element={<Navigate to="/discussions" replace />} />
          <Route
            path="/posts/:id"
            element={
              <Protected>
                <Thread />
              </Protected>
            }
          />
          <Route path="/account" element={<Navigate to="/home" replace />} />
          <Route
            path="/profile/:id"
            element={
              <Protected>
                <Profile />
              </Protected>
            }
          />
          <Route
            path="/admin/employees"
            element={
              <Protected adminOnly>
                <Employees />
              </Protected>
            }
          />
          <Route
            path="/admin/approvals"
            element={
              <Protected adminOnly>
                <Approvals />
              </Protected>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      </MessageProvider>
    </AuthProvider>
  );
}
