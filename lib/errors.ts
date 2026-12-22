export class DomainError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}
export function requireVersion(actual: number, input: unknown) {
  if (typeof input !== "number")
    throw new DomainError(428, "The current record version is required.");
  if (actual !== input)
    throw new DomainError(
      409,
      "This record changed. Reload it and deliberately reapply your edit.",
      { currentVersion: actual },
    );
}
