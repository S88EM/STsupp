/**
 * Role-based data sanitization helpers.
 * Ensures internal time-tracking fields (originalEstimate, timeSpent)
 * are never exposed to CLIENT users in API responses or audit logs.
 */

export function sanitizeAiContextForRole<T>(aiContext: T, role?: string | null): T {
  if (role !== "CLIENT" || !aiContext || typeof aiContext !== "object" || Array.isArray(aiContext)) {
    return aiContext;
  }

  const copy = { ...(aiContext as Record<string, unknown>) };
  delete copy.originalEstimate;
  delete copy.timeSpent;
  return copy as T;
}

export function sanitizeTaskForRole<T extends { aiContext?: any }>(task: T, role?: string | null): T {
  if (role !== "CLIENT" || !task || typeof task !== "object") {
    return task;
  }

  return {
    ...task,
    aiContext: sanitizeAiContextForRole(task.aiContext, role),
  };
}

export function sanitizeAuditLogsForRole<T extends { details?: any }>(
  logs: T[],
  role?: string | null
): T[] {
  if (role !== "CLIENT" || !Array.isArray(logs)) {
    return logs;
  }

  return logs.map((log) => {
    if (!log || typeof log !== "object") return log;
    const details = log.details;
    if (!details || typeof details !== "object" || Array.isArray(details)) {
      return log;
    }

    const changes = (details as Record<string, any>).changes;
    if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
      return log;
    }

    const sanitizedChanges = { ...changes };
    delete sanitizedChanges.originalEstimate;
    delete sanitizedChanges.timeSpent;

    return {
      ...log,
      details: {
        ...details,
        changes: sanitizedChanges,
      },
    };
  });
}
