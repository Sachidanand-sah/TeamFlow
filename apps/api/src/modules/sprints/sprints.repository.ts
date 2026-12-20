import { Injectable } from '@nestjs/common';
import { Prisma, Sprint, TaskStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

type Tx = Prisma.TransactionClient;

export interface SprintWithCounts {
  sprint: Sprint;
  taskCount: number;
  doneCount: number;
}

export interface SprintFields {
  name?: string;
  goal?: string | null;
  startDate?: Date | null;
  endDate?: Date | null;
}

/** Why a lifecycle change could not happen; the service turns it into an HTTP error. */
export type SprintChangeResult =
  | { ok: true; sprint: Sprint }
  | {
      ok: false;
      reason:
        | 'not-found'
        | 'not-planned'
        | 'not-active'
        | 'another-active'
        | 'bad-target';
    };

/**
 * Locks the project row until the transaction ends.
 * WHY: sprint numbers, "only one active sprint" and task positions are all
 * per-project invariants. Serialising every change to a project's sprints (and the
 * task moves, which take the same lock) makes them impossible to break with two
 * simultaneous requests. Other projects are unaffected.
 */
export async function lockProject(
  tx: Tx,
  workspaceId: string,
  projectId: string,
): Promise<boolean> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM projects
    WHERE id = ${projectId}::uuid AND workspace_id = ${workspaceId}::uuid
    FOR UPDATE`;
  return locked.length > 0;
}

/**
 * Puts `tasks` at the bottom of their status columns in `sprintId` (null = backlog),
 * keeping their relative order. Must run inside a transaction holding the project lock.
 */
export async function appendTasksToSprint(
  tx: Tx,
  projectId: string,
  tasks: { id: string; status: TaskStatus; position: number }[],
  sprintId: string | null,
): Promise<void> {
  const byStatus = new Map<TaskStatus, typeof tasks>();
  for (const task of tasks) {
    byStatus.set(task.status, [...(byStatus.get(task.status) ?? []), task]);
  }
  for (const [status, group] of byStatus) {
    const { _max } = await tx.task.aggregate({
      where: {
        projectId,
        sprintId,
        status,
        id: { notIn: group.map((t) => t.id) },
      },
      _max: { position: true },
    });
    let next = (_max.position ?? -1) + 1;
    for (const task of [...group].sort((a, b) => a.position - b.position)) {
      await tx.task.update({
        where: { id: task.id },
        data: { sprintId, position: next++ },
      });
    }
  }
}

/** Every query filters by workspaceId AND projectId (tenant + parent). */
@Injectable()
export class SprintsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    workspaceId: string,
    projectId: string,
  ): Promise<SprintWithCounts[]> {
    const [sprints, counts] = await Promise.all([
      this.prisma.sprint.findMany({
        where: { workspaceId, projectId },
        orderBy: { number: 'asc' },
      }),
      this.prisma.task.groupBy({
        by: ['sprintId', 'status'],
        where: { workspaceId, projectId, sprintId: { not: null } },
        _count: { _all: true },
      }),
    ]);
    return sprints.map((sprint) => {
      const mine = counts.filter((c) => c.sprintId === sprint.id);
      return {
        sprint,
        taskCount: mine.reduce((sum, c) => sum + c._count._all, 0),
        doneCount: mine
          .filter((c) => c.status === 'DONE')
          .reduce((sum, c) => sum + c._count._all, 0),
      };
    });
  }

  find(
    workspaceId: string,
    projectId: string,
    sprintId: string,
  ): Promise<Sprint | null> {
    return this.prisma.sprint.findFirst({
      where: { id: sprintId, workspaceId, projectId },
    });
  }

  /** Returns null if the project is not in this workspace. */
  create(
    workspaceId: string,
    projectId: string,
    fields: SprintFields,
    defaultName: (number: number) => string,
  ): Promise<Sprint | null> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await lockProject(tx, workspaceId, projectId))) {
        return null;
      }
      const { _max } = await tx.sprint.aggregate({
        where: { projectId },
        _max: { number: true },
      });
      const number = (_max.number ?? 0) + 1;
      return tx.sprint.create({
        data: {
          workspaceId,
          projectId,
          number,
          name: fields.name ?? defaultName(number),
          goal: fields.goal ?? null,
          startDate: fields.startDate ?? null,
          endDate: fields.endDate ?? null,
        },
      });
    });
  }

  /** Only sprints that are not completed can change; null otherwise or if missing. */
  async update(
    workspaceId: string,
    projectId: string,
    sprintId: string,
    fields: SprintFields,
  ): Promise<Sprint | null> {
    const { count } = await this.prisma.sprint.updateMany({
      where: {
        id: sprintId,
        workspaceId,
        projectId,
        status: { not: 'COMPLETED' },
      },
      data: fields,
    });
    return count === 0 ? null : this.find(workspaceId, projectId, sprintId);
  }

  start(
    workspaceId: string,
    projectId: string,
    sprintId: string,
    fields: Required<Pick<SprintFields, 'startDate' | 'endDate'>> &
      Pick<SprintFields, 'goal'>,
    now: Date,
  ): Promise<SprintChangeResult> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await lockProject(tx, workspaceId, projectId))) {
        return { ok: false, reason: 'not-found' };
      }
      const sprint = await tx.sprint.findFirst({
        where: { id: sprintId, workspaceId, projectId },
      });
      if (!sprint) return { ok: false, reason: 'not-found' };
      if (sprint.status !== 'PLANNED')
        return { ok: false, reason: 'not-planned' };

      const active = await tx.sprint.count({
        where: { projectId, status: 'ACTIVE' },
      });
      if (active > 0) return { ok: false, reason: 'another-active' };

      return {
        ok: true,
        sprint: await tx.sprint.update({
          where: { id: sprintId },
          data: { ...fields, status: 'ACTIVE', startedAt: now },
        }),
      };
    });
  }

  /**
   * Closes the active sprint. Tasks that are not DONE go to `targetSprintId`
   * (a PLANNED sprint of the same project) or to the backlog when null. DONE tasks
   * stay, so the completed sprint keeps a record of what it delivered.
   */
  complete(
    workspaceId: string,
    projectId: string,
    sprintId: string,
    targetSprintId: string | null,
    now: Date,
  ): Promise<SprintChangeResult> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await lockProject(tx, workspaceId, projectId))) {
        return { ok: false, reason: 'not-found' };
      }
      const sprint = await tx.sprint.findFirst({
        where: { id: sprintId, workspaceId, projectId },
      });
      if (!sprint) return { ok: false, reason: 'not-found' };
      if (sprint.status !== 'ACTIVE')
        return { ok: false, reason: 'not-active' };

      if (targetSprintId !== null) {
        const target = await tx.sprint.findFirst({
          where: {
            id: targetSprintId,
            workspaceId,
            projectId,
            status: 'PLANNED',
          },
        });
        if (!target) return { ok: false, reason: 'bad-target' };
      }

      const open = await tx.task.findMany({
        where: { projectId, sprintId, status: { not: 'DONE' } },
        select: { id: true, status: true, position: true },
      });
      await appendTasksToSprint(tx, projectId, open, targetSprintId);

      return {
        ok: true,
        sprint: await tx.sprint.update({
          where: { id: sprintId },
          data: { status: 'COMPLETED', completedAt: now },
        }),
      };
    });
  }

  /** Only PLANNED sprints can be deleted; their tasks go back to the backlog. */
  delete(
    workspaceId: string,
    projectId: string,
    sprintId: string,
  ): Promise<SprintChangeResult> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await lockProject(tx, workspaceId, projectId))) {
        return { ok: false, reason: 'not-found' };
      }
      const sprint = await tx.sprint.findFirst({
        where: { id: sprintId, workspaceId, projectId },
      });
      if (!sprint) return { ok: false, reason: 'not-found' };
      if (sprint.status !== 'PLANNED')
        return { ok: false, reason: 'not-planned' };

      const tasks = await tx.task.findMany({
        where: { projectId, sprintId },
        select: { id: true, status: true, position: true },
      });
      // Re-append explicitly instead of relying on ON DELETE SET NULL, so the tasks
      // get fresh backlog positions instead of colliding with existing ones.
      await appendTasksToSprint(tx, projectId, tasks, null);
      await tx.sprint.delete({ where: { id: sprintId } });
      return { ok: true, sprint };
    });
  }
}
