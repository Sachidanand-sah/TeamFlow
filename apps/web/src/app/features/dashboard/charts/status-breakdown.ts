import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  signal,
} from '@angular/core';
import {
  StatusCounts,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  TaskStatus,
} from '@teamflow/shared';
import { STATUS_COLORS } from './status-colors';

interface Segment {
  status: TaskStatus;
  label: string;
  count: number;
  percent: number;
  color: string;
}

/**
 * Dumb: part-to-whole of tasks per status as one segmented bar plus a legend that
 * also carries every number, so identity and value never rely on colour alone.
 * Hovering a segment or legend row highlights that status.
 */
@Component({
  selector: 'tf-status-breakdown',
  template: `
    @if (total() === 0) {
      <p class="empty">No tasks yet.</p>
    } @else {
      <div
        class="bar"
        [class.bar--compact]="compact()"
        role="img"
        [attr.aria-label]="summary()"
        (mouseleave)="active.set(null)"
      >
        @for (s of visibleSegments(); track s.status) {
          <span
            class="bar__segment"
            [class.bar__segment--dim]="
              active() !== null && active() !== s.status
            "
            [style.flex-grow]="s.count"
            [style.background]="s.color"
            (mouseenter)="active.set(s.status)"
          >
            @if (!compact() && active() === s.status) {
              <span class="tip" role="presentation">
                <strong>{{ s.label }}</strong> {{ s.count }} · {{ s.percent }}%
              </span>
            }
          </span>
        }
      </div>
      @if (!compact()) {
        <ul class="legend" (mouseleave)="active.set(null)">
          @for (s of segments(); track s.status) {
            <li
              class="legend__item"
              [class.legend__item--dim]="
                active() !== null && active() !== s.status
              "
              (mouseenter)="active.set(s.status)"
            >
              <span class="legend__swatch" [style.background]="s.color"></span>
              <span class="legend__label">{{ s.label }}</span>
              <span class="legend__value">{{ s.count }}</span>
              <span class="legend__percent">{{ s.percent }}%</span>
            </li>
          }
        </ul>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .empty {
      margin: 0;
      color: var(--tf-color-text-muted);
    }
    .bar {
      display: flex;
      gap: 2px;
      height: 0.875rem;
    }
    .bar--compact {
      height: 0.375rem;
    }
    .bar__segment {
      position: relative;
      min-width: 4px;
      border-radius: 4px;
      transition: opacity 150ms ease;
    }
    .bar__segment--dim,
    .legend__item--dim {
      opacity: 0.35;
    }
    .tip {
      position: absolute;
      bottom: calc(100% + 8px);
      left: 50%;
      z-index: 2;
      padding: 0.3rem 0.55rem;
      border: 1px solid var(--tf-color-border);
      border-radius: var(--tf-radius-sm);
      background: var(--tf-color-surface);
      box-shadow: var(--tf-shadow-md);
      color: var(--tf-color-text);
      font-size: 0.75rem;
      white-space: nowrap;
      transform: translateX(-50%);
      pointer-events: none;
    }
    .legend {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
      gap: 0.5rem 1rem;
      margin: 1.25rem 0 0;
      padding: 0;
      list-style: none;
    }
    .legend__item {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.8125rem;
      transition: opacity 150ms ease;
    }
    .legend__swatch {
      width: 0.625rem;
      height: 0.625rem;
      flex-shrink: 0;
      border-radius: 3px;
    }
    .legend__label {
      color: var(--tf-color-text-muted);
    }
    .legend__value {
      margin-left: auto;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .legend__percent {
      width: 2.5rem;
      color: var(--tf-color-text-subtle);
      font-size: 0.75rem;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatusBreakdown {
  readonly counts = input.required<StatusCounts>();
  /** Thin bar only, no legend (used inside workspace cards). */
  readonly compact = input(false);

  protected readonly active = signal<TaskStatus | null>(null);

  protected readonly total = computed(() =>
    TASK_STATUSES.reduce((sum, s) => sum + this.counts()[s], 0),
  );

  protected readonly segments = computed<Segment[]>(() => {
    const total = this.total();
    return TASK_STATUSES.map((status) => {
      const count = this.counts()[status];
      return {
        status,
        label: TASK_STATUS_LABELS[status],
        count,
        percent: total === 0 ? 0 : Math.round((count / total) * 100),
        color: STATUS_COLORS[status],
      };
    });
  });

  protected readonly visibleSegments = computed(() =>
    this.segments().filter((s) => s.count > 0),
  );

  /** What a screen reader hears instead of the bar. */
  protected readonly summary = computed(() =>
    this.segments()
      .map((s) => `${s.label}: ${s.count}`)
      .join(', '),
  );
}
