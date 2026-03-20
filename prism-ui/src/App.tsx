import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import type { ReactElement } from 'react';
import { AuthProvider, useAuth } from './auth/AuthContext';
import Callback from './auth/Callback';
import Login from './pages/Login';
import StudentDashboard from './pages/StudentDashboard';
import HodDashboard from './pages/HodDashboard';
import AdminDashboard from './pages/AdminDashboard';

function RoleGuard({ allowed, children }: { allowed: string[]; children: ReactElement }) {
  const { token, role } = useAuth();
  console.log(`[RoleGuard] Checking path: ${window.location.pathname} | Role: ${role} | Token: ${token ? 'YES' : 'NO'}`);
  
  if (!token) {
    console.warn('[RoleGuard] No token found, redirecting to login');
    return <Navigate to="/" replace />;
  }
  if (!allowed.includes(role ?? '')) {
    console.warn(`[RoleGuard] Role "${role}" not in allowed list [${allowed}], redirecting to login`);
    return <Navigate to="/" replace />;
  }
  return children;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Login />} />
      <Route path="/callback" element={<Callback />} />
      <Route
        path="/student"
        element={
          <RoleGuard allowed={['STUDENT']}>
            <StudentDashboard />
          </RoleGuard>
        }
      />
      <Route
        path="/hod"
        element={
          <RoleGuard allowed={['HOD']}>
            <HodDashboard />
          </RoleGuard>
        }
      />
      <Route
        path="/admin"
        element={
          <RoleGuard allowed={['ADMIN']}>
            <AdminDashboard />
          </RoleGuard>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
