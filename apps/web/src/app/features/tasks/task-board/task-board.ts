import {
  CdkDrag,
  CdkDragDrop,
  CdkDropList,
  CdkDropListGroup,
} from '@angular/cdk/drag-drop';
import { ButtonComponent, IconComponent } from '@teamflow/ui';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  canDeleteSprint,
  canDeleteTask,
  canEditTasks,
  canManageSprints,
  MemberDto,
  moveTask,
  SprintDto,
  sprintDaysLeft,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  TASK_TITLE_MAX_LENGTH,
  TaskDto,
  TaskStatus,
  UpdateTaskRequest,
  WorkspaceRole,
} from '@teamflow/shared';
import { catchError, forkJoin, map, Observable, of, switchMap } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { TaskRef } from '../../../core/comments/comments.api';
import { httpErrorMessage } from '../../../core/http-error-message';
import {
  BoardStreamEvent,
  RealtimeService,
} from '../../../core/realtime/realtime.service';
import { SprintsApi } from '../../../core/sprints/sprints.api';
import { TasksApi } from '../../../core/tasks/tasks.api';
import { WorkspacesApi } from '../../../core/workspaces/workspaces.api';
import {
  SprintBacklog,
  SprintStartIntent,
  SprintUpdateIntent,
  shortDate,
  TaskSprintIntent,
} from '../../sprints/sprint-backlog/sprint-backlog';
import { TaskAttachments } from '../task-attachments/task-attachments';
import { TaskCard } from '../task-card';
import { TaskComments } from '../task-comments/task-comments';
import { TaskPanel } from '../task-panel/task-panel';

const TASK_ERRORS = {
  400: 'That person or sprint is not available for this project.',
  403: 'Your role does not allow this.',
  404: 'This task no longer exists. Reload the page.',
};

const SPRINT_ERRORS = {
  400: 'Check the sprint dates: the end must be after the start, at most 90 days.',
  409: 'The sprint changed meanwhile (is another one already active?). Reload the page.',
  403: 'Your role does not allow this.',
  404: 'This sprint no longer exists. Reload the page.',
};

/** The browser's local date as `YYYY-MM-DD` (sprint dates are calendar days). */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** "3 days left", "Ends today", "2 days overdue". */
export function daysLeftLabel(days: number): string {
  if (days === 0) return 'Ends today';
  const n = Math.abs(days);
  const unit = n === 1 ? 'day' : 'days';
  return days > 0 ? `${n} ${unit} left` : `${n} ${unit} overdue`;
}

export type BoardView = 'board' | 'backlog';

/**
 * Smart: owns the board state (tasks, members, sprints) and every task and
 * sprint action.
 *
 * With an active sprint, the board shows only that sprint's tasks; without one it
 * shows the backlog, so a project that never uses sprints works as a plain Kanban.
 * Positions are per (sprint, status) column, so optimistic moves only renumber the
 * tasks in view.
 *
 * Moves are OPTIMISTIC: the card moves immediately using the shared `moveTask`
 * (the same ordering the API applies), then the request is sent. If it fails, the
 * previous board is restored. WHY: dragging must feel instant; waiting ~100 ms for the
 * server before the card lands would feel broken.
 */
@Component({
  selector: 'tf-task-board',
  imports: [
    CdkDropListGroup,
    CdkDropList,
    CdkDrag,
    ReactiveFormsModule,
    ButtonComponent,
    IconComponent,
    SprintBacklog,
    TaskAttachments,
    TaskCard,
    TaskComments,
    TaskPanel,
  ],
  templateUrl: './task-board.html',
  styleUrl: './task-board.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TaskBoard implements OnInit {
  readonly workspaceId = input.required<string>();
  readonly projectId = input.required<string>();
  readonly role = input.required<WorkspaceRole>();

  private readonly api = inject(TasksApi);
  private readonly sprintsApi = inject(SprintsApi);
  private readonly workspacesApi = inject(WorkspacesApi);
  private readonly auth = inject(AuthService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  /** The open panel's comment thread, to forward live comment events to. */
  private readonly comments = viewChild(TaskComments);

  protected readonly statuses = TASK_STATUSES;
  protected readonly labels = TASK_STATUS_LABELS;

  protected readonly tasks = signal<TaskDto[]>([]);
  protected readonly sprints = signal<SprintDto[]>([]);
  protected readonly view = signal<BoardView>('board');
  protected readonly sprintBusy = signal(false);
  protected readonly completing = signal(false);
  /** '' = backlog, else a planned sprint id. */
  protected readonly completeTarget = signal('');
  protected readonly today = signal(localToday());
  protected readonly members = signal<MemberDto[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly boardError = signal<string | null>(null);
  protected readonly selectedId = signal<string | null>(null);
  protected readonly panelBusy = signal(false);
  protected readonly panelError = signal<string | null>(null);
  protected readonly adding = signal(false);

  protected readonly canEdit = computed(() => canEditTasks(this.role()));
  protected readonly canManage = computed(() => canManageSprints(this.role()));
  protected readonly canDeleteSprints = computed(() =>
    canDeleteSprint(this.role()),
  );

  protected readonly activeSprint = computed(
    () => this.sprints().find((s) => s.status === 'ACTIVE') ?? null,
  );
  /** Sprint whose tasks the board shows: the active one, else the backlog (null). */
  private readonly scopeSprintId = computed(
    () => this.activeSprint()?.id ?? null,
  );
  protected readonly boardTasks = computed(() =>
    this.tasks().filter((t) => t.sprintId === this.scopeSprintId()),
  );
  protected readonly plannedSprints = computed(() =>
    this.sprints().filter((s) => s.status === 'PLANNED'),
  );
  /** Live from the tasks in view, so it moves as cards are dragged to Done. */
  protected readonly progress = computed(() => {
    const tasks = this.boardTasks();
    const done = tasks.filter((t) => t.status === 'DONE').length;
    return {
      done,
      total: tasks.length,
      open: tasks.length - done,
      percent: tasks.length ? Math.round((done / tasks.length) * 100) : 0,
    };
  });
  protected readonly daysLeft = computed(() => {
    const sprint = this.activeSprint();
    const days = sprint ? sprintDaysLeft(sprint, this.today()) : null;
    return days === null
      ? null
      : { label: daysLeftLabel(days), late: days < 0 };
  });
  protected readonly sprintDates = computed(() => {
    const sprint = this.activeSprint();
    return sprint?.startDate && sprint.endDate
      ? `${shortDate(sprint.startDate)} – ${shortDate(sprint.endDate)}`
      : null;
  });
  protected readonly currentUserId = computed(
    () => this.auth.user()?.id ?? null,
  );

  /** Tasks grouped by column, each sorted by position. */
  protected readonly columns = computed(() => {
    const grouped = Object.fromEntries(
      TASK_STATUSES.map((s) => [s, [] as TaskDto[]]),
    ) as Record<TaskStatus, TaskDto[]>;
    for (const task of this.boardTasks()) {
      grouped[task.status].push(task);
    }
    for (const status of TASK_STATUSES) {
      grouped[status].sort((a, b) => a.position - b.position);
    }
    return grouped;
  });

  protected readonly selected = computed(
    () => this.tasks().find((t) => t.id === this.selectedId()) ?? null,
  );
  /** Changes only when another task is selected, so comments reload only then. */
  protected readonly selectedRef = computed<TaskRef | null>(() => {
    const taskId = this.selectedId();
    return taskId
      ? { workspaceId: this.workspaceId(), projectId: this.projectId(), taskId }
      : null;
  });
  protected readonly canDeleteSelected = computed(() => {
    const task = this.selected();
    return (
      task !== null &&
      canDeleteTask(this.role(), task.reporter?.userId === this.auth.user()?.id)
    );
  });

  protected readonly quickAdd = inject(NonNullableFormBuilder).group({
    title: [
      '',
      [Validators.required, Validators.maxLength(TASK_TITLE_MAX_LENGTH)],
    ],
  });

  private readonly ids$ = toObservable(
    computed(() => [this.workspaceId(), this.projectId()] as const),
  );

  ngOnInit(): void {
    this.ids$
      .pipe(
        switchMap(([workspaceId, projectId]) =>
          forkJoin({
            tasks: this.api.list(workspaceId, projectId),
            members: this.workspacesApi.listMembers(workspaceId),
            sprints: this.sprintsApi.list(workspaceId, projectId),
          }).pipe(
            map((loaded) => ({ loaded })),
            catchError((error: unknown) => of({ error })),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => {
        this.loading.set(false);
        if ('error' in result) {
          this.loadError.set(httpErrorMessage(result.error));
          return;
        }
        this.tasks.set(result.loaded.tasks);
        this.members.set(result.loaded.members);
        this.sprints.set(result.loaded.sprints);
        this.loadError.set(null);
      });

    // Live updates from other people working on the same board.
    this.ids$
      .pipe(
        switchMap(([workspaceId, projectId]) =>
          this.realtime.boardEvents(workspaceId, projectId),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => this.applyLiveEvent(event));
  }

  private applyLiveEvent(event: BoardStreamEvent): void {
    switch (event.type) {
      case 'task.upserted':
        this.upsert(event.task);
        break;
      case 'task.moved':
        // Our own moves are already applied optimistically. Someone else's move
        // also renumbered other cards, so reload instead of guessing positions.
        if (event.actorId !== this.currentUserId()) this.reload();
        break;
      case 'task.deleted':
        this.tasks.update((list) => list.filter((t) => t.id !== event.taskId));
        if (this.selectedId() === event.taskId) this.closePanel();
        break;
      case 'comment.upserted':
        this.comments()?.upsert(event.comment);
        break;
      case 'comment.deleted':
        this.comments()?.removeLocal(event.commentId);
        break;
      case 'resync':
        this.reload(); // reconnected: we may have missed events
        this.reloadSprints();
        break;
      case 'sprints.changed':
        // Completing or deleting a sprint also moves tasks, so reload both.
        this.reloadSprints();
        this.reload();
        break;
      case 'activity.recorded':
        break; // the activity feed listens for these itself
    }
  }

  private reload(): void {
    this.api.list(this.workspaceId(), this.projectId()).subscribe({
      next: (tasks) => this.tasks.set(tasks),
      error: () => undefined, // keep the current board; the next event retries
    });
  }

  private reloadSprints(): void {
    this.sprintsApi.list(this.workspaceId(), this.projectId()).subscribe({
      next: (sprints) => this.sprints.set(sprints),
      error: () => undefined,
    });
  }

  protected createSprint(): void {
    this.runSprintAction(
      this.sprintsApi.create(this.workspaceId(), this.projectId(), {}),
    );
  }

  protected startSprint({ sprintId, request }: SprintStartIntent): void {
    this.runSprintAction(
      this.sprintsApi.start(
        this.workspaceId(),
        this.projectId(),
        sprintId,
        request,
      ),
      () => this.view.set('board'),
    );
  }

  protected updateSprint({ sprintId, request }: SprintUpdateIntent): void {
    this.runSprintAction(
      this.sprintsApi.update(
        this.workspaceId(),
        this.projectId(),
        sprintId,
        request,
      ),
    );
  }

  protected deleteSprint(sprintId: string): void {
    this.runSprintAction(
      this.sprintsApi.delete(this.workspaceId(), this.projectId(), sprintId),
    );
  }

  protected openCompleteForm(): void {
    this.completeTarget.set('');
    this.completing.set(true);
  }

  protected onCompleteTargetSelected(event: Event): void {
    this.completeTarget.set((event.target as HTMLSelectElement).value);
  }

  protected completeSprint(): void {
    const sprint = this.activeSprint();
    if (!sprint) return;
    this.runSprintAction(
      this.sprintsApi.complete(
        this.workspaceId(),
        this.projectId(),
        sprint.id,
        {
          moveOpenTasksTo: this.completeTarget() || null,
        },
      ),
      () => this.completing.set(false),
    );
  }

  /** From the backlog's "move to" select. Positions are assigned by the API. */
  protected moveToSprint({ taskId, sprintId }: TaskSprintIntent): void {
    this.boardError.set(null);
    this.api
      .update(this.workspaceId(), this.projectId(), taskId, { sprintId })
      .subscribe({
        next: (task) => this.upsert(task),
        error: (error: unknown) =>
          this.boardError.set(httpErrorMessage(error, TASK_ERRORS)),
      });
  }

  protected openTask(taskId: string): void {
    this.selectedId.set(taskId);
  }

  /** Sprint changes touch many tasks; reload rather than patch locally. */
  private runSprintAction<T>(
    request: Observable<T>,
    onSuccess?: () => void,
  ): void {
    this.sprintBusy.set(true);
    this.boardError.set(null);
    request.subscribe({
      next: () => {
        this.sprintBusy.set(false);
        onSuccess?.();
        this.reloadSprints();
        this.reload();
      },
      error: (error: unknown) => {
        this.sprintBusy.set(false);
        this.boardError.set(httpErrorMessage(error, SPRINT_ERRORS));
      },
    });
  }

  /** cdkDropList data is the column's status; item data is the task. */
  protected onDrop(event: CdkDragDrop<TaskStatus, TaskStatus, TaskDto>): void {
    const sameSpot =
      event.previousContainer.data === event.container.data &&
      event.previousIndex === event.currentIndex;
    if (!sameSpot) {
      this.move(event.item.data.id, event.container.data, event.currentIndex);
    }
  }

  /** From the panel's status select: append to the bottom of the new column. */
  protected changeStatus(status: TaskStatus): void {
    const task = this.selected();
    if (task) {
      this.move(task.id, status, this.columns()[status].length);
    }
  }

  protected addTask(): void {
    if (this.quickAdd.invalid) {
      return;
    }
    this.adding.set(true);
    this.boardError.set(null);
    this.api
      .create(this.workspaceId(), this.projectId(), {
        title: this.quickAdd.getRawValue().title,
        // Added from the sprint board, it belongs to that sprint.
        sprintId: this.scopeSprintId(),
      })
      .subscribe({
        next: (task) => {
          // upsert, not append: the live event for this task may have arrived first.
          this.upsert(task);
          this.quickAdd.reset();
          this.adding.set(false);
        },
        error: (error: unknown) => {
          this.boardError.set(httpErrorMessage(error, TASK_ERRORS));
          this.adding.set(false);
        },
      });
  }

  protected saveSelected(changes: UpdateTaskRequest): void {
    const task = this.selected();
    if (!task) {
      return;
    }
    this.runPanelAction(
      this.api.update(this.workspaceId(), this.projectId(), task.id, changes),
      (updated) => this.upsert(updated),
    );
  }

  protected deleteSelected(): void {
    const task = this.selected();
    if (!task) {
      return;
    }
    this.runPanelAction(
      this.api.delete(this.workspaceId(), this.projectId(), task.id),
      () => {
        this.selectedId.set(null);
        this.tasks.update((list) => list.filter((t) => t.id !== task.id));
      },
    );
  }

  protected closePanel(): void {
    this.selectedId.set(null);
    this.panelError.set(null);
  }

  private move(taskId: string, status: TaskStatus, index: number): void {
    const previous = this.tasks();
    const scope = this.scopeSprintId();
    // moveTask renumbers a column, so give it only the columns in view.
    const inView = previous.filter((t) => t.sprintId === scope);
    const others = previous.filter((t) => t.sprintId !== scope);
    this.tasks.set([...others, ...moveTask(inView, taskId, status, index)]);
    this.boardError.set(null);

    this.api
      .move(this.workspaceId(), this.projectId(), taskId, { status, index })
      .subscribe({
        next: (moved) => this.upsert(moved),
        error: (error: unknown) => {
          this.tasks.set(previous); // roll back the optimistic move
          this.boardError.set(httpErrorMessage(error, TASK_ERRORS));
        },
      });
  }

  /** Insert or replace by id: safe whichever of HTTP response / live event comes first. */
  private upsert(task: TaskDto): void {
    this.tasks.update((list) =>
      list.some((t) => t.id === task.id)
        ? list.map((t) => (t.id === task.id ? task : t))
        : [...list, task],
    );
  }

  private runPanelAction<T>(
    request: Observable<T>,
    onSuccess: (value: T) => void,
  ): void {
    this.panelBusy.set(true);
    this.panelError.set(null);
    request.subscribe({
      next: (value) => {
        onSuccess(value);
        this.panelBusy.set(false);
      },
      error: (error: unknown) => {
        this.panelError.set(httpErrorMessage(error, TASK_ERRORS));
        this.panelBusy.set(false);
      },
    });
  }
}
