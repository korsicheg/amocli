import type { RateLimit } from './contracts/risk.js';

export interface RateLimiter {
  check(key: string, limit: RateLimit, nowMs: number, commit: boolean): boolean;
  reset(): void;
}

type Bucket = {
  tokens: number;
  lastRefillMs: number;
};

export class TokenBucketRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  check(key: string, limit: RateLimit, nowMs: number, commit: boolean): boolean {
    if (!Number.isFinite(nowMs) || nowMs < 0) return false;
    const existing = this.buckets.get(key);
    const bucket = existing ?? { tokens: limit.burst, lastRefillMs: nowMs };
    const elapsedMs = Math.max(0, nowMs - bucket.lastRefillMs);
    const replenished = Math.min(
      limit.burst,
      bucket.tokens + (elapsedMs / 1000) * limit.maxRequestsPerSecond,
    );
    const allowed = replenished >= 1;
    if (commit) {
      this.buckets.set(key, {
        tokens: allowed ? replenished - 1 : replenished,
        lastRefillMs: nowMs,
      });
    }
    return allowed;
  }

  reset(): void {
    this.buckets.clear();
  }
}

export function createRateLimiter(): RateLimiter {
  return new TokenBucketRateLimiter();
}
