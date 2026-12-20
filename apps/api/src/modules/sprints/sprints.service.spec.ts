import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { WorkspaceRole } from '@teamflow/shared';
import { DomainEvents } from '../../events/domain-events';
import { Sprint } from '../../generated/prisma/client';
import { ProjectsService } from '../projects/projects.service';
import { WorkspaceMember } from '../workspaces/workspace-member';
import { SprintsRepository } from './sprints.repository';
import { SprintsService, toSprintDto } from './sprints.service';

const WS = 'ws-1';
const PROJECT = 'p-1';
const SPRINT = 's-1';
const now = new Date('2026-12-20T10:00:00.000Z');

const member = (role: WorkspaceRole = 'MEMBER'): WorkspaceMember => ({
  workspaceId: WS,
  userId: 'me',
  role,
});

function sprint(overrides: Partial<Sprint> = {}): Sprint {
  return {
    id: SPRINT,
    workspaceId: WS,
    projectId: PROJECT,
    number: 1,
    name: 'WEB Sprint 1',
    goal: null,
    status: 'PLANNED',
    startDate: null,
    endDate: null,
    startedAt: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('SprintsService', () => {
  let repo: jest.Mocked<
    Pick<
      SprintsRepository,
      'list' | 'find' | 'create' | 'update' | 'start' | 'complete' | 'delete'
    >
  >;
  let projects: jest.Mocked<Pick<ProjectsService, 'get'>>;
  let events: jest.Mocked<Pick<DomainEvents, 'publish'>>;
  let service: SprintsService;

  beforeEach(() => {
    repo = {
      list: jest.fn().mockResolvedValue([]),
      find: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      start: jest.fn(),
      complete: jest.fn(),
      delete: jest.fn(),
    };
    projects = {
      get: jest.fn().mockResolvedValue({ id: PROJECT, key: 'WEB' }),
    };
    events = { publish: jest.fn() };
    service = new SprintsService(
      repo as unknown as SprintsRepository,
      projects as unknown as ProjectsService,
      events as unknown as DomainEvents,
    );
  });

  const publishedTypes = () =>
    events.publish.mock.calls.map(([e]) => e.event.type);

  describe('toSprintDto', () => {
    it('serialises dates as YYYY-MM-DD and timestamps as ISO', () => {
      const dto = toSprintDto({
        sprint: sprint({
          status: 'ACTIVE',
          startDate: new Date('2026-12-21T00:00:00Z'),
          endDate: new Date('2027-01-03T00:00:00Z'),
          startedAt: now,
        }),
        taskCount: 5,
        doneCount: 2,
      });

      expect(dto).toMatchObject({
        startDate: '2026-12-21',
        endDate: '2027-01-03',
        startedAt: '2026-12-20T10:00:00.000Z',
        completedAt: null,
        taskCount: 5,
        doneCount: 2,
      });
    });
  });

  describe('list', () => {
    it('checks the project, then maps rows', async () => {
      repo.list.mockResolvedValue([
        { sprint: sprint(), taskCount: 3, doneCount: 1 },
      ]);

      const result = await service.list(member('VIEWER'), PROJECT);

      expect(projects.get).toHaveBeenCalledWith(member('VIEWER'), PROJECT);
      expect(repo.list).toHaveBeenCalledWith(WS, PROJECT);
      expect(result).toHaveLength(1);
      expect(result[0].taskCount).toBe(3);
    });

    it('propagates a 404 for a foreign project', async () => {
      projects.get.mockRejectedValue(new NotFoundException());

      await expect(service.list(member(), 'other')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(repo.list).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    it('defaults the name from the project key and publishes', async () => {
      repo.create.mockResolvedValue(sprint());

      await service.create(member(), PROJECT, { goal: '  Ship login  ' });

      const [, , fields, defaultName] = repo.create.mock.calls[0];
      expect(fields).toEqual({
        name: undefined,
        goal: 'Ship login',
        startDate: undefined,
        endDate: undefined,
      });
      expect(defaultName(4)).toBe('WEB Sprint 4');
      expect(publishedTypes()).toEqual(['sprints.changed']);
    });

    it('rejects an end date before the start date', async () => {
      await expect(
        service.create(member(), PROJECT, {
          startDate: '2026-12-21',
          endDate: '2026-12-20',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('turns dates into UTC midnight', async () => {
      repo.create.mockResolvedValue(sprint());

      await service.create(member(), PROJECT, {
        startDate: '2026-12-21',
        endDate: '2027-01-03',
      });

      const [, , fields] = repo.create.mock.calls[0];
      expect(fields.startDate?.toISOString()).toBe('2026-12-21T00:00:00.000Z');
      expect(fields.endDate?.toISOString()).toBe('2027-01-03T00:00:00.000Z');
    });
  });

  describe('update', () => {
    it('404s for an unknown sprint', async () => {
      repo.find.mockResolvedValue(null);

      await expect(
        service.update(member(), PROJECT, SPRINT, { name: 'x' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('refuses to change a completed sprint', async () => {
      repo.find.mockResolvedValue(sprint({ status: 'COMPLETED' }));

      await expect(
        service.update(member(), PROJECT, SPRINT, { name: 'x' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('validates a new end date against the stored start date', async () => {
      repo.find.mockResolvedValue(
        sprint({ startDate: new Date('2026-12-21T00:00:00Z') }),
      );

      await expect(
        service.update(member(), PROJECT, SPRINT, { endDate: '2026-12-01' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('keeps both dates on an active sprint', async () => {
      repo.find.mockResolvedValue(
        sprint({
          status: 'ACTIVE',
          startDate: new Date('2026-12-21T00:00:00Z'),
          endDate: new Date('2027-01-03T00:00:00Z'),
        }),
      );

      await expect(
        service.update(member(), PROJECT, SPRINT, { endDate: null }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('409s when the sprint was completed in the meantime', async () => {
      repo.find.mockResolvedValue(sprint());
      repo.update.mockResolvedValue(null);

      await expect(
        service.update(member(), PROJECT, SPRINT, { name: 'x' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(events.publish).not.toHaveBeenCalled();
    });

    it('updates and publishes', async () => {
      repo.find.mockResolvedValue(sprint());
      repo.update.mockResolvedValue(sprint({ name: 'Renamed' }));

      const dto = await service.update(member(), PROJECT, SPRINT, {
        name: 'Renamed',
      });

      expect(dto.name).toBe('Renamed');
      expect(publishedTypes()).toEqual(['sprints.changed']);
    });
  });

  describe('start', () => {
    const request = { startDate: '2026-12-21', endDate: '2027-01-03' };

    it('starts a planned sprint', async () => {
      repo.start.mockResolvedValue({
        ok: true,
        sprint: sprint({ status: 'ACTIVE' }),
      });

      const dto = await service.start(member(), PROJECT, SPRINT, request, now);

      expect(repo.start).toHaveBeenCalledWith(
        WS,
        PROJECT,
        SPRINT,
        {
          startDate: new Date('2026-12-21T00:00:00Z'),
          endDate: new Date('2027-01-03T00:00:00Z'),
        },
        now,
      );
      expect(dto.status).toBe('ACTIVE');
      expect(publishedTypes()).toEqual(['sprints.changed']);
    });

    it.each([
      ['not-found', NotFoundException],
      ['not-planned', ConflictException],
      ['another-active', ConflictException],
    ] as const)('maps %s to %p', async (reason, error) => {
      repo.start.mockResolvedValue({ ok: false, reason });

      await expect(
        service.start(member(), PROJECT, SPRINT, request, now),
      ).rejects.toBeInstanceOf(error);
      expect(events.publish).not.toHaveBeenCalled();
    });

    it('rejects a sprint longer than the maximum', async () => {
      await expect(
        service.start(
          member(),
          PROJECT,
          SPRINT,
          { startDate: '2026-01-01', endDate: '2026-12-31' },
          now,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.start).not.toHaveBeenCalled();
    });
  });

  describe('complete', () => {
    it('completes and moves open tasks to the chosen sprint', async () => {
      repo.complete.mockResolvedValue({
        ok: true,
        sprint: sprint({ status: 'COMPLETED' }),
      });

      await service.complete(
        member(),
        PROJECT,
        SPRINT,
        { moveOpenTasksTo: 's-2' },
        now,
      );

      expect(repo.complete).toHaveBeenCalledWith(
        WS,
        PROJECT,
        SPRINT,
        's-2',
        now,
      );
      expect(publishedTypes()).toEqual(['sprints.changed']);
    });

    it('cannot move open tasks into the sprint being completed', async () => {
      await expect(
        service.complete(member(), PROJECT, SPRINT, {
          moveOpenTasksTo: SPRINT,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.complete).not.toHaveBeenCalled();
    });

    it.each([
      ['not-active', ConflictException],
      ['bad-target', BadRequestException],
    ] as const)('maps %s to %p', async (reason, error) => {
      repo.complete.mockResolvedValue({ ok: false, reason });

      await expect(
        service.complete(member(), PROJECT, SPRINT, { moveOpenTasksTo: null }),
      ).rejects.toBeInstanceOf(error);
    });
  });

  describe('delete', () => {
    it('deletes a planned sprint and publishes', async () => {
      repo.delete.mockResolvedValue({ ok: true, sprint: sprint() });

      await service.delete(member('ADMIN'), PROJECT, SPRINT);

      expect(repo.delete).toHaveBeenCalledWith(WS, PROJECT, SPRINT);
      expect(publishedTypes()).toEqual(['sprints.changed']);
    });

    it('409s for a sprint that is not planned', async () => {
      repo.delete.mockResolvedValue({ ok: false, reason: 'not-planned' });

      await expect(
        service.delete(member('ADMIN'), PROJECT, SPRINT),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });
});
