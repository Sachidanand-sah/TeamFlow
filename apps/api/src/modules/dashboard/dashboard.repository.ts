import { Injectable } from '@nestjs/common';
import { TaskPriority, TaskStatus, WorkspaceRole } from '@teamflow/shared';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface MembershipSummary {
  role: WorkspaceRole;
  workspace: {
    id: string;
    name: string;
    _count: { memberships: number; projects: number };
  };
}

export interface WorkspaceStatusCount {
  workspaceId: string;
  status: TaskStatus;
  count: number;
}

export interface ProjectStatusCount {
  projectId: string;
  status: TaskStatus;
  count: number;
}

export interface PriorityCount {
  priority: TaskPriority;
  count: number;
}

export interface ProjectSummary {
  id: string;
  workspaceId: string;
  key: string;
  name: string;
}

const myTaskSelect = {
  id: true,
  number: true,
  title: true,
  status: true,
  priority: true,
  workspaceId: true,
  projectId: true,
  updatedAt: true,
  project: { select: { key: true, name: true } },
} satisfies Prisma.TaskSelect;

export type MyTaskRow = Prisma.TaskGetPayload<{ select: typeof myTaskSelect }>;

const activityInclude = {
  actor: { select: { id: true, name: true } },
  project: { select: { name: true } },
} satisfies Prisma.ActivityInclude;

export type DashboardActivityRow = Prisma.ActivityGetPayload<{
  include: typeof activityInclude;
}>;

/**
 * Read-only queries for the dashboard.
 *
 * Multi-tenancy: everything except `memberships()` takes `workspaceIds`, and the
 * service only ever passes ids from the user's own memberships. The client never
 * sends a workspace id here, so there is nothing to forge.
 *
 * WHY groupBy instead of loading tasks: counting in PostgreSQL returns a handful of
 * rows however many tasks there are; loading every task to count in Node would not scale.
 */
@Injectable()
export class DashboardRepository {
  constructor(private readonly prisma: PrismaService) {}

  memberships(userId: string): Promise<MembershipSummary[]> {
    return this.prisma.membership.findMany({
      where: { userId },
      select: {
        role: true,
        workspace: {
          select: {
            id: true,
            name: true,
            _count: { select: { memberships: true, projects: true } },
          },
        },
      },
      orderBy: { workspace: { name: 'asc' } },
    });
  }

  async countByWorkspaceAndStatus(
    workspaceIds: string[],
  ): Promise<WorkspaceStatusCount[]> {
    const rows = await this.prisma.task.groupBy({
      by: ['workspaceId', 'status'],
      where: { workspaceId: { in: workspaceIds } },
      _count: { _all: true },
    });
    return rows.map((r) => ({
      workspaceId: r.workspaceId,
      status: r.status,
      count: r._count._all,
    }));
  }

  async countByProjectAndStatus(
    workspaceIds: string[],
  ): Promise<ProjectStatusCount[]> {
    const rows = await this.prisma.task.groupBy({
      by: ['projectId', 'status'],
      where: { workspaceId: { in: workspaceIds } },
      _count: { _all: true },
    });
    return rows.map((r) => ({
      projectId: r.projectId,
      status: r.status,
      count: r._count._all,
    }));
  }

  async countOpenByPriority(workspaceIds: string[]): Promise<PriorityCount[]> {
    const rows = await this.prisma.task.groupBy({
      by: ['priority'],
      where: { workspaceId: { in: workspaceIds }, status: { not: 'DONE' } },
      _count: { _all: true },
    });
    return rows.map((r) => ({ priority: r.priority, count: r._count._all }));
  }

  projects(workspaceIds: string[]): Promise<ProjectSummary[]> {
    return this.prisma.project.findMany({
      where: { workspaceId: { in: workspaceIds } },
      select: { id: true, workspaceId: true, key: true, name: true },
    });
  }

  /** Open tasks assigned to the user's membership in each workspace. */
  countOpenAssignedTo(userId: string, workspaceIds: string[]): Promise<number> {
    return this.prisma.task.count({
      where: this.openAssignedTo(userId, workspaceIds),
    });
  }

  /**
   * Most urgent first. PostgreSQL orders enums by declaration order
   * (LOW < MEDIUM < HIGH < URGENT), so `desc` puts URGENT on top.
   */
  openTasksAssignedTo(
    userId: string,
    workspaceIds: string[],
    take: number,
  ): Promise<MyTaskRow[]> {
    return this.prisma.task.findMany({
      where: this.openAssignedTo(userId, workspaceIds),
      select: myTaskSelect,
      orderBy: [{ priority: 'desc' }, { updatedAt: 'desc' }],
      take,
    });
  }

  recentActivity(
    workspaceIds: string[],
    take: number,
  ): Promise<DashboardActivityRow[]> {
    return this.prisma.activity.findMany({
      where: { workspaceId: { in: workspaceIds } },
      include: activityInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }

  /** Timestamps of "moved to Done" events since `since` (JSON filter on activity data). */
  async completionTimes(workspaceIds: string[], since: Date): Promise<Date[]> {
    const rows = await this.prisma.activity.findMany({
      where: {
        workspaceId: { in: workspaceIds },
        type: 'TASK_MOVED',
        createdAt: { gte: since },
        data: { path: ['to'], equals: 'DONE' },
      },
      select: { createdAt: true },
    });
    return rows.map((r) => r.createdAt);
  }

  private openAssignedTo(
    userId: string,
    workspaceIds: string[],
  ): Prisma.TaskWhereInput {
    return {
      workspaceId: { in: workspaceIds },
      status: { not: 'DONE' },
      assignee: { userId },
    };
  }
}
