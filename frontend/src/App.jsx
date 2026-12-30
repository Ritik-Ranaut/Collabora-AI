import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { refreshAccessToken } from './api/client.js';
import { AppLayout } from './components/AppLayout.jsx';
import { GuestOnlyRoute, ProtectedRoute } from './components/ProtectedRoute.jsx';
import { ROLES } from './constants/roles.js';
import { AcceptInvitationPage } from './pages/AcceptInvitationPage.jsx';
import { AdminUsersPage } from './pages/AdminUsersPage.jsx';
import { AgentControlRoomPage } from './pages/AgentControlRoomPage.jsx';
import { AnalyticsPage } from './pages/AnalyticsPage.jsx';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { ExploreProblemsPage } from './pages/ExploreProblemsPage.jsx';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage.jsx';
import { KnowledgeCenterPage } from './pages/KnowledgeCenterPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { NotificationsPage } from './pages/NotificationsPage.jsx';
import { ProblemDetailPage } from './pages/ProblemDetailPage.jsx';
import { ProfilePage } from './pages/ProfilePage.jsx';
import { RegisterPage } from './pages/RegisterPage.jsx';
import { ResetPasswordPage } from './pages/ResetPasswordPage.jsx';
import { SettingsPage } from './pages/SettingsPage.jsx';
import { SolutionsPage } from './pages/SolutionsPage.jsx';
import { StatusPage } from './pages/StatusPage.jsx';
import { TasksPage } from './pages/TasksPage.jsx';
import { VerifyEmailPage } from './pages/VerifyEmailPage.jsx';
import { WorkspaceDetailPage } from './pages/WorkspaceDetailPage.jsx';
import { WorkspacesPage } from './pages/WorkspacesPage.jsx';
import { useAuthStore } from './stores/authStore.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      retry: (failureCount, error) => {
        if (error?.status === 401 || error?.status === 403 || error?.status === 404) {
          return false;
        }
        return failureCount < 1;
      },
    },
  },
});

function SessionBootstrap({ children }) {
  const status = useAuthStore((state) => state.status);

  useEffect(() => {
    if (status !== 'initializing') {
      return;
    }

    refreshAccessToken().catch(() => {
      // Guest user or expired refresh cookie — store is already marked unauthenticated.
    });
  }, [status]);

  return children;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <SessionBootstrap>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/" element={<StatusPage />} />
              <Route
                path="/login"
                element={
                  <GuestOnlyRoute>
                    <LoginPage />
                  </GuestOnlyRoute>
                }
              />
              <Route
                path="/register"
                element={
                  <GuestOnlyRoute>
                    <RegisterPage />
                  </GuestOnlyRoute>
                }
              />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />

              {/* Protected Application Routes */}
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/workspaces"
                element={
                  <ProtectedRoute>
                    <WorkspacesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/workspaces/:workspaceId"
                element={
                  <ProtectedRoute>
                    <WorkspaceDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/workspaces/:workspaceId/problems/:problemId"
                element={
                  <ProtectedRoute>
                    <ProblemDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/invitations/accept"
                element={
                  <ProtectedRoute>
                    <AcceptInvitationPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/problems"
                element={
                  <ProtectedRoute>
                    <ExploreProblemsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/agents"
                element={
                  <ProtectedRoute>
                    <AgentControlRoomPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/knowledge"
                element={
                  <ProtectedRoute>
                    <KnowledgeCenterPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/solutions"
                element={
                  <ProtectedRoute>
                    <SolutionsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/tasks"
                element={
                  <ProtectedRoute>
                    <TasksPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/analytics"
                element={
                  <ProtectedRoute>
                    <AnalyticsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/notifications"
                element={
                  <ProtectedRoute>
                    <NotificationsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/profile"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute>
                    <SettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/users"
                element={
                  <ProtectedRoute roles={[ROLES.PLATFORM_ADMIN, ROLES.WORKSPACE_ADMIN]}>
                    <AdminUsersPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </SessionBootstrap>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
