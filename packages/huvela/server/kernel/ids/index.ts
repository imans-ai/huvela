/**
 * Server entry point of the `ids` kernel module: row identifiers and subject references
 * (ADR 0013).
 *
 * The module's only public surface (ADR 0010). It is a pure kernel module: domain code anywhere
 * may use it. What it hides: the UUID layouts and where time and randomness come from.
 *
 * - `newId()`: a time-ordered id (UUID v7) for every ordinary row; strictly increasing within
 *   this process. Tenant tables fill it by default.
 * - `randomId()`: an id that carries no time (UUID v4), for anonymous responses and Guest tokens.
 * - `deterministicId(namespace, key)`: the same id for the same pair (UUID v5), for demo data.
 * - `Id.parse` / `Id.schema` for ids on the wire.
 * - Subject references: `defineSubjectKind(code)` in the owning module, `subjectKinds.register`
 *   from its composition file, `subjectKinds.parse` wherever a reference is stored.
 */
import { uuidV4, uuidV7Generator } from './domain/uuid';
import type { Id } from './domain/id';
import { type SubjectKind, createSubjectKindRegistry } from './domain/subject-kinds';

export { Id, deterministicId } from './domain/id';
export { createSubjectKindRegistry, defineSubjectKind } from './domain/subject-kinds';
export type { SubjectKind, SubjectKindRegistration, SubjectKindRegistry } from './domain/subject-kinds';

const randomBytes = (count: number) => globalThis.crypto.getRandomValues(new Uint8Array(count));
const nextV7 = uuidV7Generator(randomBytes);

/** A new time-ordered row id (UUID v7). */
export function newId(): Id {
  return nextV7(Date.now()) as Id;
}

/** A new id that reveals nothing about when it was made (UUID v4). */
export function randomId(): Id {
  return uuidV4(randomBytes) as Id;
}

/** The registry of subject kinds, filled by each owning module's composition file at boot. */
export const subjectKinds = createSubjectKindRegistry();

/** A reference to a record of any module: its registered kind and its id. */
export interface SubjectRef {
  readonly kind: SubjectKind;
  readonly id: Id;
}
