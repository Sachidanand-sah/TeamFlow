/** Queue names, shared by producers and processors. */
export const NOTIFICATIONS_QUEUE = 'notifications';
export const MAINTENANCE_QUEUE = 'maintenance';
export const AUTH_EMAIL_QUEUE = 'auth-email';

/**
 * Notification jobs carry ids only; workers reload fresh data when they run, so an
 * email never contains stale or deleted content.
 */
export interface TaskAssignedJob {
  workspaceId: string;
  taskId: string;
  assigneeUserId: string;
  actorId: string;
}

/** Fan-out job: finds the recipients and enqueues one CommentEmailJob each. */
export interface CommentAddedJob {
  workspaceId: string;
  taskId: string;
  commentId: string;
  actorId: string;
}

/** Exactly one email, so a retry never re-sends to people who already got theirs. */
export interface CommentEmailJob extends CommentAddedJob {
  recipientUserId: string;
}

export const NOTIFICATION_JOBS = {
  taskAssigned: 'task-assigned',
  commentAdded: 'comment-added',
  commentEmail: 'comment-email',
} as const;

export const MAINTENANCE_CLEANUP_JOB = 'cleanup';

/**
 * "Send a password-reset link to this address."
 * Only the address is queued: the worker looks the account up and creates the token,
 * so the HTTP request does identical work whether or not the account exists, and the
 * raw token never sits in Redis.
 */
export interface PasswordResetRequestedJob {
  email: string;
}

export const AUTH_EMAIL_JOBS = {
  passwordReset: 'password-reset',
} as const;
