import { TaskStatus } from '@teamflow/shared';

/** Design tokens per status (styles.scss), so charts follow the theme automatically. */
export const STATUS_COLORS: Record<TaskStatus, string> = {
  TODO: 'var(--tf-status-todo)',
  IN_PROGRESS: 'var(--tf-status-in-progress)',
  IN_REVIEW: 'var(--tf-status-in-review)',
  DONE: 'var(--tf-status-done)',
};
