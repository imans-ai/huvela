/**
 * Consent purposes an area owns (ADR 0072): an area registers each one from its
 * composition file with `registerConsentPurpose({ code, owner, capability })`, and its users may
 * then record and withdraw consents for it under that capability, without any governance
 * Permission. The Organization's own purposes stay items of the `governance.consent_purpose`
 * Catalog, recorded under `huvela.requests.manage`; an area's code always has a dot, a Catalog code
 * never does, so the two never meet.
 */
import type { PermissionCode } from '@imans/app-kit';
import { SHARED_CAPABILITIES } from '../../kernel/access';
import { purposeRegistrationProblem } from './domain/consent';

export interface ConsentPurpose {
  /** `<module folder>.<snake_case>`, under the owner's folder: `recruiting.talent_pool`. */
  readonly code: string;
  /** The module folder that owns the purpose and is told when a consent for it ends. */
  readonly owner: string;
  /** The capability its consents are recorded and withdrawn under: one the owner's module owns. */
  readonly capability: PermissionCode;
  /** The purpose's label; default `huvela.<owner>.consent_purposes.<name>`. */
  readonly labelKey?: string;
}

/** A registered purpose, with its label key filled in. */
export type RegisteredPurpose = Required<ConsentPurpose>;

const purposes = new Map<string, RegisteredPurpose>();

/**
 * Registers a consent purpose an area owns, from its composition file at boot. Returns its
 * unregistration, for tests. A malformed code, a code outside the owner's folder, a shared
 * capability or a second registration under the same code throws.
 */
export function registerConsentPurpose(purpose: ConsentPurpose): () => void {
  const problem = purposeRegistrationProblem(purpose);
  if (problem !== null) throw new TypeError(problem);
  if (Object.hasOwn(SHARED_CAPABILITIES, purpose.capability)) throw new TypeError(`consent purpose "${purpose.code}" must use a capability its module owns, not ${purpose.capability}`);
  const taken = purposes.get(purpose.code);
  if (taken) throw new TypeError(`consent purpose "${purpose.code}" is registered twice`);
  const name = purpose.code.slice(purpose.code.indexOf('.') + 1);
  const frozen: RegisteredPurpose = Object.freeze({ ...purpose, labelKey: purpose.labelKey ?? `huvela.${purpose.owner}.consent_purposes.${name}` });
  purposes.set(purpose.code, frozen);
  return () => {
    if (purposes.get(purpose.code) === frozen) purposes.delete(purpose.code);
  };
}

/** The area purpose of a code, or `null` for a Catalog purpose (or an unknown code). */
export function areaPurpose(code: string): RegisteredPurpose | null {
  return purposes.get(code) ?? null;
}
