import { useEffect } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import RequireAuth from './components/RequireAuth';
import Login from './pages/Login';
import Projects from './pages/Projects';
import Project from './pages/Project';
import TablePage from './pages/TablePage';
import Settings from './pages/Settings';

export default function App() {
  const navigate = useNavigate();
  useEffect(() => {
    const onExpired = () => navigate('/login', { replace: true });
    window.addEventListener('session-expired', onExpired);
    return () => window.removeEventListener('session-expired', onExpired);
  }, [navigate]);

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth />}>
        <Route path="/" element={<Projects />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/p/:projectId" element={<Project />} />
        <Route path="/t/:projectId/:tableId" element={<TablePage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
