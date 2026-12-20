import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  addDays,
  DEFAULT_SPRINT_DAYS,
  SPRINT_GOAL_MAX_LENGTH,
  SPRINT_NAME_MAX_LENGTH,
  SprintDto,
  sprintDatesError,
  sortSprints,
  StartSprintRequest,
  TASK_STATUS_LABELS,
  TaskDto,
  UpdateSprintRequest,
} from '@teamflow/shared';
import {
  ButtonComponent,
  FormFieldComponent,
  IconComponent,
} from '@teamflow/ui';

export interface SprintStartIntent {
  sprintId: string;
  request: StartSprintRequest;
}

export interface SprintUpdateIntent {
  sprintId: string;
  request: UpdateSprintRequest;
}

export interface TaskSprintIntent {
  taskId: string;
  sprintId: string | null;
}

interface SprintGroup {
  sprint: SprintDto;
  tasks: TaskDto[];
}

/** Which sprint the inline form is open for, and what it does. */
interface FormTarget {
  sprintId: string;
  mode: 'start' | 'edit';
}

/** "2026-12-21" -> "21 Dec", without pulling in a date library. */
export function shortDate(dateOnly: string): string {
  const [year, month, day] = dateOnly.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  });
}

/**
 * Dumb: the planning view. Shows the open sprints and the backlog, each task with
 * a "move to" select, and emits intents; the board (smart parent) calls the API.
 */
@Component({
  selector: 'tf-sprint-backlog',
  imports: [
    NgTemplateOutlet,
    ReactiveFormsModule,
    ButtonComponent,
    FormFieldComponent,
    IconComponent,
  ],
  templateUrl: './sprint-backlog.html',
  styleUrl: './sprint-backlog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SprintBacklog {
  readonly tasks = input.required<TaskDto[]>();
  readonly sprints = input.required<SprintDto[]>();
  /** Members and up: create, edit, start sprints and move tasks between them. */
  readonly canManage = input(false);
  /** Admins and up. */
  readonly canDelete = input(false);
  readonly busy = input(false);
  /** Local `YYYY-MM-DD`; an input so the default dates are testable. */
  readonly today = input.required<string>();

  readonly createSprint = output<void>();
  readonly startSprint = output<SprintStartIntent>();
  readonly updateSprint = output<SprintUpdateIntent>();
  readonly deleteSprint = output<string>();
  readonly moveTask = output<TaskSprintIntent>();
  readonly openTask = output<string>();

  protected readonly shortDate = shortDate;
  protected readonly formTarget = signal<FormTarget | null>(null);
  protected readonly formError = signal<string | null>(null);

  protected readonly openSprints = computed<SprintGroup[]>(() =>
    sortSprints(this.sprints())
      .filter((s) => s.status !== 'COMPLETED')
      .map((sprint) => ({
        sprint,
        tasks: this.sorted(
          this.tasks().filter((t) => t.sprintId === sprint.id),
        ),
      })),
  );
  protected readonly completedSprints = computed(() =>
    sortSprints(this.sprints()).filter((s) => s.status === 'COMPLETED'),
  );
  protected readonly backlog = computed(() =>
    this.sorted(this.tasks().filter((t) => t.sprintId === null)),
  );
  protected readonly hasActive = computed(() =>
    this.sprints().some((s) => s.status === 'ACTIVE'),
  );

  protected readonly form = inject(NonNullableFormBuilder).group({
    name: [
      '',
      [Validators.required, Validators.maxLength(SPRINT_NAME_MAX_LENGTH)],
    ],
    goal: ['', [Validators.maxLength(SPRINT_GOAL_MAX_LENGTH)]],
    startDate: [''],
    endDate: [''],
  });

  protected openForm(sprint: SprintDto, mode: FormTarget['mode']): void {
    // Starting needs dates: suggest today + the default sprint length.
    const startDate =
      sprint.startDate ?? (mode === 'start' ? this.today() : '');
    const endDate =
      sprint.endDate ??
      (mode === 'start' && startDate
        ? addDays(startDate, DEFAULT_SPRINT_DAYS - 1)
        : '');
    this.form.reset({
      name: sprint.name,
      goal: sprint.goal ?? '',
      startDate,
      endDate,
    });
    this.formError.set(null);
    this.formTarget.set({ sprintId: sprint.id, mode });
  }

  protected closeForm(): void {
    this.formTarget.set(null);
    this.formError.set(null);
  }

  protected isFormFor(sprintId: string): boolean {
    return this.formTarget()?.sprintId === sprintId;
  }

  protected submitForm(): void {
    const target = this.formTarget();
    if (!target) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { name, goal, startDate, endDate } = this.form.getRawValue();
    const error = this.datesError(target.mode, startDate, endDate);
    if (error) {
      this.formError.set(error);
      return;
    }
    const trimmedGoal = goal.trim() || null;
    if (target.mode === 'start') {
      this.startSprint.emit({
        sprintId: target.sprintId,
        request: { startDate, endDate, goal: trimmedGoal },
      });
    } else {
      this.updateSprint.emit({
        sprintId: target.sprintId,
        request: {
          name: name.trim(),
          goal: trimmedGoal,
          startDate: startDate || null,
          endDate: endDate || null,
        },
      });
    }
    this.closeForm();
  }

  protected confirmDelete(sprint: SprintDto, taskCount: number): void {
    const moved = taskCount
      ? ` Its ${taskCount} task${taskCount === 1 ? '' : 's'} will go back to the backlog.`
      : '';
    if (confirm(`Delete ${sprint.name}?${moved}`)) {
      this.deleteSprint.emit(sprint.id);
    }
  }

  /** A method, not an index: ng-template context variables are untyped. */
  protected statusLabel(task: TaskDto): string {
    return TASK_STATUS_LABELS[task.status];
  }

  protected onMoveSelected(task: TaskDto, event: Event): void {
    const sprintId = (event.target as HTMLSelectElement).value || null;
    if (sprintId !== task.sprintId) {
      this.moveTask.emit({ taskId: task.id, sprintId });
    }
  }

  protected dateRange(sprint: SprintDto): string | null {
    if (!sprint.startDate || !sprint.endDate) return null;
    return `${shortDate(sprint.startDate)} – ${shortDate(sprint.endDate)}`;
  }

  /** Same check as the API, shown before the round-trip. */
  private datesError(
    mode: FormTarget['mode'],
    startDate: string,
    endDate: string,
  ): string | null {
    if (mode === 'start' && (!startDate || !endDate)) {
      return 'Pick a start and an end date';
    }
    if (Boolean(startDate) !== Boolean(endDate)) {
      return 'Set both dates or neither';
    }
    return startDate && endDate ? sprintDatesError(startDate, endDate) : null;
  }

  /** Planning order: by status column, then position. */
  private sorted(tasks: TaskDto[]): TaskDto[] {
    const order = Object.keys(TASK_STATUS_LABELS);
    return [...tasks].sort(
      (a, b) =>
        order.indexOf(a.status) - order.indexOf(b.status) ||
        a.position - b.position,
    );
  }
}
