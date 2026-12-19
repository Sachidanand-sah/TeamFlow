import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import {
  completionPercent,
  DashboardActivityDto,
  DashboardDto,
  describeActivity,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
} from '@teamflow/shared';
import {
  AvatarComponent,
  colorFor,
  IconComponent,
  IconName,
} from '@teamflow/ui';
import { AuthService } from '../../core/auth/auth.service';
import { DashboardApi } from '../../core/dashboard/dashboard.api';
import { httpErrorMessage } from '../../core/http-error-message';
import { relativeTime } from '../../core/relative-time';
import { RoleBadge } from '../workspaces/role-badge';
import { PriorityBars } from './charts/priority-bars';
import { StatusBreakdown } from './charts/status-breakdown';
import { STATUS_COLORS } from './charts/status-colors';
import { TrendChart } from './charts/trend-chart';

interface Kpi {
  label: string;
  value: number;
  hint: string;
  icon: IconName;
}

/** Smart: loads the cross-workspace summary and lays out the dumb chart components. */
@Component({
  selector: 'tf-dashboard-page',
  imports: [
    RouterLink,
    AvatarComponent,
    IconComponent,
    RoleBadge,
    StatusBreakdown,
    TrendChart,
    PriorityBars,
  ],
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPage implements OnInit {
  private readonly api = inject(DashboardApi);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly auth = inject(AuthService);

  protected readonly data = signal<DashboardDto | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly colorFor = colorFor;
  protected readonly relativeTime = relativeTime;
  protected readonly completionPercent = completionPercent;
  protected readonly statusLabels = TASK_STATUS_LABELS;
  protected readonly priorityLabels = TASK_PRIORITY_LABELS;
  protected readonly statusColors = STATUS_COLORS;

  protected readonly greeting = computed(() => {
    const hour = new Date().getHours();
    const part = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
    const name = this.auth.user()?.name.split(' ')[0];
    return name ? `Good ${part}, ${name}` : `Good ${part}`;
  });

  protected readonly today = new Intl.DateTimeFormat('en', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(new Date());

  protected readonly kpis = computed<Kpi[]>(() => {
    const d = this.data();
    if (!d) {
      return [];
    }
    const t = d.totals;
    const done = completionPercent(t.completedTasks, t.tasks);
    const lastWeek = d.completedTrend
      .slice(-7)
      .reduce((sum, p) => sum + p.completed, 0);
    return [
      {
        label: 'Open tasks',
        value: t.openTasks,
        hint: `of ${t.tasks} total`,
        icon: 'kanban',
      },
      {
        label: 'Completed',
        value: t.completedTasks,
        hint: `${done}% of all tasks`,
        icon: 'check-circle',
      },
      {
        label: 'Assigned to you',
        value: t.assignedToMe,
        hint: 'open and waiting on you',
        icon: 'user-check',
      },
      {
        label: 'Done this week',
        value: lastWeek,
        hint: 'moved to Done, last 7 days',
        icon: 'trending-up',
      },
      {
        label: 'Projects',
        value: t.projects,
        hint: `in ${t.workspaces} workspace${t.workspaces === 1 ? '' : 's'}`,
        icon: 'folder',
      },
    ];
  });

  protected readonly completedInTrend = computed(
    () => this.data()?.completedTrend.reduce((s, p) => s + p.completed, 0) ?? 0,
  );

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api
      .get()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.data.set(data);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.error.set(httpErrorMessage(error));
          this.loading.set(false);
        },
      });
  }

  protected describe(activity: DashboardActivityDto): string {
    return describeActivity(activity);
  }
}
