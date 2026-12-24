/**
 * What a Country Pack ships for privacy (ADR 0011): two Statutory Datasets with the same keys in
 * every pack, in the shapes below, and the closed list of legal-basis codes declarations use. Packs
 * import this file and nothing else of the module.
 *
 * - `privacy.retention-minima`: the legal minimum retention of each retention rule a module's
 *   declaration names (`retention`), in months from the day the record's purpose ended, and the
 *   pack's default period where it proposes one. A rule the dataset does not list means "retain":
 *   the record is never proposed for disposal. A pack without the dataset retains everything.
 * - `privacy.legal-bases`: where the country's law states each legal-basis code (the article), so
 *   the processing record cites it. A code the dataset does not list is shown without an article.
 *
 * Every entry carries its source and whether a specialist has validated it yet; an entry awaiting
 * validation still counts, and every disposal proposal that relies on it says so.
 */
export const RETENTION_MINIMA_DATASET = 'privacy.retention-minima';
export const LEGAL_BASES_DATASET = 'privacy.legal-bases';

/**
 * The legal bases a declaration may name (`legalBasis`). The list follows the bases privacy laws
 * share (LGPD arts. 7 and 11, GDPR art. 6); the pack maps each to its article.
 */
export const LEGAL_BASES = [
  'consent',
  'contract',
  'legal_obligation',
  'legitimate_interest',
  'exercise_of_rights',
  'vital_interest',
  'health_protection',
  'credit_protection',
  'fraud_prevention',
  'public_interest',
  'research',
] as const;

export type LegalBasis = (typeof LEGAL_BASES)[number];

export const isLegalBasis = (value: string): value is LegalBasis => (LEGAL_BASES as readonly string[]).includes(value);

/**
 * One retention rule's legal minimum. The dataset shapes are type aliases, not interfaces, so that
 * they are JSON values a dataset file can hold.
 */
export type RetentionMinimumEntry = {
  /** Months from the anchor; 0 when the law sets no period but the rule may be disposed of at once. */
  readonly months: number;
  /**
   * The period the pack proposes when the Organization has chosen none, in months from the anchor
   * (ADR 0072): a policy, not law, so the Organization may lower it to `months` or raise it, and
   * confirms the periods per Legal Entity before relying on them. Absent: the minimum alone.
   */
  readonly defaultMonths?: number;
  /** What the anchor is for this rule (the end of the relationship, the event's date), in words. */
  readonly countedFrom: string;
  /** The law, article or rule the minimum comes from. */
  readonly source: string;
  /** Not yet validated by a specialist. */
  readonly awaitingValidation: boolean;
  /** What could not be confirmed, or why the value was chosen; `null` when nothing. */
  readonly note: string | null;
};

/** The content of `privacy.retention-minima`: one entry per retention rule code. */
export type RetentionMinimaContent = {
  readonly [retention: string]: RetentionMinimumEntry;
};

/** Where the law states one legal basis. */
export type LegalBasisEntry = {
  /** The article (`art. 7º, II`), and for sensitive data the article that allows it, if any. */
  readonly article: string;
  readonly sensitiveArticle: string | null;
  readonly awaitingValidation: boolean;
};

/** The content of `privacy.legal-bases`: one entry per legal-basis code. */
export type LegalBasesContent = {
  readonly [basis: string]: LegalBasisEntry;
};
