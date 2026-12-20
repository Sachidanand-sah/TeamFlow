# 0011. Sprints

- Status: accepted
- Date: 2026-12-20

## Context

Teams want to plan work in time-boxed iterations: pick tasks from a backlog into a
sprint, start it with dates and a goal, watch progress, and close it while carrying
unfinished work forward. Until now a project had one flat Kanban board.

Constraints:

- Projects that never use sprints must keep working exactly as before.
- Task positions are already ordered per column and protected by a project-row
  lock; sprints must not break that ordering.
- Several people may plan or start sprints at the same moment.

## Decision

**Model.** A `Sprint` belongs to a project and has a per-project `number`, a `name`
(default `"<KEY> Sprint <n>"`), an optional `goal`, calendar `startDate`/`endDate`
(Postgres `DATE`, sent as `YYYY-MM-DD`), and a status `PLANNED → ACTIVE →
COMPLETED`. `Task.sprintId` is nullable: `null` means the backlog. Deleting a
sprint sets its tasks' `sprintId` to null at the database level as a safety net,
but the API re-appends them to the backlog itself so positions stay dense.

**Ordering.** A column is now _(project, sprint, status)_. Creating, moving and
re-assigning a task compute positions within that scope; the shared `moveTask`
helper is given only the tasks of one sprint.

**One active sprint per project**, enforced in a transaction that first locks the
project row (`SELECT … FOR UPDATE`), the same lock task moves take. WHY: a partial
unique index would also work, but the lock serialises sprint numbering, the
"one active" rule and the task re-positioning of _complete_ in one place, with
clear 409 errors instead of constraint violations.

**Lifecycle as actions, not a writable `status`.**
`POST …/sprints/:id/start { startDate, endDate, goal? }` and
`POST …/sprints/:id/complete { moveOpenTasksTo: sprintId | null }` have
preconditions (only a planned sprint starts; only the active one completes) and
side effects. Completing keeps DONE tasks in the sprint (its history) and appends
the open ones, in board order, to the backlog or to a _planned_ sprint.
A completed sprint is read-only and cannot receive tasks.

**Permissions.** Viewers read; members (who already edit tasks) create, edit,
start and complete sprints and move tasks between them; only admins delete a
sprint, because that silently reshuffles everyone's plan.

**Validation.** Dates must be real `YYYY-MM-DD` dates; end after start; at most
90 days. An active sprint always has both dates. Every task's `sprintId` from the
client is checked to be an open sprint of the same project and workspace, so a
task cannot be filed into another tenant's sprint.

**Realtime.** Every sprint change publishes `sprints.changed`; open boards reload
sprints and tasks (completion moves many tasks, so a reload is simpler and safer
than patching).

**UI.** The board shows the active sprint's tasks, with a header (dates, days
left, goal, live progress bar, _Complete sprint_). Without an active sprint it
shows the backlog, so non-sprint projects look unchanged. A _Backlog & sprints_
tab lists open sprints and the backlog with a "move to" select per task, and
forms to create, edit, start and delete sprints. The task panel gains a Sprint
select.

## Consequences

- One more query per board load (`GET …/sprints`), small.
- Story points, burndown charts and per-person workload are deliberately left to
  later changes; `taskCount`/`doneCount` on `SprintDto` are the first progress
  signal and are computed with a single `groupBy`.
- Moving tasks between sprints is done with a select rather than drag and drop
  between lists, which keeps it accessible and simple; drag-and-drop planning can
  be added later on top of the same API.
