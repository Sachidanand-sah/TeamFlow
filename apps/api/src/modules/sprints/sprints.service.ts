import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CompleteSprintRequest,
  CreateSprintRequest,
  SprintDto,
  sprintDatesError,
  StartSprintRequest,
  toDateOnly,
  UpdateSprintRequest,
} from '@teamflow/shared';
import { DomainEvents } from '../../events/domain-events';
import { Sprint } from '../../generated/prisma/client';
import { ProjectsService } from '../projects/projects.service';
import { WorkspaceMember } from '../workspaces/workspace-member';
import {
  SprintChangeResult,
  SprintFields,
  SprintsRepository,
  SprintWithCounts,
} from './sprints.repository';

const SPRINT_NOT_FOUND = 'Sprint not found';

const CHANGE_ERRORS = {
  'not-found': () => new NotFoundException(SPRINT_NOT_FOUND),
  'not-planned': () =>
    new ConflictException('Only a planned sprint can be started or deleted'),
  'not-active': () =>
    new ConflictException('Only the active sprint can be completed'),
  'another-active': () =>
    new ConflictException(
      'Another sprint is already active. Complete it first.',
    ),
  'bad-target': () =>
    new BadRequestException(
      'Open tasks can only move to a planned sprint of this project',
    ),
} as const;

export function toSprintDto({
  sprint,
  taskCount,
  doneCount,
}: SprintWithCounts): SprintDto {
  return {
    id: sprint.id,
    projectId: sprint.projectId,
    number: sprint.number,
    name: sprint.name,
    goal: sprint.goal,
    status: sprint.status,
    startDate: sprint.startDate ? toDateOnly(sprint.startDate) : null,
    endDate: sprint.endDate ? toDateOnly(sprint.endDate) : null,
    startedAt: sprint.startedAt?.toISOString() ?? null,
    completedAt: sprint.completedAt?.toISOString() ?? null,
    taskCount,
    doneCount,
  };
}

/** `YYYY-MM-DD` -> Date at UTC midnight, which Postgres stores as that DATE. */
function toDbDate(value: string | null | undefined): Date | null | undefined {
  return value === undefined || value === null
    ? value
    : new Date(`${value}T00:00:00Z`);
}

function normalizeGoal(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Sprint planning for one project. The guard has checked the minimum role; this
 * service adds the lifecycle rules (planned -> active -> completed, one active
 * sprint per project) and keeps dates sane. Every change publishes `sprints.changed`
 * so open boards and backlogs reload.
 */
@Injectable()
export class SprintsService {
  constructor(
    private readonly sprints: SprintsRepository,
    private readonly projects: ProjectsService,
    private readonly events: DomainEvents,
  ) {}

  async list(member: WorkspaceMember, projectId: string): Promise<SprintDto[]> {
    await this.projects.get(member, projectId); // 404 for a foreign project
    const rows = await this.sprints.list(member.workspaceId, projectId);
    return rows.map(toSprintDto);
  }

  async create(
    member: WorkspaceMember,
    projectId: string,
    request: CreateSprintRequest,
  ): Promise<SprintDto> {
    const project = await this.projects.get(member, projectId);
    this.checkDates(request.startDate, request.endDate);

    const sprint = await this.sprints.create(
      member.workspaceId,
      projectId,
      {
        name: request.name,
        goal: normalizeGoal(request.goal),
        startDate: toDbDate(request.startDate),
        endDate: toDbDate(request.endDate),
      },
      (number) => `${project.key} Sprint ${number}`,
    );
    if (!sprint) {
      throw new NotFoundException('Project not found');
    }
    this.publish(member, projectId);
    return this.withCounts(member, projectId, sprint);
  }

  async update(
    member: WorkspaceMember,
    projectId: string,
    sprintId: string,
    request: UpdateSprintRequest,
  ): Promise<SprintDto> {
    const current = await this.findOrFail(member, projectId, sprintId);
    if (current.status === 'COMPLETED') {
      throw new ConflictException('A completed sprint cannot be changed');
    }
    // Validate the pair as it will be after the change.
    const startDate =
      request.startDate !== undefined
        ? request.startDate
        : current.startDate && toDateOnly(current.startDate);
    const endDate =
      request.endDate !== undefined
        ? request.endDate
        : current.endDate && toDateOnly(current.endDate);
    this.checkDates(startDate, endDate);
    if (current.status === 'ACTIVE' && (!startDate || !endDate)) {
      throw new BadRequestException('An active sprint needs both dates');
    }

    const fields: SprintFields = {
      name: request.name,
      goal: normalizeGoal(request.goal),
      startDate: toDbDate(request.startDate),
      endDate: toDbDate(request.endDate),
    };
    const updated = await this.sprints.update(
      member.workspaceId,
      projectId,
      sprintId,
      fields,
    );
    if (!updated) {
      // Completed or deleted between our read and our write.
      throw new ConflictException('This sprint can no longer be changed');
    }
    this.publish(member, projectId);
    return this.withCounts(member, projectId, updated);
  }

  async start(
    member: WorkspaceMember,
    projectId: string,
    sprintId: string,
    request: StartSprintRequest,
    now = new Date(),
  ): Promise<SprintDto> {
    this.checkDates(request.startDate, request.endDate);
    const result = await this.sprints.start(
      member.workspaceId,
      projectId,
      sprintId,
      {
        startDate: new Date(`${request.startDate}T00:00:00Z`),
        endDate: new Date(`${request.endDate}T00:00:00Z`),
        ...(request.goal !== undefined
          ? { goal: normalizeGoal(request.goal) }
          : {}),
      },
      now,
    );
    return this.finishChange(member, projectId, result);
  }

  async complete(
    member: WorkspaceMember,
    projectId: string,
    sprintId: string,
    request: CompleteSprintRequest,
    now = new Date(),
  ): Promise<SprintDto> {
    if (request.moveOpenTasksTo === sprintId) {
      throw CHANGE_ERRORS['bad-target']();
    }
    const result = await this.sprints.complete(
      member.workspaceId,
      projectId,
      sprintId,
      request.moveOpenTasksTo,
      now,
    );
    return this.finishChange(member, projectId, result);
  }

  async delete(
    member: WorkspaceMember,
    projectId: string,
    sprintId: string,
  ): Promise<void> {
    const result = await this.sprints.delete(
      member.workspaceId,
      projectId,
      sprintId,
    );
    if (!result.ok) {
      throw CHANGE_ERRORS[result.reason]();
    }
    this.publish(member, projectId);
  }

  private async finishChange(
    member: WorkspaceMember,
    projectId: string,
    result: SprintChangeResult,
  ): Promise<SprintDto> {
    if (!result.ok) {
      throw CHANGE_ERRORS[result.reason]();
    }
    this.publish(member, projectId);
    return this.withCounts(member, projectId, result.sprint);
  }

  /** Re-reads counts so the response matches what a reload would show. */
  private async withCounts(
    member: WorkspaceMember,
    projectId: string,
    sprint: Sprint,
  ): Promise<SprintDto> {
    const rows = await this.sprints.list(member.workspaceId, projectId);
    const row = rows.find((r) => r.sprint.id === sprint.id);
    return toSprintDto(row ?? { sprint, taskCount: 0, doneCount: 0 });
  }

  private async findOrFail(
    member: WorkspaceMember,
    projectId: string,
    sprintId: string,
  ): Promise<Sprint> {
    const sprint = await this.sprints.find(
      member.workspaceId,
      projectId,
      sprintId,
    );
    if (!sprint) {
      throw new NotFoundException(SPRINT_NOT_FOUND);
    }
    return sprint;
  }

  /** Both dates or neither may be set; when both are, they must make sense. */
  private checkDates(
    startDate: string | null | undefined,
    endDate: string | null | undefined,
  ): void {
    if (startDate && endDate) {
      const error = sprintDatesError(startDate, endDate);
      if (error) {
        throw new BadRequestException(error);
      }
    }
  }

  private publish(member: WorkspaceMember, projectId: string): void {
    this.events.publish({
      workspaceId: member.workspaceId,
      event: { type: 'sprints.changed', projectId, actorId: member.userId },
    });
  }
}
