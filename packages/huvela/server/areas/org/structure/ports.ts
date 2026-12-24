/**
 * Ports declared by operation group `structure` of the `org` area. Re-exported by the area's
 * `ports.ts`, the file Country Packs import; packs may import only that file, so nothing here
 * imports a store.
 *
 * - `orgAttributesPort` (`org.attributes`): the attributes a Country Pack keeps on Jobs and
 *   Positions (in Brazil: CBO, "demands professional training", differentiated category), as a
 *   versioned schema the Job form renders and a validation of a Job's part on a date. A pack that
 *   implements nothing behaves as `generic`: no attributes, so only an empty part is accepted. It
 *   also names the occupation group a Job's part puts it in (in Brazil, the CBO family).
 * - `org.usage` (ADR 0016 item 1): whether anything points at a unit, Job, Position or Cost Centre
 *   on or after a date. `org` never imports `people`; `people` registers its answer from its
 *   composition file with `registerOrgUsage`. With nothing registered the answer is "nothing".
 */
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

// ---------------------------------------------------------------------------------------------
// org.attributes

/** One attribute a pack keeps on a Job or a Position. */
export interface AttributeField {
  /** The key inside the pack's part (`cbo`). */
  readonly key: string;
  /** Copy key of its label, in the pack's locale file. */
  readonly labelKey: string;
  /** `code`: a code of the Statutory Dataset `dataset` (the CBO table). */
  readonly type: 'text' | 'boolean' | 'code';
  readonly dataset?: string;
  readonly required?: boolean;
}

/** The attributes a pack keeps, in one version of its schema. */
export interface AttributeSchema {
  /** Changes whenever the fields change; stored beside each validated part. */
  readonly version: string;
  readonly fields: readonly AttributeField[];
}

/** One pack's attributes of one Job: an object only that pack reads. */
export type JobAttributes = Readonly<Record<string, unknown>>;

export interface AttributeIssue {
  /** Path inside the pack's part (`['cbo']`). */
  readonly path: readonly string[];
  /** Copy key of what is wrong. */
  readonly i18nKey: string;
}

export interface AttributesAccepted {
  readonly valid: true;
  readonly value: JobAttributes;
  readonly schemaVersion: string;
}

export interface AttributesRefused {
  readonly valid: false;
  readonly issues: readonly AttributeIssue[];
}

export type AttributeCheck = AttributesAccepted | AttributesRefused;

/** What a pack is told about the Job it validates. */
export interface JobFacts {
  readonly code: string;
  readonly title: string;
  readonly usableAsFunction: boolean;
  readonly attributes: JobAttributes;
  /** The schema version `attributes` was last validated against, or `null` for a new part. */
  readonly schemaVersion: string | null;
}

export interface OrgAttributesPort {
  /** The Job attributes on a date. */
  jobSchema(on: LocalDate): AttributeSchema;
  /** The Position attributes on a date. */
  positionSchema(on: LocalDate): AttributeSchema;
  /**
   * Validates and normalises a Job's part on a date, upgrading a part written against an older
   * schema version.
   */
  validateJob(job: JobFacts, on: LocalDate): AttributeCheck;
  /**
   * The occupation group a Job's part puts it in on a date, compared within by equity analysis and
   * statutory reports: in Brazil the CBO family (the first four digits of the occupation). `null`
   * where the pack keeps no group or the part lacks what it needs; the Job is then its own group.
   */
  occupationGroup(job: { readonly attributes: JobAttributes }, on: LocalDate): string | null;
}

export const orgAttributesPort = definePort<OrgAttributesPort>({
  name: 'org.attributes',
  statutory: false,
  labelKey: 'huvela.org.structure.ports.attributes',
});

/** The schema of a pack that keeps no attributes: what `generic` implements and what an unimplemented pack behaves as. */
export const NO_ATTRIBUTES: AttributeSchema = Object.freeze({ version: 'none', fields: Object.freeze([]) });

// ---------------------------------------------------------------------------------------------
// org.usage

/** The records `org` asks about before closing or deactivating them. */
export type UsageSubject = 'unit' | 'job' | 'position' | 'cost_centre';

/** One thing that points at a record: what it is, as copy, and how many. */
export interface UsageFinding {
  readonly id: Id;
  /** Copy key of what points at it (`huvela.people.usage.assignments`). */
  readonly labelKey: string;
  readonly count: number;
}

/**
 * An answer to "does anything point at these records on or after `after`". It is called inside the
 * command's transaction and returns one finding per record still in use; nothing for a record that
 * is free.
 */
export type UsageAnswer = (
  ctx: OperationContext,
  question: { readonly subject: UsageSubject; readonly ids: readonly Id[]; readonly after: LocalDate },
) => Promise<readonly UsageFinding[]>;

const answers = new Map<string, UsageAnswer>();

/**
 * Registers a module's answer (`people` for assignments, allocations and appointments), from its
 * composition file. Registering the same module again replaces its answer. Returns the
 * unregistration, for tests.
 */
export function registerOrgUsage(module: string, answer: UsageAnswer): () => void {
  answers.set(module, answer);
  return () => {
    if (answers.get(module) === answer) answers.delete(module);
  };
}

/** The registered answers, in registration order. Read by the `structure` group only. */
export function orgUsageAnswers(): readonly UsageAnswer[] {
  return [...answers.values()];
}
