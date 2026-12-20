import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import {
  PriorityCounts,
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  TaskPriority,
} from '@teamflow/shared';

interface Row {
  priority: TaskPriority;
  label: string;
  count: number;
  width: number;
}

/**
 * Dumb: open tasks per priority as horizontal bars, most urgent on top. One series
 * (one colour); the label and value sit beside each bar, so no legend is needed.
 */
@Component({
  selector: 'tf-priority-bars',
  template: `
    <ul class="rows">
      @for (row of rows(); track row.priority) {
        <li class="row" [attr.aria-label]="row.label + ': ' + row.count">
          <span class="row__label">{{ row.label }}</span>
          <span class="row__track" aria-hidden="true">
            <span
              class="row__bar"
              [class.row__bar--zero]="row.count === 0"
              [style.width.%]="row.width"
            ></span>
          </span>
          <span class="row__value">{{ row.count }}</span>
        </li>
      }
    </ul>
  `,
  styles: `
    .rows {
      display: grid;
      gap: 0.875rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .row {
      display: grid;
      grid-template-columns: 4rem 1fr 2rem;
      align-items: center;
      gap: 0.75rem;
      font-size: 0.8125rem;
    }
    .row__label {
      color: var(--tf-color-text-muted);
    }
    .row__track {
      height: 0.5rem;
      border-radius: 4px;
      background: var(--tf-chart-track);
      overflow: hidden;
    }
    .row__bar {
      display: block;
      height: 100%;
      border-radius: 4px;
      background: var(--tf-chart-bar);
      transition: width 400ms ease;
    }
    .row__bar--zero {
      width: 0 !important;
    }
    .row__value {
      font-weight: 600;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PriorityBars {
  readonly counts = input.required<PriorityCounts>();

  protected readonly rows = computed<Row[]>(() => {
    const max = Math.max(1, ...TASK_PRIORITIES.map((p) => this.counts()[p]));
    return [...TASK_PRIORITIES].reverse().map((priority) => ({
      priority,
      label: TASK_PRIORITY_LABELS[priority],
      count: this.counts()[priority],
      width: (this.counts()[priority] / max) * 100,
    }));
  });
}
