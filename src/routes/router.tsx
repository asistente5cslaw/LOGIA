import { createBrowserRouter } from 'react-router-dom';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { AuthLayout } from '@/layouts/AuthLayout';
import { AppLayout } from '@/layouts/AppLayout';

import { LandingPage } from '@/pages/LandingPage';
import { LoginPage } from '@/pages/LoginPage';
import { RegisterPage } from '@/pages/RegisterPage';
import { RegisterConfirmationPage } from '@/pages/RegisterConfirmationPage';
import { DashboardPage } from '@/pages/app/DashboardPage';
import { CalendarPage } from '@/pages/app/CalendarPage';
import { MinutesPage } from '@/pages/app/MinutesPage';
import { AttendancePage } from '@/pages/app/AttendancePage';
import { MembersPage } from '@/pages/app/MembersPage';
import { SettingsPage } from '@/pages/app/SettingsPage';
import { NotificationsPage } from '@/pages/app/NotificationsPage';
import { BienGeneralPage } from '@/pages/app/BienGeneralPage';
import { ConvocationsPage } from '@/pages/app/ConvocationsPage';
import { BalancesPage } from '@/pages/app/BalancesPage';
import { ErrorPage } from '@/pages/ErrorPage';

export const router = createBrowserRouter([
  { path: '/', element: <LandingPage />, errorElement: <ErrorPage /> },
  {
    element: <AuthLayout />,
    errorElement: <ErrorPage />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/registro', element: <RegisterPage /> },
      { path: '/registro/confirmacion', element: <RegisterConfirmationPage /> },
    ],
  },
  {
    path: '/app',
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    errorElement: <ErrorPage />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'calendario', element: <CalendarPage /> },
      { path: 'convocatorias', element: <ConvocationsPage /> },
      { path: 'actas', element: <MinutesPage /> },
      { path: 'asistencia', element: <AttendancePage /> },
      { path: 'miembros', element: <MembersPage /> },
      { path: 'ajustes', element: <SettingsPage /> },
      { path: 'notificaciones', element: <NotificationsPage /> },
      { path: 'bien-general', element: <BienGeneralPage /> },
      { path: 'saldos', element: <BalancesPage /> },
    ],
  },
  // Catch-all: cualquier ruta desconocida
  { path: '*', element: <ErrorPage /> },
]);
