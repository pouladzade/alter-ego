import { HttpException } from '@nestjs/common';

export type ErrorCode =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'PERMISSION_DENIED'
  | 'STALE_GRANT'
  | 'APPROVAL_MISMATCH'
  | 'AUTH_FAILURE'
  | 'LEASE_CONFLICT'
  | 'UNSUPPORTED_CAPABILITY'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'TRANSCRIPTION_FAILED'
  | 'PAYLOAD_TOO_LARGE'
  | 'LOCKED'
  | 'RATE_LIMITED';

/** A typed, machine-readable application error mapped to an HTTP response. */
export class AppException extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    status: number,
  ) {
    super({ code, message }, status);
  }
}

export function notFound(resource: string, id: string): AppException {
  return new AppException('NOT_FOUND', `${resource} not found: ${id}`, 404);
}

export function conflict(message: string): AppException {
  return new AppException('CONFLICT', message, 409);
}

export function validation(message: string): AppException {
  return new AppException('VALIDATION', message, 400);
}

export function permissionDenied(message: string): AppException {
  return new AppException('PERMISSION_DENIED', message, 403);
}

export function staleGrant(message: string): AppException {
  return new AppException('STALE_GRANT', message, 403);
}

export function approvalMismatch(message: string): AppException {
  return new AppException('APPROVAL_MISMATCH', message, 409);
}

export function leaseConflict(message: string): AppException {
  return new AppException('LEASE_CONFLICT', message, 409);
}

export function authFailure(message: string): AppException {
  return new AppException('AUTH_FAILURE', message, 401);
}

export function unsupported(message: string): AppException {
  return new AppException('UNSUPPORTED_CAPABILITY', message, 422);
}

export function unsupportedMediaType(message: string): AppException {
  return new AppException('UNSUPPORTED_MEDIA_TYPE', message, 415);
}

export function transcriptionFailed(message: string): AppException {
  return new AppException('TRANSCRIPTION_FAILED', message, 500);
}

export function locked(): AppException {
  return new AppException('LOCKED', 'Open the vault first.', 409);
}

export function rateLimited(message: string): AppException {
  return new AppException('RATE_LIMITED', message, 429);
}
