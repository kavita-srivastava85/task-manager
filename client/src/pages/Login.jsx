import { Navigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';

/** Legacy /login and /admin/login routes funnel into the single entry at `/`. */
export default function Login() {
  const { user } = useAuth();
  if (user) return <Navigate to="/discussions" replace />;
  return <Navigate to="/" replace />;
}
