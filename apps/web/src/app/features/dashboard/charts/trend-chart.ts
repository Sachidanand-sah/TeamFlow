import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  signal,
} from '@angular/core';
import { DashboardTrendPoint } from '@teamflow/shared';

interface Column {
  date: string;
  label: string;
  completed: number;
  /** Bar height as % of the plot. */
  height: number;
}

// Dates are UTC calendar days ("YYYY-MM-DD"), so format them in UTC too.
const DAY_FORMAT = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/**
 * Dumb: tasks completed per day as a column chart (one series, so no legend).
 * Hover a day for its exact value; a visually hidden table gives screen readers
 * the same data.
 */
@Component({
  selector: 'tf-trend-chart',
  template: `
    <div class="chart" aria-hidden="true">
      <div class="axis">
        <span>{{ max() }}</span>
        <span>0</span>
      </div>
      <div class="plot" (mouseleave)="active.set(null)">
        @for (c of columns(); track c.date; let i = $index) {
          <div class="col" (mouseenter)="active.set(i)">
            <span
              class="col__bar"
              [class.col__bar--zero]="c.completed === 0"
              [class.col__bar--active]="active() === i"
              [style.height.%]="c.height"
            ></span>
            @if (active() === i) {
              <span
                class="tip"
                [class.tip--end]="i >= columns().length - 3"
                [style.bottom]="'calc(' + c.height + '% + 8px)'"
              >
                <strong>{{ c.completed }}</strong> completed · {{ c.label }}
              </span>
            }
          </div>
        }
      </div>
    </div>
    <div class="x-labels" aria-hidden="true">
      <span>{{ columns()[0]?.label }}</span>
      <span>Today</span>
    </div>
    <table class="visually-hidden">
      <caption>
        Tasks completed per day
      </caption>
      <thead>
        <tr>
          <th scope="col">Day</th>
          <th scope="col">Completed</th>
        </tr>
      </thead>
      <tbody>
        @for (c of columns(); track c.date) {
          <tr>
            <td>{{ c.label }}</td>
            <td>{{ c.completed }}</td>
          </tr>
        }
      </tbody>
    </table>
  `,
  styles: `
    :host {
      display: block;
    }
    .chart {
      display: flex;
      gap: 0.5rem;
      height: 8.5rem;
    }
    .axis {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      color: var(--tf-color-text-subtle);
      font-size: 0.6875rem;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
    .plot {
      display: flex;
      flex: 1;
      align-items: flex-end;
      gap: 2px;
      position: relative;
      border-bottom: 1px solid var(--tf-color-border-strong);
    }
    /* Recessive gridline at the axis maximum. */
    .plot::before {
      content: '';
      position: absolute;
      inset: 0 0 auto;
      border-top: 1px dashed var(--tf-color-border);
    }
    .col {
      position: relative;
      display: flex;
      flex: 1;
      align-items: flex-end;
      height: 100%;
      cursor: default;
    }
    .col__bar {
      width: 100%;
      max-width: 1.75rem;
      margin: 0 auto;
      border-radius: 4px 4px 0 0;
      background: var(--tf-chart-bar);
      opacity: 0.85;
      transition:
        opacity 150ms ease,
        height 400ms ease;
    }
    .col__bar--zero {
      height: 2px !important;
      background: var(--tf-color-border-strong);
    }
    .col__bar--active {
      opacity: 1;
    }
    /* Sits just above its bar, inside the plot (bottom set inline). */
    .tip {
      position: absolute;
      left: 50%;
      z-index: 2;
      padding: 0.3rem 0.55rem;
      border: 1px solid var(--tf-color-border);
      border-radius: var(--tf-radius-sm);
      background: var(--tf-color-surface);
      box-shadow: var(--tf-shadow-md);
      font-size: 0.75rem;
      white-space: nowrap;
      transform: translateX(-50%);
      pointer-events: none;
    }
    /* Near the right edge, open leftwards so the tip is not clipped. */
    .tip--end {
      left: auto;
      right: 0;
      transform: none;
    }
    .x-labels {
      display: flex;
      justify-content: space-between;
      margin: 0.375rem 0 0 1.5rem;
      color: var(--tf-color-text-subtle);
      font-size: 0.6875rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TrendChart {
  readonly points = input.required<DashboardTrendPoint[]>();

  protected readonly active = signal<number | null>(null);

  /** Round the axis top up to a "nice" number so bars never touch the top. */
  protected readonly max = computed(() => {
    const peak = Math.max(0, ...this.points().map((p) => p.completed));
    if (peak <= 4) {
      return 4;
    }
    const magnitude = 10 ** Math.floor(Math.log10(peak));
    return Math.ceil(peak / (magnitude / 2)) * (magnitude / 2);
  });

  protected readonly columns = computed<Column[]>(() =>
    this.points().map((p) => ({
      date: p.date,
      label: DAY_FORMAT.format(new Date(`${p.date}T00:00:00Z`)),
      completed: p.completed,
      height: (p.completed / this.max()) * 100,
    })),
  );
}
