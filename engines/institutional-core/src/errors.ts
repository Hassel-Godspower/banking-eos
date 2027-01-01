export class DomainError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = new.target.name;
  }
}
export class ValidationError extends DomainError { constructor(message: string) { super(message, "VALIDATION_ERROR"); } }
export class NotFoundError extends DomainError { constructor(message: string) { super(message, "NOT_FOUND"); } }
export class ConflictError extends DomainError { constructor(message: string) { super(message, "CONFLICT"); } }
export class ForbiddenError extends DomainError { constructor(message: string) { super(message, "FORBIDDEN"); } }
export class InvalidStateTransitionError extends DomainError { constructor(message: string) { super(message, "INVALID_STATE_TRANSITION"); } }
