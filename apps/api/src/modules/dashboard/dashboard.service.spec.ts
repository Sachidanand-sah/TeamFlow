import {
  DASHBOARD_PROJECTS_LIMIT,
  DASHBOARD_TREND_DAYS,
} from '@teamflow/shared';
import {
  DashboardActivityRow,
  DashboardRepository,
  MembershipSummary,
  MyTaskRow,
} from './dashboard.repository';
import { DashboardService } from './dashboard.service';

type RepoMock = jest.Mocked<
  Pick<
    DashboardRepository,
    | 'memberships'
    | 'countByWorkspaceAndStatus'
    | 'countByProjectAndStatus'
    | 'countOpenByPriority'
    | 'projects'
    | 'countOpenAssignedTo'
    | 'openTasksAssignedTo'
    | 'recentActivity'
    | 'completionTimes'
  >
>;

const NOW = new Date('2026-06-15T10:30:00.000Z');

function membership(
  id: string,
  name: string,
  role: MembershipSummary['role'] = 'MEMBER',
): MembershipSummary {
  return {
    role,
    workspace: { id, name, _count: { memberships: 3, projects: 2 } },
  };
}

const myTask: MyTaskRow = {
  id: 't-1',
  number: 7,
  title: 'Fix login',
  status: 'IN_PROGRESS',
  priority: 'URGENT',
  workspaceId: 'ws-1',
  projectId: 'p-1',
  updatedAt: new Date('2026-06-14T00:00:00.000Z'),
  project: { key: 'WEB', name: 'Website' },
};

const activityRow: DashboardActivityRow = {
  id: 'a-1',
  workspaceId: 'ws-1',
  projectId: 'p-1',
  taskId: 't-1',
  taskKey: 'WEB-7',
  actorId: 'me',
  type: 'TASK_MOVED',
  data: { from: 'TODO', to: 'DONE' },
  createdAt: new Date('2026-06-15T09:00:00.000Z'),
  actor: { id: 'me', name: 'Me' },
  project: { name: 'Website' },
};

describe('DashboardService', () => {
  let repo: RepoMock;
  let service: DashboardService;

  beforeEach(() => {
    repo = {
      memberships: jest.fn().mockResolvedValue([]),
      countByWorkspaceAndStatus: jest.fn().mockResolvedValue([]),
      countByProjectAndStatus: jest.fn().mockResolvedValue([]),
      countOpenByPriority: jest.fn().mockResolvedValue([]),
      projects: jest.fn().mockResolvedValue([]),
      countOpenAssignedTo: jest.fn().mockResolvedValue(0),
      openTasksAssignedTo: jest.fn().mockResolvedValue([]),
      recentActivity: jest.fn().mockResolvedValue([]),
      completionTimes: jest.fn().mockResolvedValue([]),
    };
    service = new DashboardService(repo as unknown as DashboardRepository);
  });

  it('returns an empty dashboard without querying tasks when the user has no workspace', async () => {
    const result = await service.get('me', NOW);

    expect(result.totals).toEqual({
      workspaces: 0,
      projects: 0,
      tasks: 0,
      openTasks: 0,
      completedTasks: 0,
      assignedToMe: 0,
    });
    expect(result.completedTrend).toHaveLength(DASHBOARD_TREND_DAYS);
    expect(repo.countByWorkspaceAndStatus).not.toHaveBeenCalled();
    expect(repo.recentActivity).not.toHaveBeenCalled();
  });

  it('only queries the workspaces the user is a member of', async () => {
    repo.memberships.mockResolvedValue([
      membership('ws-1', 'Alpha'),
      membership('ws-2', 'Beta'),
    ]);

    await service.get('me', NOW);

    expect(repo.memberships).toHaveBeenCalledWith('me');
    const ids = ['ws-1', 'ws-2'];
    expect(repo.countByWorkspaceAndStatus).toHaveBeenCalledWith(ids);
    expect(repo.countByProjectAndStatus).toHaveBeenCalledWith(ids);
    expect(repo.countOpenByPriority).toHaveBeenCalledWith(ids);
    expect(repo.projects).toHaveBeenCalledWith(ids);
    expect(repo.countOpenAssignedTo).toHaveBeenCalledWith('me', ids);
    expect(repo.openTasksAssignedTo).toHaveBeenCalledWith('me', ids, 8);
    expect(repo.recentActivity).toHaveBeenCalledWith(ids, 12);
  });

  it('adds up totals and per-workspace status counts', async () => {
    repo.memberships.mockResolvedValue([
      membership('ws-1', 'Alpha', 'OWNER'),
      membership('ws-2', 'Beta', 'VIEWER'),
    ]);
    repo.countByWorkspaceAndStatus.mockResolvedValue([
      { workspaceId: 'ws-1', status: 'TODO', count: 3 },
      { workspaceId: 'ws-1', status: 'DONE', count: 2 },
      { workspaceId: 'ws-2', status: 'IN_PROGRESS', count: 4 },
    ]);
    repo.countOpenByPriority.mockResolvedValue([
      { priority: 'HIGH', count: 5 },
      { priority: 'LOW', count: 2 },
    ]);
    repo.countOpenAssignedTo.mockResolvedValue(3);

    const result = await service.get('me', NOW);

    expect(result.totals).toEqual({
      workspaces: 2,
      projects: 0,
      tasks: 9,
      openTasks: 7,
      completedTasks: 2,
      assignedToMe: 3,
    });
    expect(result.tasksByStatus).toEqual({
      TODO: 3,
      IN_PROGRESS: 4,
      IN_REVIEW: 0,
      DONE: 2,
    });
    expect(result.openTasksByPriority).toEqual({
      LOW: 2,
      MEDIUM: 0,
      HIGH: 5,
      URGENT: 0,
    });
    expect(result.workspaces).toEqual([
      {
        id: 'ws-1',
        name: 'Alpha',
        role: 'OWNER',
        memberCount: 3,
        projectCount: 2,
        tasksByStatus: { TODO: 3, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 2 },
      },
      {
        id: 'ws-2',
        name: 'Beta',
        role: 'VIEWER',
        memberCount: 3,
        projectCount: 2,
        tasksByStatus: { TODO: 0, IN_PROGRESS: 4, IN_REVIEW: 0, DONE: 0 },
      },
    ]);
  });

  it('lists the busiest projects first, with their workspace name and progress', async () => {
    repo.memberships.mockResolvedValue([membership('ws-1', 'Alpha')]);
    repo.projects.mockResolvedValue([
      { id: 'p-quiet', workspaceId: 'ws-1', key: 'QT', name: 'Quiet' },
      { id: 'p-busy', workspaceId: 'ws-1', key: 'BZ', name: 'Busy' },
      { id: 'p-empty', workspaceId: 'ws-1', key: 'EM', name: 'Empty' },
    ]);
    repo.countByProjectAndStatus.mockResolvedValue([
      { projectId: 'p-quiet', status: 'DONE', count: 10 },
      { projectId: 'p-quiet', status: 'TODO', count: 1 },
      { projectId: 'p-busy', status: 'TODO', count: 4 },
      { projectId: 'p-busy', status: 'IN_REVIEW', count: 2 },
      { projectId: 'p-busy', status: 'DONE', count: 1 },
    ]);

    const result = await service.get('me', NOW);

    expect(result.projects.map((p) => p.id)).toEqual([
      'p-busy',
      'p-quiet',
      'p-empty',
    ]);
    expect(result.projects[0]).toEqual({
      id: 'p-busy',
      workspaceId: 'ws-1',
      workspaceName: 'Alpha',
      key: 'BZ',
      name: 'Busy',
      totalTasks: 7,
      completedTasks: 1,
    });
    expect(result.projects[2]).toMatchObject({
      totalTasks: 0,
      completedTasks: 0,
    });
  });

  it(`returns at most ${DASHBOARD_PROJECTS_LIMIT} projects`, async () => {
    repo.memberships.mockResolvedValue([membership('ws-1', 'Alpha')]);
    repo.projects.mockResolvedValue(
      Array.from({ length: DASHBOARD_PROJECTS_LIMIT + 3 }, (_, i) => ({
        id: `p-${i}`,
        workspaceId: 'ws-1',
        key: `P${i}`,
        name: `Project ${i}`,
      })),
    );

    const result = await service.get('me', NOW);

    expect(result.projects).toHaveLength(DASHBOARD_PROJECTS_LIMIT);
  });

  it('maps my tasks with their full key and project name', async () => {
    repo.memberships.mockResolvedValue([membership('ws-1', 'Alpha')]);
    repo.openTasksAssignedTo.mockResolvedValue([myTask]);

    const result = await service.get('me', NOW);

    expect(result.myTasks).toEqual([
      {
        id: 't-1',
        key: 'WEB-7',
        title: 'Fix login',
        status: 'IN_PROGRESS',
        priority: 'URGENT',
        workspaceId: 'ws-1',
        projectId: 'p-1',
        projectName: 'Website',
        updatedAt: '2026-06-14T00:00:00.000Z',
      },
    ]);
  });

  it('adds workspace and project name to activity entries', async () => {
    repo.memberships.mockResolvedValue([membership('ws-1', 'Alpha')]);
    repo.recentActivity.mockResolvedValue([activityRow]);

    const result = await service.get('me', NOW);

    expect(result.recentActivity).toEqual([
      {
        id: 'a-1',
        projectId: 'p-1',
        taskId: 't-1',
        taskKey: 'WEB-7',
        actor: { userId: 'me', name: 'Me' },
        createdAt: '2026-06-15T09:00:00.000Z',
        type: 'TASK_MOVED',
        data: { from: 'TODO', to: 'DONE' },
        workspaceId: 'ws-1',
        projectName: 'Website',
      },
    ]);
  });

  describe('completedTrend', () => {
    beforeEach(() => {
      repo.memberships.mockResolvedValue([membership('ws-1', 'Alpha')]);
    });

    it('asks for completions since midnight UTC of the first day in the window', async () => {
      await service.get('me', NOW);

      // 14 days including today: 2026-06-02 .. 2026-06-15.
      expect(repo.completionTimes).toHaveBeenCalledWith(
        ['ws-1'],
        new Date('2026-06-02T00:00:00.000Z'),
      );
    });

    it('has one point per day, oldest first, counting completions per UTC day', async () => {
      repo.completionTimes.mockResolvedValue([
        new Date('2026-06-02T00:00:00.000Z'),
        new Date('2026-06-15T08:00:00.000Z'),
        new Date('2026-06-15T23:59:59.000Z'),
      ]);

      const result = await service.get('me', NOW);

      expect(result.completedTrend).toHaveLength(DASHBOARD_TREND_DAYS);
      expect(result.completedTrend[0]).toEqual({
        date: '2026-06-02',
        completed: 1,
      });
      expect(result.completedTrend[13]).toEqual({
        date: '2026-06-15',
        completed: 2,
      });
      expect(
        result.completedTrend.slice(1, 13).every((p) => p.completed === 0),
      ).toBe(true);
    });
  });
});
