/** Sprint contracts and rules shared by apps/api and apps/web. */
import { hasAtLeastRole, WorkspaceRole } from './workspaces';

/** Lifecycle, in order. Must match the Prisma `SprintStatus` enum. */
export const SPRINT_STATUSES = ['PLANNED', 'ACTIVE', 'COMPLETED'] as const;
export type SprintStatus = (typeof SPRINT_STATUSES)[number];

export const SPRINT_NAME_MAX_LENGTH = 100;
export const SPRINT_GOAL_MAX_LENGTH = 500;
/** Default length offered when starting a sprint. */
export const DEFAULT_SPRINT_DAYS = 14;
/** Upper bound on a sprint's length, so a typo like 2062 is caught. */
export const MAX_SPRINT_DAYS = 90;

export interface SprintDto {
  id: string;
  projectId: string;
  /** Per-project sequence: Sprint 1, 2, ... */
  number: number;
  name: string;
  goal: string | null;
  status: SprintStatus;
  /** Calendar dates as `YYYY-MM-DD`, or null while unplanned. */
  startDate: string | null;
  endDate: string | null;
  /** ISO 8601 timestamps of the actual start/completion. */
  startedAt: string | null;
  completedAt: string | null;
  /** Tasks currently in the sprint, and how many of them are DONE. */
  taskCount: number;
  doneCount: number;
}

export interface CreateSprintRequest {
  /** Defaults to "<project key> Sprint <n>". */
  name?: string;
  goal?: string | null;
  startDate?: string | null;
  endDate?: string | null;
}

export interface UpdateSprintRequest {
  name?: string;
  /** `null` clears it. */
  goal?: string | null;
  startDate?: string | null;
  endDate?: string | null;
}

/** Starting fixes the dates; the goal can be set at the same time. */
export interface StartSprintRequest {
  startDate: string;
  endDate: string;
  goal?: string | null;
}

/**
 * Unfinished tasks (anything not DONE) leave the completed sprint:
 * to a PLANNED sprint of the same project, or to the backlog when null.
 */
export interface CompleteSprintRequest {
  moveOpenTasksTo: string | null;
}

/** Members plan, start and complete sprints; viewers only look. */
export function canManageSprints(role: WorkspaceRole): boolean {
  return hasAtLeastRole(role, 'MEMBER');
}

/** Deleting a sprint is destructive for planning, so admins only. */
export function canDeleteSprint(role: WorkspaceRole): boolean {
  return hasAtLeastRole(role, 'ADMIN');
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date written as `YYYY-MM-DD` (rejects 2026-02-30). */
export function isDateOnly(value: string): boolean {
  const match = DATE_ONLY.exec(value);
  if (!match) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && toDateOnly(date) === value;
}

/** UTC calendar date of a timestamp, as `YYYY-MM-DD`. */
export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` plus `days` calendar days. */
export function addDays(dateOnly: string, days: number): string {
  const date = new Date(`${dateOnly}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return toDateOnly(date);
}

/** Whole days from `from` to `to` (both `YYYY-MM-DD`); negative if `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const ms =
    new Date(`${to}T00:00:00Z`).getTime() -
    new Date(`${from}T00:00:00Z`).getTime();
  return Math.round(ms / 86_400_000);
}

/** Why a start/end pair is unacceptable, or null when it is fine. */
export function sprintDatesError(
  startDate: string,
  endDate: string,
): string | null {
  if (!isDateOnly(startDate) || !isDateOnly(endDate)) {
    return 'Dates must be real dates in YYYY-MM-DD format';
  }
  const length = daysBetween(startDate, endDate);
  if (length < 1) {
    return 'The end date must be after the start date';
  }
  if (length > MAX_SPRINT_DAYS) {
    return `A sprint can last at most ${MAX_SPRINT_DAYS} days`;
  }
  return null;
}

/** Days until the sprint ends, counted from `today` (0 = ends today, <0 = overdue). */
export function sprintDaysLeft(
  sprint: SprintDto,
  today: string,
): number | null {
  return sprint.endDate ? daysBetween(today, sprint.endDate) : null;
}

/** "PLANNED/ACTIVE first by number, then COMPLETED newest first": the planning order. */
export function sortSprints(sprints: readonly SprintDto[]): SprintDto[] {
  const rank: Record<SprintStatus, number> = {
    ACTIVE: 0,
    PLANNED: 1,
    COMPLETED: 2,
  };
  return [...sprints].sort((a, b) =>
    rank[a.status] !== rank[b.status]
      ? rank[a.status] - rank[b.status]
      : a.status === 'COMPLETED'
        ? b.number - a.number
        : a.number - b.number,
  );
}
