/**
 * Ports declared by operation group `identity/dependants` of the `people` area. Re-exported by the
 * area's `ports.ts`.
 *
 * `people.designationPurposes`: the area that owns a purpose of a Dependant Designation (income tax
 * and family allowance, health plan and childcare, death
 * beneficiaries) registers it here from its composition file, with the fields it
 * requires, the evidence, how often the evidence is renewed, how long the Designation is kept and
 * its own validation. The people area stores every Designation in one shape and asks the registered
 * purpose; area-specific data stays in the owning area.
 *
 * Which purposes are exclusive (one Person per Dependant) is the Country Pack's call, through
 * `exclusivePurposes` of the `people.identity` port; a purpose may also say so itself, and may make
 * a second claim a refusal instead of a warning.
 */
import type { OperationContext } from '../../../../kernel/http';
import type { LocalDate } from '../../../../kernel/time';
import type { Exclusivity } from './domain/dependants';

/** One field a purpose requires on its Designations, stored in the Designation's `data`. */
export interface PurposeField {
  readonly code: string;
  readonly labelKey: string;
  readonly type: 'text' | 'date' | 'code';
  readonly required: boolean;
  /** For `code`: the values allowed. */
  readonly codes?: readonly { readonly code: string; readonly labelKey: string }[];
}

/** What the purpose asks as evidence. */
export interface PurposeEvidence {
  readonly required: boolean;
  /** Days after the Designation's start by which the first evidence is due. */
  readonly dueDays: number;
  /** Months after which the evidence is renewed (a school-attendance statement every six months); `null`: once. */
  readonly periodicityMonths: number | null;
  /** Document types that count as evidence; empty: any. */
  readonly documentTypes: readonly string[];
}

/** What the purpose's own validation is told. */
export interface PurposeCheckInput {
  readonly data: Readonly<Record<string, string>>;
  readonly relation: string;
  readonly birthDate: LocalDate | null;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
}

export interface DesignationPurpose {
  /** `<module>.<name>`, stored on every Designation of the purpose. */
  readonly key: string;
  readonly labelKey: string;
  /** The module that owns it, for the trail and the processing record. */
  readonly owner: string;
  readonly fields: readonly PurposeField[];
  readonly evidence: PurposeEvidence;
  /** Months a Designation is kept after it ends; `null`: retained without end. */
  readonly retentionMonths: number | null;
  /** The relations a Dependant may have for this purpose; empty: any. */
  readonly relations: readonly string[];
  /** Exclusive on its own, whatever the pack says. */
  readonly exclusivity?: Exclusivity | null;
  /** Only a demo Organization may designate for it (the demonstration purpose). */
  readonly demoOnly?: boolean;
  /** The purpose's own checks, each naming a field and a rule (`huvela.people.identity_dependants.errors.<rule>`). */
  check?(ctx: OperationContext, input: PurposeCheckInput): readonly { readonly field: string; readonly rule: string }[] | Promise<readonly { readonly field: string; readonly rule: string }[]>;
}

const KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;

/** Declares a purpose; refuses a malformed key. */
export function defineDesignationPurpose(purpose: DesignationPurpose): DesignationPurpose {
  if (!KEY.test(purpose.key)) throw new TypeError(`A Designation purpose is named <module>.<name>, not "${purpose.key}"`);
  if (new Set(purpose.fields.map(field => field.code)).size !== purpose.fields.length) throw new TypeError(`Designation purpose ${purpose.key} declares a field twice`);
  return Object.freeze({ ...purpose });
}

const purposes = new Map<string, DesignationPurpose>();

/**
 * Registers a purpose from the owning area's composition file. Registering the same purpose again
 * is harmless; another purpose under a taken key is refused. Returns the unregistration, for tests.
 */
export function registerDesignationPurpose(purpose: DesignationPurpose): () => void {
  const taken = purposes.get(purpose.key);
  if (taken && taken !== purpose) throw new TypeError(`Designation purpose ${purpose.key} is registered twice`);
  purposes.set(purpose.key, purpose);
  return () => {
    if (purposes.get(purpose.key) === purpose) purposes.delete(purpose.key);
  };
}

/** The registered purpose of a key, if any. */
export const designationPurpose = (key: string): DesignationPurpose | undefined => purposes.get(key);

/** Every registered purpose, by key. */
export const designationPurposes = (): readonly DesignationPurpose[] => [...purposes.values()].sort((a, b) => a.key.localeCompare(b.key));
