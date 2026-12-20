import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SprintDto, TaskDto, TaskStatus } from '@teamflow/shared';
import {
  SprintBacklog,
  SprintStartIntent,
  SprintUpdateIntent,
  TaskSprintIntent,
} from './sprint-backlog';

function task(
  id: string,
  sprintId: string | null,
  status: TaskStatus = 'TODO',
  position = 0,
): TaskDto {
  return {
    id,
    projectId: 'p-1',
    number: Number(id),
    key: `WEB-${id}`,
    title: `Task ${id}`,
    description: null,
    status,
    priority: 'MEDIUM',
    position,
    sprintId,
    assignee: null,
    reporter: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function sprint(
  id: string,
  status: SprintDto['status'],
  number: number,
  extra: Partial<SprintDto> = {},
): SprintDto {
  return {
    id,
    projectId: 'p-1',
    number,
    name: `Sprint ${number}`,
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

describe('SprintBacklog', () => {
  let fixture: ComponentFixture<SprintBacklog>;
  let el: HTMLElement;

  function render(
    sprints: SprintDto[],
    tasks: TaskDto[],
    { canManage = true, canDelete = false } = {},
  ) {
    fixture = TestBed.createComponent(SprintBacklog);
    fixture.componentRef.setInput('sprints', sprints);
    fixture.componentRef.setInput('tasks', tasks);
    fixture.componentRef.setInput('canManage', canManage);
    fixture.componentRef.setInput('canDelete', canDelete);
    fixture.componentRef.setInput('today', '2026-12-20');
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const headings = () =>
    Array.from(el.querySelectorAll('section h2')).map((h) =>
      h.textContent?.trim(),
    );
  const sectionFor = (name: string) =>
    Array.from(el.querySelectorAll<HTMLElement>('section')).find(
      (s) => s.querySelector('h2')?.textContent?.trim() === name,
    ) as HTMLElement;
  const titlesIn = (name: string) =>
    Array.from(sectionFor(name).querySelectorAll('.row__title')).map((t) =>
      t.textContent?.trim(),
    );
  const button = (scope: HTMLElement, label: string) => {
    const found = Array.from(scope.querySelectorAll('tf-button')).find((b) =>
      b.textContent?.includes(label),
    );
    const native = found?.querySelector('button');
    if (!native) throw new Error(`${label} button missing`);
    return native;
  };

  it('lists the active sprint, then planned ones, then the backlog', () => {
    render(
      [
        sprint('p2', 'PLANNED', 3),
        sprint('a', 'ACTIVE', 1),
        sprint('p1', 'PLANNED', 2),
        sprint('c', 'COMPLETED', 0, { taskCount: 4, doneCount: 3 }),
      ],
      [
        task('1', 'a', 'DONE'),
        task('2', 'a', 'TODO'),
        task('3', null),
        task('4', 'p1'),
      ],
    );

    expect(headings()).toEqual(['Sprint 1', 'Sprint 2', 'Sprint 3', 'Backlog']);
    // Within a sprint: by status column, then position.
    expect(titlesIn('Sprint 1')).toEqual(['Task 2', 'Task 1']);
    expect(titlesIn('Backlog')).toEqual(['Task 3']);
    expect(el.querySelector('.completed')?.textContent).toContain(
      '3 of 4 done',
    );
  });

  it('moves a task to another sprint or back to the backlog', () => {
    render([sprint('p1', 'PLANNED', 1)], [task('3', null), task('4', 'p1')]);
    const moves: TaskSprintIntent[] = [];
    fixture.componentInstance.moveTask.subscribe((m) => moves.push(m));

    const backlogSelect = el.querySelector<HTMLSelectElement>('#move-3');
    const sprintSelect = el.querySelector<HTMLSelectElement>('#move-4');
    if (!backlogSelect || !sprintSelect) throw new Error('selects missing');
    backlogSelect.value = 'p1';
    backlogSelect.dispatchEvent(new Event('change'));
    sprintSelect.value = '';
    sprintSelect.dispatchEvent(new Event('change'));

    expect(moves).toEqual([
      { taskId: '3', sprintId: 'p1' },
      { taskId: '4', sprintId: null },
    ]);
  });

  it('starts a sprint with today and a two-week default', () => {
    render([sprint('p1', 'PLANNED', 1)], []);
    const started: SprintStartIntent[] = [];
    fixture.componentInstance.startSprint.subscribe((s) => started.push(s));

    button(el, 'Start sprint').click();
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('#sprint-start')?.value).toBe(
      '2026-12-20',
    );
    expect(el.querySelector<HTMLInputElement>('#sprint-end')?.value).toBe(
      '2027-01-02',
    );
    const goal = el.querySelector<HTMLTextAreaElement>('#sprint-goal');
    if (!goal) throw new Error('goal missing');
    goal.value = ' Ship login ';
    goal.dispatchEvent(new Event('input'));
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(started).toEqual([
      {
        sprintId: 'p1',
        request: {
          startDate: '2026-12-20',
          endDate: '2027-01-02',
          goal: 'Ship login',
        },
      },
    ]);
    expect(el.querySelector('form')).toBeNull();
  });

  it('checks dates before emitting', () => {
    render([sprint('p1', 'PLANNED', 1)], []);
    const started: SprintStartIntent[] = [];
    fixture.componentInstance.startSprint.subscribe((s) => started.push(s));

    button(el, 'Start sprint').click();
    fixture.detectChanges();
    const end = el.querySelector<HTMLInputElement>('#sprint-end');
    if (!end) throw new Error('end missing');
    end.value = '2026-12-19';
    end.dispatchEvent(new Event('input'));
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(started).toEqual([]);
    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'end date must be after the start date',
    );
  });

  it('cannot start a second sprint while one is active', () => {
    render([sprint('a', 'ACTIVE', 1), sprint('p1', 'PLANNED', 2)], []);

    expect(button(sectionFor('Sprint 2'), 'Start sprint').disabled).toBe(true);
  });

  it('edits a sprint name and goal', () => {
    render([sprint('p1', 'PLANNED', 1, { goal: 'Old' })], []);
    const updates: SprintUpdateIntent[] = [];
    fixture.componentInstance.updateSprint.subscribe((u) => updates.push(u));

    button(el, 'Edit').click();
    fixture.detectChanges();
    const name = el.querySelector<HTMLInputElement>('#sprint-name');
    if (!name) throw new Error('name missing');
    name.value = 'Launch';
    name.dispatchEvent(new Event('input'));
    el.querySelector('form')?.dispatchEvent(new Event('submit'));

    expect(updates).toEqual([
      {
        sprintId: 'p1',
        request: {
          name: 'Launch',
          goal: 'Old',
          startDate: null,
          endDate: null,
        },
      },
    ]);
  });

  it('offers delete to admins only, after confirmation', () => {
    render([sprint('p1', 'PLANNED', 1)], [task('4', 'p1')], {
      canDelete: true,
    });
    const deleted: string[] = [];
    fixture.componentInstance.deleteSprint.subscribe((id) => deleted.push(id));
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);

    el.querySelector<HTMLElement>(
      '[aria-label="Delete Sprint 1"] button',
    )?.click();

    expect(confirmSpy.mock.calls[0][0]).toContain(
      'Its 1 task will go back to the backlog',
    );
    expect(deleted).toEqual(['p1']);
    confirmSpy.mockRestore();
  });

  it('is read-only without the manage permission', () => {
    render([sprint('p1', 'PLANNED', 1)], [task('3', null)], {
      canManage: false,
    });

    expect(el.querySelector('tf-button')).toBeNull();
    expect(el.querySelector('select')).toBeNull();
  });
});
