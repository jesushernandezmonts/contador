
import React from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth, homeRouteForRole } from './hooks/useAuth'
import { ProtectedRoute } from './components/ProtectedRoute'
import AppLayout from './components/AppLayout'

import Login from './pages/Login'
import ForgotPassword from './pages/ForgotPassword'

import DashboardPage from './modules/dashboards/DashboardPage'
import UsersPage from './modules/users/UsersPage'
import TrackedAppsPage from './modules/activities/TrackedAppsPage'
import ActivityHistoryPage from './modules/activities/ActivityHistoryPage'
import CaptureSettingsPage from './modules/activities/CaptureSettingsPage'
import SuggestionsPage from './modules/suggestions/SuggestionsPage'
import ClientsPage from './modules/clients/ClientsPage'
import ProjectsPage from './modules/projects/ProjectsPage'
import ProjectDetailPage from './modules/projects/ProjectDetailPage'
import TeamDashboardPage from './modules/dashboards/TeamDashboardPage'
import TeamMemberPage from './modules/dashboards/TeamMemberPage'
import RatesPage from './modules/billing/RatesPage'
import CostsPage from './modules/billing/CostsPage'
import TasksPage from './modules/tasks/TasksPage'
import KanbanPage from './modules/tasks/KanbanPage'
import TaskDetailPage from './modules/tasks/TaskDetailPage'
import TimeTrackerPage from './modules/timeTracker/TimeTrackerPage'
import ObligationsPage from './modules/obligations/ObligationsPage'
import NotificationsPage from './modules/notifications/NotificationsPage'
import ReportsPage from './modules/reports/ReportsPage'
import PanelUserPage from './modules/panel_user/PanelUser'
import FiscalCalendarPage from './modules/calendar/FiscalCalendarPage'
import TimeTrackerV2Page from './modules/timeTrackerV2/TimeTrackerV2Page'

function RootRedirect() {
  const { profile, loading } = useAuth()

  if (loading) {
    return <div className="page-loading">Cargando…</div>
  }

  return <Navigate to={homeRouteForRole(profile?.role)} replace />
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/" element={<RootRedirect />} />

          {/* ===== OPERATOR ===== */}
          <Route
            path="/operator"
            element={
              <ProtectedRoute allowedRoles={['OPERATOR']}>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="tasks" element={<TasksPage onlyMine />} />
            <Route path="kanban" element={<KanbanPage onlyMine />} />
            <Route path="tasks/:taskId" element={<TaskDetailPage />} />
            <Route path="time-tracker" element={<TimeTrackerPage />} />
            <Route path="time-tracker-v2" element={<TimeTrackerV2Page />} />
            <Route path="activities" element={<ActivityHistoryPage />} />
            <Route path="suggestions" element={<SuggestionsPage />} />
            <Route path="capture" element={<CaptureSettingsPage />} />
            <Route path="obligations" element={<ObligationsPage />} />
            <Route path="calendar" element={<FiscalCalendarPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="panel-user" element={<PanelUserPage
                  isForced={false}
                  onSuccessChange={() => {}}
            />}
            />
          </Route>

          {/* ===== SUPERVISOR ===== */}
          <Route
            path="/supervisor"
            element={
              <ProtectedRoute allowedRoles={['SUPERVISOR']}>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="clients" element={<ClientsPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="projects/:projectId" element={<ProjectDetailPage />} />
            <Route path="team" element={<TeamDashboardPage />} />
            <Route path="team/:userId" element={<TeamMemberPage />} />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="kanban" element={<KanbanPage />} />
            <Route path="tasks/:taskId" element={<TaskDetailPage />} />
            <Route path="time-tracker" element={<TimeTrackerPage />} />
            <Route path="time-tracker-v2" element={<TimeTrackerV2Page />} />
            <Route path="activities" element={<ActivityHistoryPage />} />
            <Route path="suggestions" element={<SuggestionsPage />} />
            <Route path="capture" element={<CaptureSettingsPage />} />
            <Route path="obligations" element={<ObligationsPage />} />
            <Route path="calendar" element={<FiscalCalendarPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="panel-user" element={<PanelUserPage
                  isForced={false}
                  onSuccessChange={() => {}}
            />}
            />
          </Route>

          {/* ===== ADMIN ===== */}
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['SUPERUSER', 'ADMIN']}>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="users" element={<UsersPage />} />
            <Route path="rates" element={<RatesPage />} />
            <Route path="costs" element={<CostsPage />} />
            <Route path="tracked-apps" element={<TrackedAppsPage />} />
            <Route path="clients" element={<ClientsPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="projects/:projectId" element={<ProjectDetailPage />} />
            <Route path="team" element={<TeamDashboardPage />} />
            <Route path="team/:userId" element={<TeamMemberPage />} />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="kanban" element={<KanbanPage />} />
            <Route path="tasks/:taskId" element={<TaskDetailPage />} />
            <Route path="time-tracker" element={<TimeTrackerPage />} />
            <Route path="time-tracker-v2" element={<TimeTrackerV2Page />} />
            <Route path="activities" element={<ActivityHistoryPage />} />
            <Route path="suggestions" element={<SuggestionsPage />} />
            <Route path="capture" element={<CaptureSettingsPage />} />
            <Route path="obligations" element={<ObligationsPage />} />
            <Route path="calendar" element={<FiscalCalendarPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="panel-user" element={<PanelUserPage
                  isForced={false}
                  onSuccessChange={() => {}}
            />}
            />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
