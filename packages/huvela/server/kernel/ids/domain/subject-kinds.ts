/**
 * Subject kinds (ADR 0013): a reference to "a subject of any area" (audit, documents, approvals,
 * notifications) is a `(kind, id)` pair whose kind is a closed code registered by the module
 * that owns the records. The owning module declares its kinds with `defineSubjectKind` and
 * registers them from its composition file; a kernel module that stores a reference asks the
 * registry whether the kind exists, so a typo or an unregistered kind never reaches a table.
 */
import { HuvelaError } from '../../errors';

declare const subjectKindBrand: unique symbol;
/** A registered code for one kind of record others may refer to, such as `legal_entity`. */
export type SubjectKind = string & { readonly [subjectKindBrand]: true };

const CODE = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/;
const MAX_LENGTH = 63;

/** Declare a subject kind's code (`snake_case`, optionally dotted). Registration is separate. */
export function defineSubjectKind(code: string): SubjectKind {
  if (typeof code !== 'string' || !CODE.test(code) || code.length > MAX_LENGTH) {
    throw new TypeError(`A subject kind is a snake_case code of at most ${MAX_LENGTH} characters, not "${String(code)}"`);
  }
  return code as SubjectKind;
}

export interface SubjectKindRegistration {
  readonly kind: SubjectKind;
  /** The module that owns the records, such as `structure`. */
  readonly owner: string;
}

export interface SubjectKindRegistry {
  /** Register a kind for its owning module. Repeating a registration is harmless; a second owner is refused. */
  register(kind: SubjectKind, owner: string): SubjectKind;
  /** Whether a code is a registered kind. */
  has(code: string): code is SubjectKind;
  /** The registered kind with this code, or `invalid_input`. */
  parse(code: string): SubjectKind;
  /** The module that owns a registered kind. */
  ownerOf(kind: SubjectKind): string;
  /** Every registration, in registration order. */
  list(): readonly SubjectKindRegistration[];
}

export function createSubjectKindRegistry(): SubjectKindRegistry {
  const owners = new Map<string, string>();
  return {
    register(kind, owner) {
      const code = defineSubjectKind(kind);
      if (typeof owner !== 'string' || owner.length === 0) throw new TypeError('A subject kind needs the module that owns it');
      const existing = owners.get(code);
      if (existing !== undefined && existing !== owner) {
        throw new TypeError(`Subject kind "${code}" is already registered by ${existing}; ${owner} cannot register it`);
      }
      owners.set(code, owner);
      return code;
    },
    has(code): code is SubjectKind {
      return owners.has(code);
    },
    parse(code) {
      if (typeof code !== 'string' || !owners.has(code)) {
        throw new HuvelaError('invalid_input', { message: `Unregistered subject kind: ${String(code)}`, details: { expected: 'subject_kind' } });
      }
      return code as SubjectKind;
    },
    ownerOf(kind) {
      const owner = owners.get(kind);
      if (owner === undefined) throw new RangeError(`Unregistered subject kind: ${kind}`);
      return owner;
    },
    list() {
      return [...owners].map(([kind, owner]) => ({ kind: kind as SubjectKind, owner }));
    },
  };
}
