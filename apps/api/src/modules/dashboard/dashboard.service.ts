import { Injectable } from '@nestjs/common';
import {
  DASHBOARD_ACTIVITY_LIMIT,
  DASHBOARD_MY_TASKS_LIMIT,
  DASHBOARD_PROJECTS_LIMIT,
  DASHBOARD_TREND_DAYS,
  DashboardActivityDto,
  DashboardDto,
  DashboardProjectDto,
  DashboardTrendPoint,
  emptyPriorityCounts,
  emptyStatusCounts,
  StatusCounts,
} from '@teamflow/shared';
import { toActivityDto } from '../activity/activity.service';
import {
  DashboardActivityRow,
  DashboardRepository,
  MyTaskRow,
  ProjectStatusCount,
  ProjectSummary,
} from './dashboard.repository';

const DAY_MS = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" of a timestamp, in UTC. */
function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Builds the signed-in user's overview across every workspace they belong to.
 *
 * WHY one endpoint instead of the browser calling the existing list endpoints: a
 * user with 5 workspaces and 20 projects would need dozens of requests, and the
 * browser would download every task just to count them. Here the database counts,
 * and one small JSON response comes back.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly repo: DashboardRepository) {}

  async get(userId: string, now: Date = new Date()): Promise<DashboardDto> {
    const memberships = await this.repo.memberships(userId);
    // Tenancy boundary: only workspaces the user is a member of are ever queried.
    const workspaceIds = memberships.map((m) => m.workspace.id);
    const trendStart = this.trendStart(now);

    if (workspaceIds.length === 0) {
      return this.empty(now);
    }

    // Independent queries: run them concurrently instead of one after another.
    const [
      byWorkspace,
      byProject,
      byPriority,
      projects,
      assignedToMe,
      myTasks,
      activity,
      completions,
    ] = await Promise.all([
      this.repo.countByWorkspaceAndStatus(workspaceIds),
      this.repo.countByProjectAndStatus(workspaceIds),
      this.repo.countOpenByPriority(workspaceIds),
      this.repo.projects(workspaceIds),
      this.repo.countOpenAssignedTo(userId, workspaceIds),
      this.repo.openTasksAssignedTo(
        userId,
        workspaceIds,
        DASHBOARD_MY_TASKS_LIMIT,
      ),
      this.repo.recentActivity(workspaceIds, DASHBOARD_ACTIVITY_LIMIT),
      this.repo.completionTimes(workspaceIds, trendStart),
    ]);

    const tasksByStatus = emptyStatusCounts();
    const statusByWorkspace = new Map<string, StatusCounts>();
    for (const row of byWorkspace) {
      tasksByStatus[row.status] += row.count;
      const counts =
        statusByWorkspace.get(row.workspaceId) ?? emptyStatusCounts();
      counts[row.status] += row.count;
      statusByWorkspace.set(row.workspaceId, counts);
    }

    const openTasksByPriority = emptyPriorityCounts();
    for (const row of byPriority) {
      openTasksByPriority[row.priority] = row.count;
    }

    const totalTasks = Object.values(tasksByStatus).reduce((a, b) => a + b, 0);
    const workspaceNames = new Map(
      memberships.map((m) => [m.workspace.id, m.workspace.name]),
    );

    return {
      totals: {
        workspaces: memberships.length,
        projects: projects.length,
        tasks: totalTasks,
        openTasks: totalTasks - tasksByStatus.DONE,
        completedTasks: tasksByStatus.DONE,
        assignedToMe,
      },
      tasksByStatus,
      openTasksByPriority,
      workspaces: memberships.map((m) => ({
        id: m.workspace.id,
        name: m.workspace.name,
        role: m.role,
        memberCount: m.workspace._count.memberships,
        projectCount: m.workspace._count.projects,
        tasksByStatus:
          statusByWorkspace.get(m.workspace.id) ?? emptyStatusCounts(),
      })),
      projects: this.busiestProjects(projects, byProject, workspaceNames),
      myTasks: myTasks.map(toMyTaskDto),
      recentActivity: activity.map(toDashboardActivityDto),
      completedTrend: this.trend(completions, now),
    };
  }

  private busiestProjects(
    projects: ProjectSummary[],
    counts: ProjectStatusCount[],
    workspaceNames: Map<string, string>,
  ): DashboardProjectDto[] {
    const totals = new Map<string, { total: number; done: number }>();
    for (const row of counts) {
      const t = totals.get(row.projectId) ?? { total: 0, done: 0 };
      t.total += row.count;
      if (row.status === 'DONE') {
        t.done += row.count;
      }
      totals.set(row.projectId, t);
    }

    return projects
      .map((p) => {
        const t = totals.get(p.id) ?? { total: 0, done: 0 };
        return {
          id: p.id,
          workspaceId: p.workspaceId,
          workspaceName: workspaceNames.get(p.workspaceId) ?? '',
          key: p.key,
          name: p.name,
          totalTasks: t.total,
          completedTasks: t.done,
        };
      })
      .sort(
        (a, b) =>
          b.totalTasks - b.completedTasks - (a.totalTasks - a.completedTasks) ||
          a.name.localeCompare(b.name),
      )
      .slice(0, DASHBOARD_PROJECTS_LIMIT);
  }

  /** Midnight UTC of the first day in the trend window. */
  private trendStart(now: Date): Date {
    const today = new Date(`${utcDay(now)}T00:00:00.000Z`);
    return new Date(today.getTime() - (DASHBOARD_TREND_DAYS - 1) * DAY_MS);
  }

  /** One point per day, oldest first, including days with zero completions. */
  private trend(completions: Date[], now: Date): DashboardTrendPoint[] {
    const start = this.trendStart(now).getTime();
    const points: DashboardTrendPoint[] = Array.from(
      { length: DASHBOARD_TREND_DAYS },
      (_, i) => ({ date: utcDay(new Date(start + i * DAY_MS)), completed: 0 }),
    );
    const byDate = new Map(points.map((p) => [p.date, p]));
    for (const time of completions) {
      const point = byDate.get(utcDay(time));
      if (point) {
        point.completed += 1;
      }
    }
    return points;
  }

  private empty(now: Date): DashboardDto {
    return {
      totals: {
        workspaces: 0,
        projects: 0,
        tasks: 0,
        openTasks: 0,
        completedTasks: 0,
        assignedToMe: 0,
      },
      tasksByStatus: emptyStatusCounts(),
      openTasksByPriority: emptyPriorityCounts(),
      workspaces: [],
      projects: [],
      myTasks: [],
      recentActivity: [],
      completedTrend: this.trend([], now),
    };
  }
}

function toMyTaskDto(row: MyTaskRow): DashboardDto['myTasks'][number] {
  return {
    id: row.id,
    key: `${row.project.key}-${row.number}`,
    title: row.title,
    status: row.status,
    priority: row.priority,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    projectName: row.project.name,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDashboardActivityDto(
  row: DashboardActivityRow,
): DashboardActivityDto {
  return {
    ...toActivityDto(row),
    workspaceId: row.workspaceId,
    projectName: row.project.name,
  };
}
