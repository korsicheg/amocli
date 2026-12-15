export class RegistryError extends Error {
  readonly code: string;
  readonly path: readonly (string | number)[];

  constructor(code: string, message: string, path: readonly (string | number)[] = []) {
    super(message);
    this.name = 'RegistryError';
    this.code = code;
    this.path = path;
  }
}

export class RegistryValidationError extends RegistryError {
  constructor(message: string, path: readonly (string | number)[] = []) {
    super('REGISTRY_VALIDATION_ERROR', message, path);
    this.name = 'RegistryValidationError';
  }
}

export function fail(message: string, path: readonly (string | number)[] = []): never {
  throw new RegistryValidationError(message, path);
}

export function pathText(path: readonly (string | number)[]): string {
  return path.length === 0 ? '$' : `$${path.map((part) => `[${JSON.stringify(part)}]`).join('')}`;
}
