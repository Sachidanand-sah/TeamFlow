import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  MemberDto,
  SprintDto,
  TaskDto,
  TaskStatus,
  WorkspaceRole,
} from '@teamflow/shared';
import { of, Subject, throwError } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { AttachmentsApi } from '../../../core/attachments/attachments.api';
import { CommentsApi } from '../../../core/comments/comments.api';
import {
  BoardStreamEvent,
  RealtimeService,
} from '../../../core/realtime/realtime.service';
import { SprintsApi } from '../../../core/sprints/sprints.api';
import { TasksApi } from '../../../core/tasks/tasks.api';
import { WorkspacesApi } from '../../../core/workspaces/workspaces.api';
import { daysLeftLabel, localToday, TaskBoard } from './task-board';

function task(
  id: string,
  status: TaskStatus,
  position: number,
  reporterId = 'me',
  sprintId: string | null = null,
): TaskDto {
  return {
    id,
    projectId: 'p-1',
    number: Number(id.replace(/\D/g, '')) || 1,
    key: `WEB-${id}`,
    title: `Task ${id}`,
    description: null,
    status,
    priority: 'MEDIUM',
    position,
    sprintId,
    assignee: null,
    reporter: { userId: reporterId, name: 'Someone' },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

const members: MemberDto[] = [
  {
    userId: 'me',
    name: 'Me',
    email: 'me@example.com',
    role: 'MEMBER',
    joinedAt: '2026-01-01T00:00:00.000Z',
  },
];

function sprint(
  id: string,
  status: SprintDto['status'],
  extra: Partial<SprintDto> = {},
): SprintDto {
  return {
    id,
    projectId: 'p-1',
    number: 1,
    name: `Sprint ${id}`,
    goal: null,
    status,
    startDate: null,
    endDate: null,
    startedAt: null,
    completedAt: null,
    taskCount: 0,
    doneCount: 0,
    ...extra,
  };
}

type Api = Record<keyof TasksApi, jest.Mock>;
type SprintApi = Record<keyof SprintsApi, jest.Mock>;

describe('TaskBoard', () => {
  let fixture: ComponentFixture<TaskBoard>;
  let api: Api;
  let sprintsApi: SprintApi;

  async function render(
    role: WorkspaceRole,
    tasks: TaskDto[],
    sprints: SprintDto[] = [],
  ) {
    api.list.mockReturnValue(of(tasks));
    sprintsApi.list.mockReturnValue(of(sprints));
    fixture = TestBed.createComponent(TaskBoard);
    fixture.componentRef.setInput('workspaceId', 'ws-1');
    fixture.componentRef.setInput('projectId', 'p-1');
    fixture.componentRef.setInput('role', role);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function columnTitles(el: HTMLElement, status: TaskStatus): string[] {
    const column = el
      .querySelector(`#column-${status}`)
      ?.closest('section') as HTMLElement;
    return Array.from(column.querySelectorAll('.card__title')).map(
      (n) => n.textContent?.trim() ?? '',
    );
  }

  /** Simulates CDK's drop event (CDK's real drag needs pointer events and layout). */
  function drop(
    item: TaskDto,
    from: TaskStatus,
    to: TaskStatus,
    index: number,
  ) {
    const board = fixture.componentInstance as unknown as {
      onDrop(e: CdkDragDrop<TaskStatus, TaskStatus, TaskDto>): void;
    };
    board.onDrop({
      item: { data: item },
      previousContainer: { data: from },
      container: { data: to },
      previousIndex: item.position,
      currentIndex: index,
    } as unknown as CdkDragDrop<TaskStatus, TaskStatus, TaskDto>);
    fixture.detectChanges();
  }

  let live: Subject<BoardStreamEvent>;

  /** Delivers a live event as if another user had caused it. */
  function liveEvent(event: BoardStreamEvent) {
    live.next(event);
    fixture.detectChanges();
  }

  beforeEach(() => {
    api = {
      list: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      move: jest.fn(),
      delete: jest.fn(),
    };
    sprintsApi = {
      list: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      start: jest.fn(),
      complete: jest.fn(),
      delete: jest.fn(),
    };
    live = new Subject<BoardStreamEvent>();
    TestBed.configureTestingModule({
      imports: [TaskBoard],
      providers: [
        { provide: TasksApi, useValue: api },
        { provide: SprintsApi, useValue: sprintsApi },
        { provide: RealtimeService, useValue: { boardEvents: () => live } },
        // The panel's comment thread has its own spec; here it is empty.
        { provide: CommentsApi, useValue: { list: () => of([]) } },
        { provide: AttachmentsApi, useValue: { list: () => of([]) } },
        {
          provide: WorkspacesApi,
          useValue: { listMembers: () => of(members) },
        },
        {
          provide: AuthService,
          useValue: {
            user: signal({ id: 'me', name: 'Me', email: 'me@example.com' }),
          },
        },
      ],
    });
  });

  it('renders tasks in their columns, ordered by position', async () => {
    const el = await render('VIEWER', [
      task('2', 'TODO', 1),
      task('1', 'TODO', 0),
      task('3', 'DONE', 0),
    ]);

    expect(api.list).toHaveBeenCalledWith('ws-1', 'p-1');
    expect(columnTitles(el, 'TODO')).toEqual(['Task 1', 'Task 2']);
    expect(columnTitles(el, 'DONE')).toEqual(['Task 3']);
    expect(columnTitles(el, 'IN_PROGRESS')).toEqual([]);
  });

  it('moves a card immediately and sends the move to the API', async () => {
    const t1 = task('1', 'TODO', 0);
    const el = await render('MEMBER', [t1, task('2', 'TODO', 1)]);
    const response = new Subject<TaskDto>();
    api.move.mockReturnValue(response);

    drop(t1, 'TODO', 'IN_PROGRESS', 0);

    // Optimistic: already moved before the server answered.
    expect(columnTitles(el, 'IN_PROGRESS')).toEqual(['Task 1']);
    expect(columnTitles(el, 'TODO')).toEqual(['Task 2']);
    expect(api.move).toHaveBeenCalledWith('ws-1', 'p-1', '1', {
      status: 'IN_PROGRESS',
      index: 0,
    });

    response.next({ ...t1, status: 'IN_PROGRESS', position: 0 });
    fixture.detectChanges();
    expect(columnTitles(el, 'IN_PROGRESS')).toEqual(['Task 1']);
  });

  it('rolls the move back and explains when the API rejects it', async () => {
    const t1 = task('1', 'TODO', 0);
    const el = await render('MEMBER', [t1]);
    api.move.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 403 })),
    );

    drop(t1, 'TODO', 'DONE', 0);

    expect(columnTitles(el, 'TODO')).toEqual(['Task 1']);
    expect(columnTitles(el, 'DONE')).toEqual([]);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Your role does not allow this',
    );
  });

  it('ignores a drop in the same place', async () => {
    const t1 = task('1', 'TODO', 0);
    await render('MEMBER', [t1]);

    drop(t1, 'TODO', 'TODO', 0);

    expect(api.move).not.toHaveBeenCalled();
  });

  it('quick-adds a task to To do', async () => {
    const el = await render('MEMBER', []);
    api.create.mockReturnValue(of(task('9', 'TODO', 0)));

    const input = el.querySelector<HTMLInputElement>('#quick-add-title');
    if (!input) throw new Error('quick add missing');
    input.value = 'Task 9';
    input.dispatchEvent(new Event('input'));
    el.querySelector('.quick-add')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(api.create).toHaveBeenCalledWith('ws-1', 'p-1', {
      title: 'Task 9',
      sprintId: null,
    });
    expect(columnTitles(el, 'TODO')).toEqual(['Task 9']);
    expect(input.value).toBe('');
  });

  it('is read-only for viewers', async () => {
    const el = await render('VIEWER', [task('1', 'TODO', 0)]);

    expect(el.querySelector('#quick-add-title')).toBeNull();
    expect(el.querySelector('.cdk-drop-list-disabled')).not.toBeNull();
  });

  it('opens the panel for a card and saves changes', async () => {
    const t1 = task('1', 'TODO', 0);
    const el = await render('MEMBER', [t1]);
    api.update.mockReturnValue(of({ ...t1, title: 'Renamed' }));

    el.querySelector<HTMLElement>('tf-task-card')?.click();
    fixture.detectChanges();
    const title = el.querySelector<HTMLInputElement>('#task-title');
    if (!title) throw new Error('panel not open');
    title.value = 'Renamed';
    title.dispatchEvent(new Event('input'));
    el.querySelector('.panel__form')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(api.update).toHaveBeenCalledWith('ws-1', 'p-1', '1', {
      title: 'Renamed',
      description: null,
      priority: 'MEDIUM',
      assigneeId: null,
    });
    expect(columnTitles(el, 'TODO')).toEqual(['Renamed']);
  });

  it("offers delete only for the reporter's own task (MEMBER)", async () => {
    const el = await render('MEMBER', [
      task('1', 'TODO', 0, 'me'),
      task('2', 'TODO', 1, 'bob'),
    ]);
    const cards = el.querySelectorAll<HTMLElement>('tf-task-card');
    const hasDelete = () =>
      Array.from(el.querySelectorAll('.panel button')).some((b) =>
        b.textContent?.includes('Delete'),
      );

    cards[0].click();
    fixture.detectChanges();
    expect(hasDelete()).toBe(true);

    cards[1].click();
    fixture.detectChanges();
    expect(hasDelete()).toBe(false);
  });

  it('deletes the selected task after confirmation', async () => {
    const el = await render('MEMBER', [task('1', 'TODO', 0)]);
    api.delete.mockReturnValue(of(null));
    jest.spyOn(window, 'confirm').mockReturnValue(true);

    el.querySelector<HTMLElement>('tf-task-card')?.click();
    fixture.detectChanges();
    Array.from(el.querySelectorAll<HTMLButtonElement>('.panel button'))
      .find((b) => b.textContent?.includes('Delete'))
      ?.click();
    fixture.detectChanges();

    expect(api.delete).toHaveBeenCalledWith('ws-1', 'p-1', '1');
    expect(columnTitles(el, 'TODO')).toEqual([]);
    expect(el.querySelector('.panel')).toBeNull();
  });

  describe('live updates', () => {
    const base = { projectId: 'p-1', actorId: 'bob' };

    it('adds and updates tasks created or edited by others', async () => {
      const el = await render('VIEWER', [task('1', 'TODO', 0)]);

      liveEvent({ ...base, type: 'task.upserted', task: task('2', 'TODO', 1) });
      liveEvent({
        ...base,
        type: 'task.upserted',
        task: { ...task('1', 'TODO', 0), title: 'Renamed by Bob' },
      });

      expect(columnTitles(el, 'TODO')).toEqual(['Renamed by Bob', 'Task 2']);
    });

    it("reloads the board after someone else's move", async () => {
      await render('VIEWER', [task('1', 'TODO', 0)]);
      api.list.mockReturnValue(of([task('1', 'DONE', 0)]));

      liveEvent({
        ...base,
        type: 'task.moved',
        taskId: '1',
        status: 'DONE',
        index: 0,
      });

      expect(api.list).toHaveBeenCalledTimes(2);
    });

    it('ignores the echo of its own move', async () => {
      await render('MEMBER', [task('1', 'TODO', 0)]);

      liveEvent({
        ...base,
        actorId: 'me',
        type: 'task.moved',
        taskId: '1',
        status: 'DONE',
        index: 0,
      });

      expect(api.list).toHaveBeenCalledTimes(1);
    });

    it('removes a deleted task and closes its open panel', async () => {
      const el = await render('VIEWER', [task('1', 'TODO', 0)]);
      el.querySelector<HTMLElement>('tf-task-card')?.click();
      fixture.detectChanges();
      expect(el.querySelector('.panel')).not.toBeNull();

      liveEvent({ ...base, type: 'task.deleted', taskId: '1' });

      expect(columnTitles(el, 'TODO')).toEqual([]);
      expect(el.querySelector('.panel')).toBeNull();
    });

    it('reloads after a reconnect (resync)', async () => {
      await render('VIEWER', []);

      liveEvent({ type: 'resync' });

      expect(api.list).toHaveBeenCalledTimes(2);
    });

    it('does not duplicate a task whose live event beat the HTTP response', async () => {
      const el = await render('MEMBER', []);
      const created = task('9', 'TODO', 0);
      const response = new Subject<TaskDto>();
      api.create.mockReturnValue(response);

      const input = el.querySelector<HTMLInputElement>('#quick-add-title');
      if (!input) throw new Error('quick add missing');
      input.value = 'Task 9';
      input.dispatchEvent(new Event('input'));
      el.querySelector('.quick-add')?.dispatchEvent(new Event('submit'));
      liveEvent({
        ...base,
        actorId: 'me',
        type: 'task.upserted',
        task: created,
      });
      response.next(created);
      fixture.detectChanges();

      expect(columnTitles(el, 'TODO')).toEqual(['Task 9']);
    });
  });
  describe('sprints', () => {
    const active = sprint('a', 'ACTIVE', {
      startDate: '2026-12-14',
      endDate: '2026-12-27',
      goal: 'Ship login',
    });

    it('shows only the active sprint on the board, with its progress', async () => {
      const el = await render(
        'MEMBER',
        [
          task('1', 'TODO', 0, 'me', 'a'),
          task('2', 'DONE', 0, 'me', 'a'),
          task('3', 'TODO', 0), // backlog
        ],
        [active, sprint('p', 'PLANNED')],
      );

      expect(columnTitles(el, 'TODO')).toEqual(['Task 1']);
      expect(columnTitles(el, 'DONE')).toEqual(['Task 2']);
      const bar = el.querySelector('.sprint-bar');
      expect(bar?.textContent).toContain('Sprint a');
      expect(bar?.textContent).toContain('Ship login');
      expect(bar?.textContent).toContain('1 of 2 done');
      expect(
        el.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'),
      ).toBe('50');
    });

    it('shows the backlog as a plain Kanban when no sprint is active', async () => {
      const el = await render(
        'MEMBER',
        [task('1', 'TODO', 0, 'me', 'p'), task('3', 'TODO', 0)],
        [sprint('p', 'PLANNED')],
      );

      expect(columnTitles(el, 'TODO')).toEqual(['Task 3']);
      expect(el.querySelector('.sprint-bar')).toBeNull();
    });

    it('quick-adds into the active sprint', async () => {
      const el = await render('MEMBER', [], [active]);
      api.create.mockReturnValue(of(task('9', 'TODO', 0, 'me', 'a')));

      const input = el.querySelector<HTMLInputElement>('#quick-add-title');
      if (!input) throw new Error('quick add missing');
      input.value = 'Task 9';
      input.dispatchEvent(new Event('input'));
      el.querySelector('.quick-add')?.dispatchEvent(new Event('submit'));
      fixture.detectChanges();

      expect(api.create).toHaveBeenCalledWith('ws-1', 'p-1', {
        title: 'Task 9',
        sprintId: 'a',
      });
    });

    it('renumbers only the columns in view on an optimistic move', async () => {
      const t1 = task('1', 'TODO', 0, 'me', 'a');
      const backlogTask = task('3', 'IN_PROGRESS', 0);
      await render('MEMBER', [t1, backlogTask], [active]);
      api.move.mockReturnValue(new Subject<TaskDto>());

      drop(t1, 'TODO', 'IN_PROGRESS', 0);

      const board = fixture.componentInstance as unknown as {
        tasks(): TaskDto[];
      };
      const byId = new Map(board.tasks().map((t) => [t.id, t]));
      expect(byId.get('1')).toMatchObject({
        status: 'IN_PROGRESS',
        position: 0,
      });
      // The backlog's In progress column was not touched.
      expect(byId.get('3')).toEqual(backlogTask);
    });

    it('completes the sprint, moving open tasks to a planned sprint', async () => {
      const el = await render(
        'MEMBER',
        [task('1', 'TODO', 0, 'me', 'a')],
        [active, sprint('p', 'PLANNED')],
      );
      sprintsApi.complete.mockReturnValue(of(active));

      const open = Array.from(
        el.querySelectorAll<HTMLElement>('.sprint-bar tf-button'),
      ).find((b) => b.textContent?.includes('Complete sprint'));
      open?.querySelector('button')?.click();
      fixture.detectChanges();
      const select = el.querySelector<HTMLSelectElement>('#complete-target');
      if (!select) throw new Error('complete form missing');
      select.value = 'p';
      select.dispatchEvent(new Event('change'));
      el.querySelector('.sprint-bar__complete')?.dispatchEvent(
        new Event('submit'),
      );
      fixture.detectChanges();

      expect(sprintsApi.complete).toHaveBeenCalledWith('ws-1', 'p-1', 'a', {
        moveOpenTasksTo: 'p',
      });
      // Reloaded afterwards: completing moved tasks.
      expect(sprintsApi.list).toHaveBeenCalledTimes(2);
      expect(api.list).toHaveBeenCalledTimes(2);
    });

    it('hides sprint management from viewers', async () => {
      const el = await render('VIEWER', [], [active]);

      expect(el.querySelector('.sprint-bar')).not.toBeNull();
      expect(el.querySelector('.sprint-bar tf-button')).toBeNull();
    });

    it('switches to the backlog view', async () => {
      const el = await render('MEMBER', [task('3', 'TODO', 0)], [active]);

      const tabs = el.querySelectorAll<HTMLButtonElement>('[role=tab]');
      tabs[1].click();
      fixture.detectChanges();

      expect(el.querySelector('tf-sprint-backlog')).not.toBeNull();
      expect(el.querySelector('.board')).toBeNull();
    });

    it('reloads tasks and sprints when sprints change elsewhere', async () => {
      await render('VIEWER', [], [active]);

      liveEvent({ type: 'sprints.changed', projectId: 'p-1', actorId: 'bob' });

      expect(sprintsApi.list).toHaveBeenCalledTimes(2);
      expect(api.list).toHaveBeenCalledTimes(2);
    });

    it('explains a failed sprint action', async () => {
      const el = await render('MEMBER', [], [active]);
      sprintsApi.complete.mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 409,
              error: { message: 'Only the active sprint can be completed' },
            }),
        ),
      );
      const board = fixture.componentInstance as unknown as {
        completeSprint(): void;
      };

      board.completeSprint();
      fixture.detectChanges();

      expect(el.querySelector('.board-error')?.textContent).toContain(
        'is another one already active?',
      );
    });
  });

  describe('helpers', () => {
    it('formats the local date', () => {
      expect(localToday(new Date(2026, 0, 5))).toBe('2026-01-05');
    });

    it('labels days left', () => {
      expect(daysLeftLabel(3)).toBe('3 days left');
      expect(daysLeftLabel(1)).toBe('1 day left');
      expect(daysLeftLabel(0)).toBe('Ends today');
      expect(daysLeftLabel(-2)).toBe('2 days overdue');
    });
  });
});
