import { monotonicFactory } from 'ulid';

/**
 * Opaque, monotonic application-generated identifiers (ULIDs). Natural values
 * are attributes, never primary keys. A single factory guarantees uniqueness
 * and ordering within one application process (the single writer).
 */
export const newId = monotonicFactory();
