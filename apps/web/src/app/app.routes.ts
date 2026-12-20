import { Route } from '@angular/router';
import { authGuard, guestGuard } from './core/auth/auth.guards';

// Pages are lazy-loaded so each feature ships in its own bundle.
export const appRoutes: Route[] = [
  {
    path: 'login',
    canActivate: [guestGuard],
    title: 'Sign in · TeamFlow',
    loadComponent: () =>
      import('./features/auth/login/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    title: 'Create account · TeamFlow',
    loadComponent: () =>
      import('./features/auth/register/register.page').then(
        (m) => m.RegisterPage,
      ),
  },
  {
    path: 'forgot-password',
    canActivate: [guestGuard],
    title: 'Forgot password · TeamFlow',
    loadComponent: () =>
      import('./features/auth/forgot-password/forgot-password.page').then(
        (m) => m.ForgotPasswordPage,
      ),
  },
  {
    path: 'reset-password',
    canActivate: [guestGuard],
    title: 'Choose a new password · TeamFlow',
    loadComponent: () =>
      import('./features/auth/reset-password/reset-password.page').then(
        (m) => m.ResetPasswordPage,
      ),
  },
  {
    // Everything below needs a session; the guard on the parent covers all children.
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./core/layout/shell').then((m) => m.Shell),
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'Dashboard · TeamFlow',
        loadComponent: () =>
          import('./features/dashboard/dashboard.page').then(
            (m) => m.DashboardPage,
          ),
      },
      {
        path: 'workspaces',
        title: 'Workspaces · TeamFlow',
        loadComponent: () =>
          import('./features/workspaces/workspace-list/workspace-list.page').then(
            (m) => m.WorkspaceListPage,
          ),
      },
      {
        path: 'workspaces/:workspaceId',
        title: 'Workspace · TeamFlow',
        loadComponent: () =>
          import('./features/workspaces/workspace-detail/workspace-detail.page').then(
            (m) => m.WorkspaceDetailPage,
          ),
      },
      {
        path: 'workspaces/:workspaceId/projects/:projectId',
        title: 'Project · TeamFlow',
        loadComponent: () =>
          import('./features/projects/project-detail/project-detail.page').then(
            (m) => m.ProjectDetailPage,
          ),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
