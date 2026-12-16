import { describe, expect, it } from 'vitest';
import { formatStatus, formatVersion, getAppStatus } from '../../src/app/status.js';

describe('application status', () => {
  it('reports the offline bootstrap identity', () => {
    expect(getAppStatus()).toMatchObject({
      name: 'amocli',
      version: '0.3.0',
      mode: 'offline-bootstrap',
    });
  });

  it('formats version and status output', () => {
    expect(formatVersion()).toBe('amocli 0.3.0');
    expect(JSON.parse(formatStatus())).toMatchObject({ name: 'amocli' });
  });
});
