import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  DASHBOARD_TREND_DAYS,
  DashboardDto,
  emptyPriorityCounts,
  emptyStatusCounts,
} from '@teamflow/shared';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { DashboardApi } from '../../core/dashboard/dashboard.api';
import { DashboardPage } from './dashboard.page';

function dashboard(overrides: Partial<DashboardDto> = {}): DashboardDto {
  return {
    totals: {
      workspaces: 1,
      projects: 1,
      tasks: 10,
      openTasks: 6,
      completedTasks: 4,
      assignedToMe: 2,
    },
    tasksByStatus: { TODO: 3, IN_PROGRESS: 2, IN_REVIEW: 1, DONE: 4 },
    openTasksByPriority: { LOW: 1, MEDIUM: 2, HIGH: 2, URGENT: 1 },
    workspaces: [
      {
        id: 'ws-1',
        name: 'Acme',
        role: 'OWNER',
        memberCount: 3,
        projectCount: 1,
        tasksByStatus: { TODO: 3, IN_PROGRESS: 2, IN_REVIEW: 1, DONE: 4 },
      },
    ],
    projects: [
      {
        id: 'p-1',
        workspaceId: 'ws-1',
        workspaceName: 'Acme',
        key: 'WEB',
        name: 'Website',
        totalTasks: 10,
        completedTasks: 4,
      },
    ],
    myTasks: [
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
    ],
    recentActivity: [],
    completedTrend: Array.from({ length: DASHBOARD_TREND_DAYS }, (_, i) => ({
      date: `2026-06-${String(i + 1).padStart(2, '0')}`,
      completed: i === DASHBOARD_TREND_DAYS - 1 ? 3 : 0,
    })),
    ...overrides,
  };
}

describe('DashboardPage', () => {
  let fixture: ComponentFixture<DashboardPage>;
  let api: { get: jest.Mock };

  async function render(): Promise<HTMLElement> {
    fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => {
    api = { get: jest.fn() };
    TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [
        provideRouter([]),
        { provide: DashboardApi, useValue: api },
        {
          provide: AuthService,
          useValue: { user: signal({ name: 'Ann Lee', email: 'ann@x.io' }) },
        },
      ],
    });
  });

  it('greets the user by first name', async () => {
    api.get.mockReturnValue(of(dashboard()));
    const el = await render();

    expect(el.querySelector('h1')?.textContent).toMatch(/Good \w+, Ann/);
  });

  it('shows the headline numbers', async () => {
    api.get.mockReturnValue(of(dashboard()));
    const el = await render();

    const kpis = [...el.querySelectorAll('.kpi')].map((k) =>
      [...k.querySelectorAll('span:not(.kpi__icon)')]
        .map((s) => s.textContent?.trim())
        .join(' '),
    );
    expect(kpis).toEqual([
      'Open tasks 6 of 10 total',
      'Completed 4 40% of all tasks',
      'Assigned to you 2 open and waiting on you',
      'Done this week 3 moved to Done, last 7 days',
      'Projects 1 in 1 workspace',
    ]);
  });

  it('links my tasks and projects to their project board', async () => {
    api.get.mockReturnValue(of(dashboard()));
    const el = await render();

    expect(el.querySelector('.task')?.getAttribute('href')).toBe(
      '/workspaces/ws-1/projects/p-1',
    );
    expect(el.querySelector('.task')?.textContent).toContain('WEB-7');
    expect(el.querySelector('.project')?.textContent).toContain('40%');
  });

  it('shows an empty state with a link to workspaces when there are none', async () => {
    api.get.mockReturnValue(
      of(
        dashboard({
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
        }),
      ),
    );
    const el = await render();

    expect(el.textContent).toContain('Your dashboard is waiting');
    expect(el.querySelector('.empty__cta')?.getAttribute('href')).toBe(
      '/workspaces',
    );
    expect(el.querySelector('.kpi')).toBeNull();
  });

  it('shows the error message when loading fails', async () => {
    api.get.mockReturnValue(throwError(() => new Error('boom')));
    const el = await render();

    expect(el.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('refresh loads the data again', async () => {
    api.get.mockReturnValue(of(dashboard()));
    const el = await render();

    el.querySelector<HTMLButtonElement>('.refresh')?.click();

    expect(api.get).toHaveBeenCalledTimes(2);
  });
});
