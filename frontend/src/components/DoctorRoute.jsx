import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export default function DoctorRoute({ children }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/auth" replace />;
  if (user.role !== 'doctor') return <Navigate to="/" replace />;
  return children;
}
