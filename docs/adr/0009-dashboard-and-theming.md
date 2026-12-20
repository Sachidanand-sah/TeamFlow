# ADR 0009: Cross-workspace dashboard and user-selectable theme

- Status: Accepted
- Date: 2026-12-19

## Context

Users wanted one place to see everything (open work, progress, what is assigned to
them, recent activity) across all their workspaces, and a dark mode they can choose
rather than one that only follows the OS.

## Decision

### Dashboard: one aggregate endpoint

`GET /api/dashboard` (module `dashboard`) returns a `DashboardDto` built from a few
`groupBy`/`count` queries run in parallel.

- **Why not reuse the list endpoints from the browser?** A user with N workspaces and
  M projects would need dozens of requests and would download every task only to
  count them. Counting in PostgreSQL returns a handful of rows regardless of size.
- **Tenancy:** the route takes no workspace id. The service loads the caller's own
  memberships and passes only those ids to the repository, so there is nothing to
  forge. That is also why it has no `WorkspaceRoleGuard`: every role, VIEWER included,
  already has read access to the workspaces it belongs to. The global JWT guard
  still applies.
- **Completion trend** counts `TASK_MOVED` activity entries whose `data.to` is `DONE`
  (JSON-path filter), bucketed per UTC day. A task moved to Done twice counts twice;
  acceptable for a trend line.
- Lists are capped (`DASHBOARD_*_LIMIT` in `@teamflow/shared`) so the response stays small.

### Theme: tokens switched by one attribute

- `<html data-theme="light|dark">` selects the token set in `styles.scss`; components
  read only tokens, so none of them knows about themes.
- `ThemeService` holds the preference (`light | dark | system`) in a signal and
  persists it in `localStorage` (a UI setting, not a secret; auth tokens never go there).
- `public/theme-init.js` applies the theme before Angular boots to avoid a white
  flash. It is a separate file, not an inline script, because the CSP allows only
  same-origin scripts (`script-src 'self'`); weakening the CSP for this was rejected.
- Task-status colours were replaced with a colour-blind-safe set validated for both
  themes (the old gray "To do" read as missing data), and every chart also prints its
  numbers, so colour is never the only cue.

## Consequences

- New dashboard figures should be added as aggregate queries in `DashboardRepository`,
  always taking the membership-derived `workspaceIds`.
- The dashboard is loaded on navigation; it does not live-update over WebSockets yet.
