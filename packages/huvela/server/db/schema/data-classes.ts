/**
 * Data Classes (ADR 0008) and the shape of a Processing Registry declaration.
 *
 * The list is closed: a field holding personal data carries one or more of these, through
 * `classified()` on its column. The access module decides who may read each class; the privacy
 * module turns every module's declaration into the Processing Registry. Types and the list
 * only; the behaviour belongs to those modules.
 */
import type { Id, SubjectRef } from '../../kernel/ids';
import type { AnyTenantTable } from './columns';

export const DATA_CLASSES = [
  'directory',
  'employment',
  'personal_identity',
  'compensation',
  'payroll_financial',
  'time',
  'performance',
  'recruitment',
  'disciplinary',
  'health_occupational',
  'health_clinical',
  'protected',
  'whistleblowing_identity',
  // Classes of the later areas (ADR 0008 as amended).
  'payroll_restricted',
  'compensation_planning',
  'candidate_pay',
  'talent',
  'development',
  'internal_content',
  'intranet_activity',
] as const;

export type DataClass = (typeof DATA_CLASSES)[number];

/** The classes treated as sensitive: their own Permission, and every read is logged. */
export const SENSITIVE_DATA_CLASSES = [
  'compensation',
  'payroll_financial',
  'disciplinary',
  'health_occupational',
  'health_clinical',
  'protected',
  'whistleblowing_identity',
  'payroll_restricted',
  'compensation_planning',
  'candidate_pay',
  'talent',
] as const satisfies readonly DataClass[];

export const isDataClass = (value: unknown): value is DataClass => (DATA_CLASSES as readonly unknown[]).includes(value);

export const isSensitiveDataClass = (value: DataClass): boolean => (SENSITIVE_DATA_CLASSES as readonly DataClass[]).includes(value);

/**
 * One processing activity a module declares in its `privacy.ts` (`export const privacy = [...]`),
 * read by the composition root into the Processing Registry. `Ctx` is the request context the
 * privacy module calls the handlers with.
 */
export interface ProcessingDeclaration<Ctx = never> {
  /** Stable code of the activity, `<module>.<activity>` (`access.grants`). */
  readonly activity: string;
  /** i18n key of the purpose, shown in the processing record. */
  readonly purposeKey: string;
  /** The classes of personal data the activity holds. */
  readonly dataClasses: readonly DataClass[];
  /** The tables whose classified columns this declaration covers. */
  readonly tables: readonly AnyTenantTable[];
  /** Code of the default legal basis (`contract`, `legal_obligation`...), mapped to its article by the Country Pack. */
  readonly legalBasis: string;
  /** Code of the retention rule, resolved by the privacy module with the Country Pack's minima. */
  readonly retention: string;
  /** What Huvela holds about a Person in these tables, for an access request. */
  readonly export?: (ctx: Ctx, personId: Id) => Promise<unknown>;
  /**
   * Erase or anonymise a Person's data in these tables, called only by the disposal path, inside it
   * (immutable rows may be deleted whole). `scope` names the Legal Entity whose record is disposed
   * of, and the instance when the owner keeps one record per instance: the Person's data under
   * another Legal Entity or another instance may still be retained.
   */
  readonly erase?: (ctx: Ctx, personId: Id, scope: ErasureScope) => Promise<void>;
  /**
   * The activity keeps counting its records in open-tier statistics while they are
   * retained-restricted, until disposal (ADR 0162, the workforce-statistics activity of `people`).
   * The `privacy` module then admits an aggregate read of such a record (`admitRead` with
   * `aggregate`, `countedInStatistics`); every other use of a restricted record stays out.
   */
  readonly countsInOpenTierStatistics?: boolean;
  /**
   * Called inside the command that records a data subject's objection to being counted, for an
   * activity that declares `countsInOpenTierStatistics`: the owner removes the Person's rows from
   * what its next computations read. The objection itself is kept by `privacy`, so the Person stays
   * out even for rows the owner writes later.
   */
  readonly onObjection?: (ctx: Ctx, personId: Id) => Promise<void>;
  /**
   * Other modules that read part of these records through a narrow port of the owner, and what the
   * port returns (the intranet's Follow-up List reads one Acceptance state per member of a Policy
   * Document). Shown in the processing record; the owner's port returns nothing more.
   */
  readonly readers?: readonly ProcessingReader[];
}

/** A module reading part of an activity's records through the owner's port, and why. */
export interface ProcessingReader {
  /** The reading module's folder (`intranet`). */
  readonly module: string;
  /** The owner's port it calls (`documents.acceptanceStates`). */
  readonly port: string;
  /** i18n key of what it reads and why. */
  readonly purposeKey: string;
}

/** Which of a Person's records an erase handler is disposing of. */
export interface ErasureScope {
  readonly legalEntityId: Id;
  /** The record instance disposed of (a Candidacy); absent for a record of the Person as a whole. */
  readonly instance?: SubjectRef;
}
