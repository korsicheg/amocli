import { z } from 'zod';

export const DeadlineSchema = z
  .object({
    deadlineAt: z.number().int().nonnegative(),
  })
  .strict();
export type Deadline = z.infer<typeof DeadlineSchema>;

export const CancellationStateSchema = z.enum(['active', 'cancelled', 'deadline-exceeded']);
export type CancellationState = z.infer<typeof CancellationStateSchema>;

export const CancellationContextSchema = z
  .object({
    state: CancellationStateSchema,
    deadline: DeadlineSchema.optional(),
    reason: z.string().max(512).optional(),
  })
  .strict()
  .superRefine((context, issueContext) => {
    if (context.state === 'active' && context.reason !== undefined) {
      issueContext.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'active cancellation contexts cannot have a reason',
      });
    }
    if (context.state !== 'active' && context.reason === undefined) {
      issueContext.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'inactive cancellation contexts require a reason',
      });
    }
  });
export type CancellationContext = z.infer<typeof CancellationContextSchema>;

export type ExecutionContext = {
  readonly signal: AbortSignal;
  readonly deadline?: Deadline;
};

export function deadlineFromNow(nowMs: number, timeoutMs: number): Deadline {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) {
    throw new RangeError('nowMs must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError('timeoutMs must be a positive safe integer');
  }
  const deadlineAt = nowMs + timeoutMs;
  if (!Number.isSafeInteger(deadlineAt)) {
    throw new RangeError('deadlineAt must be a safe integer');
  }
  return DeadlineSchema.parse({ deadlineAt });
}

export function isDeadlineExceeded(deadline: Deadline, nowMs: number): boolean {
  return nowMs >= deadline.deadlineAt;
}
