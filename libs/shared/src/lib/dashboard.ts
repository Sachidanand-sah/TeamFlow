/** Dashboard contracts shared by apps/api and apps/web. */
import { ActivityDto } from './activity';
import { TaskPriority, TaskStatus } from './tasks';
import { WorkspaceRole } from './workspaces';

/** How many days the "completed" trend covers, today included. */
export const DASHBOARD_TREND_DAYS = 14;
/** At most this many of "my open tasks" are returned, most urgent first. */
export const DASHBOARD_MY_TASKS_LIMIT = 8;
/** At most this many projects are returned, busiest first. */
export const DASHBOARD_PROJECTS_LIMIT = 8;
/** At most this many recent activity entries are returned. */
export const DASHBOARD_ACTIVITY_LIMIT = 12;

export type StatusCounts = Record<TaskStatus, number>;
export type PriorityCounts = Record<TaskPriority, number>;

export interface DashboardTotals {
  workspaces: number;
  projects: number;
  tasks: number;
  /** Tasks not in DONE. */
  openTasks: number;
  completedTasks: number;
  /** Open tasks assigned to the current user. */
  assignedToMe: number;
}

export interface DashboardWorkspaceDto {
  id: string;
  name: string;
  role: WorkspaceRole;
  memberCount: number;
  projectCount: number;
  tasksByStatus: StatusCounts;
}

export interface DashboardProjectDto {
  id: string;
  workspaceId: string;
  workspaceName: string;
  key: string;
  name: string;
  totalTasks: number;
  completedTasks: number;
}

export interface DashboardTaskDto {
  id: string;
  /** e.g. "WEB-12". */
  key: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  workspaceId: string;
  projectId: string;
  projectName: string;
  /** ISO 8601. */
  updatedAt: string;
}

/** An activity entry plus where it happened, since the dashboard spans workspaces. */
export type DashboardActivityDto = ActivityDto & {
  workspaceId: string;
  projectName: string;
};

export interface DashboardTrendPoint {
  /** Calendar day in UTC, "YYYY-MM-DD". */
  date: string;
  /** Tasks moved to Done that day. */
  completed: number;
}

/** Everything the signed-in user can see, summarised across all their workspaces. */
export interface DashboardDto {
  totals: DashboardTotals;
  tasksByStatus: StatusCounts;
  openTasksByPriority: PriorityCounts;
  workspaces: DashboardWorkspaceDto[];
  /** Busiest first (most open tasks), at most DASHBOARD_PROJECTS_LIMIT. */
  projects: DashboardProjectDto[];
  myTasks: DashboardTaskDto[];
  recentActivity: DashboardActivityDto[];
  /** Oldest day first, exactly DASHBOARD_TREND_DAYS points. */
  completedTrend: DashboardTrendPoint[];
}

export function emptyStatusCounts(): StatusCounts {
  return { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };
}

export function emptyPriorityCounts(): PriorityCounts {
  return { LOW: 0, MEDIUM: 0, HIGH: 0, URGENT: 0 };
}

/** Share of tasks that are done, 0-100, rounded; 0 when there are no tasks. */
export function completionPercent(completed: number, total: number): number {
  return total === 0 ? 0 : Math.round((completed / total) * 100);
}
