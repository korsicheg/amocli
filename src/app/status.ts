import { APP_NAME, APP_VERSION } from './constants.js';

export type AppStatus = {
  name: string;
  version: string;
  runtime: string;
  mode: 'offline-bootstrap';
};

export function getAppStatus(): AppStatus {
  return {
    name: APP_NAME,
    version: APP_VERSION,
    runtime: `node ${process.versions.node}`,
    mode: 'offline-bootstrap',
  };
}

export function formatVersion(): string {
  return `${APP_NAME} ${APP_VERSION}`;
}

export function formatStatus(): string {
  return JSON.stringify(getAppStatus());
}
