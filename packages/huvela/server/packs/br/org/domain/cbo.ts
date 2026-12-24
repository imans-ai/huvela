/**
 * The Brazilian attributes of a Job (ADR 0017): its CBO occupation, whether it demands professional
 * training (the base of the apprentice quota, CLT art. 429) and whether its holders form a
 * differentiated category (CLT art. 511 §3, a union of their own). Pure: the CBO table arrives as
 * an argument, the dataset `org.cbo` read on the fact date.
 */

/** The dataset `org.cbo`: six-digit codes and titles as the Ministry of Labour publishes them. */
export type CboContent = {
  readonly rows: readonly { readonly code: string; readonly title: string }[];
};

/** The version of the attribute schema, stored beside each validated part. */
export const JOB_ATTRIBUTE_SCHEMA_VERSION = '1';

export interface BrJobAttributes {
  readonly cbo?: string;
  readonly demandsProfessionalTraining?: boolean;
  readonly differentiatedCategory?: boolean;
}

export type JobAttributeIssue = { readonly path: readonly string[]; readonly reason: 'unknown' | 'invalid' | 'cbo_unknown' | 'cbo_stale' | 'cbo_not_in_force' };

/** A CBO code as stored: the six digits, whatever separators were typed (`2524-05`). */
export const normaliseCbo = (raw: string) => raw.replace(/[\s.-]/g, '');

/** `2524-05`, as the CBO writes its codes. */
export const formatCbo = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/**
 * The CBO family (família ocupacional) of a stored code: its first four digits, the level of the
 * CBO 2002 structure that groups occupations of like work (grande grupo, subgrupo principal,
 * subgrupo, família, ocupação). It is Brazil's occupation group. `null` for
 * anything that is not a six-digit code.
 */
export function cboFamily(raw: unknown): string | null {
  const code = typeof raw === 'string' ? normaliseCbo(raw) : '';
  return /^\d{6}$/.test(code) ? code.slice(0, 4) : null;
}

/** The table as the fact date sees it. */
export type CboOnDate
  = | { readonly status: 'found'; readonly content: CboContent }
    | { readonly status: 'stale' }
    | { readonly status: 'not_in_force' };

/**
 * Checks and normalises a Job's Brazilian part on a date. An empty value is left out; a CBO code
 * must be in the table in force on the date, and is refused past the table's coverage rather than
 * accepted unchecked.
 */
export function checkJobAttributes(part: Readonly<Record<string, unknown>>, table: CboOnDate): { value: BrJobAttributes; issues: JobAttributeIssue[] } {
  const issues: JobAttributeIssue[] = [];
  const value: { cbo?: string; demandsProfessionalTraining?: boolean; differentiatedCategory?: boolean } = {};
  for (const [key, raw] of Object.entries(part)) {
    if (raw === null || raw === undefined || raw === '') continue;
    if (key === 'demandsProfessionalTraining' || key === 'differentiatedCategory') {
      if (typeof raw === 'boolean') value[key] = raw;
      else issues.push({ path: [key], reason: 'invalid' });
      continue;
    }
    if (key !== 'cbo') {
      issues.push({ path: [key], reason: 'unknown' });
      continue;
    }
    const code = typeof raw === 'string' ? normaliseCbo(raw) : '';
    if (!/^\d{6}$/.test(code)) issues.push({ path: ['cbo'], reason: 'invalid' });
    else if (table.status === 'stale') issues.push({ path: ['cbo'], reason: 'cbo_stale' });
    else if (table.status === 'not_in_force') issues.push({ path: ['cbo'], reason: 'cbo_not_in_force' });
    else if (!table.content.rows.some(row => row.code === code)) issues.push({ path: ['cbo'], reason: 'cbo_unknown' });
    else value.cbo = code;
  }
  return { value, issues };
}
