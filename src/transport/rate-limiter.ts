export interface RateLimiterOptions {
  readonly maxRequestsPerSecond?: number;
  readonly now?: () => number;
  readonly sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
}

export class RateLimiterConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RateLimiterConfigurationError';
  }
}

function abortReason(signal: AbortSignal | undefined): Error {
  return signal?.reason instanceof Error
    ? signal.reason
    : new DOMException('aborted', 'AbortError');
}

function defaultSleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  if (milliseconds <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, milliseconds);
    const abort = (): void => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    if (signal?.aborted) {
      clearTimeout(timer);
      reject(abortReason(signal));
      return;
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export class ConservativeRateLimiter {
  readonly #intervalMs: number;
  readonly #now: () => number;
  readonly #sleep: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
  #nextAvailableAt = 0;

  constructor(options: RateLimiterOptions = {}) {
    const maxRequestsPerSecond = options.maxRequestsPerSecond ?? 6;
    if (
      !Number.isFinite(maxRequestsPerSecond) ||
      maxRequestsPerSecond <= 0 ||
      maxRequestsPerSecond >= 7
    ) {
      throw new RateLimiterConfigurationError(
        'rate limit must be positive and below 7 requests per second',
      );
    }
    this.#intervalMs = 1000 / maxRequestsPerSecond;
    this.#now = options.now ?? Date.now;
    this.#sleep = options.sleep ?? defaultSleep;
  }

  get maxRequestsPerSecond(): number {
    return 1000 / this.#intervalMs;
  }

  get intervalMs(): number {
    return this.#intervalMs;
  }

  async acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw signal.reason ?? new DOMException('aborted', 'AbortError');
    const now = this.#now();
    const scheduledAt = Math.max(now, this.#nextAvailableAt);
    this.#nextAvailableAt = scheduledAt + this.#intervalMs;
    const wait = scheduledAt - now;
    if (wait > 0) await this.#sleep(wait, signal);
  }
}
