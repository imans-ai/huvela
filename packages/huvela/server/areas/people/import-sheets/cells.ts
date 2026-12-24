/**
 * What the group's sheets share: reading typed cells, column declarations, issues with the group's
 * copy keys, and finding the Legal Entity a row names by country and tax identifier. Internal to
 * the group.
 */
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { CellValue, RowIssue, RowPlan, SheetColumn, SheetContext } from '../../../kernel/import';
import { type LegalEntityView, listLegalEntities } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';

export const KEY = 'huvela.people.import_sheets';

/** The sheets of the group and of the modules they refer to, by code. */
export const SHEETS = {
  legalEntities: 'structure.legal_entities',
  establishments: 'structure.establishments',
  costCentres: 'org.cost_centres',
  units: 'org.units',
  jobs: 'org.jobs',
  externalParties: 'people.external_parties',
  persons: 'people.persons',
  relationships: 'people.relationships',
  managers: 'people.managers',
  unitHeads: 'people.unit_heads',
  dependants: 'people.dependants',
} as const;

export const column = (sheet: string, code: string, type: SheetColumn['type'], extra: Partial<SheetColumn> = {}): SheetColumn => ({
  code,
  type,
  dataClass: null,
  headerKey: `${KEY}.${sheet}.columns.${code}`,
  ...extra,
});

export const text = (value: CellValue | undefined): string | null => (value === null || value === undefined || value === '' ? null : String(value).trim());
export const required = (value: CellValue | undefined): string => text(value) ?? '';
export const dateOf = (value: CellValue | undefined): LocalDate | null => {
  const raw = text(value);
  return raw !== null && LocalDate.is(raw) ? raw : null;
};
export const flag = (value: CellValue | undefined): boolean | null => (typeof value === 'boolean' ? value : null);
/** An identifier or number as compared: letters and digits, upper case. */
export const compact = (value: string | null | undefined): string => (value ?? '').replace(/[^0-9a-z]/gi, '').toUpperCase();
/** A list cell (`PT; BR`): its items, trimmed. */
export const listOf = (value: CellValue | undefined): string[] => (text(value) ?? '').split(/[;|,]/).map(item => item.trim()).filter(item => item.length > 0);

export function issueOf(columnCode: string | null, code: string, params?: Readonly<Record<string, string | number>>, severity: RowIssue['severity'] = 'error'): RowIssue {
  return { column: columnCode, code: `${KEY}.issues.${code}`, severity, ...(params ? { params } : {}) };
}

export const refused = (columnCode: string | null, code: string, params?: Readonly<Record<string, string | number>>): RowPlan => ({ issues: [issueOf(columnCode, code, params)] });

/** An issue as a command's typed refusal at commit: the run records the row, its sheet and the copy key. */
export function refusal(issue: RowIssue): HuvelaError {
  return new HuvelaError('domain_rule_violated', { i18nKey: issue.code, params: { ...issue.params }, message: `people import: ${issue.code}` });
}

export const isIssue = (value: unknown): value is RowIssue => typeof value === 'object' && value !== null && 'code' in value && 'severity' in value;

/** A Legal Entity as a row names it. */
export interface EntityKey {
  readonly country: string;
  readonly taxId: string;
}

/** The Legal Entity a row names in `<prefix>_country` and `<prefix>_tax_id`: both, neither, or incomplete. */
export function entityKeyOf(values: Readonly<Record<string, CellValue>>, prefix = 'legal_entity'): EntityKey | null | 'incomplete' {
  const country = text(values[`${prefix}_country`]);
  const taxId = text(values[`${prefix}_tax_id`]);
  if (country === null && taxId === null) return null;
  if (country === null || taxId === null) return 'incomplete';
  return { country: country.toUpperCase(), taxId };
}

export const entityOf = (entities: readonly LegalEntityView[], key: EntityKey): LegalEntityView | undefined =>
  entities.find(item => item.country === key.country && compact(item.taxId) === compact(key.taxId));

/** The Legal Entity a key names among those stored, or `null`. */
export async function legalEntityByKey(ctx: OperationContext, key: EntityKey): Promise<LegalEntityView | null> {
  return entityOf(await listLegalEntities(ctx, { includeInactive: true }), key) ?? null;
}

/**
 * The Legal Entity a row names: the stored record, `pending` while the run's Legal Entities sheet
 * will create it, or the issue that refuses the row.
 */
export function entityReference(
  entities: readonly LegalEntityView[],
  values: Readonly<Record<string, CellValue>>,
  context: SheetContext,
  prefix = 'legal_entity',
): LegalEntityView | 'pending' | RowIssue {
  const key = entityKeyOf(values, prefix);
  if (key === null || key === 'incomplete') return issueOf(`${prefix}_tax_id`, 'legal_entity_required');
  const found = entityOf(entities, key);
  if (found) return found;
  return context.fromRun(SHEETS.legalEntities, { country: key.country, tax_id: key.taxId }) === null
    ? issueOf(`${prefix}_tax_id`, 'legal_entity_unknown')
    : 'pending';
}

/** A Person as a row names them: their primary Identifier. */
export interface PersonKey {
  readonly scheme: string;
  readonly issuingCountry: string | null;
  readonly value: string;
}

/** The subject of a row the preview filters by population, when it is known. */
export const subjectOf = (personId: Id | null, legalEntityId: Id | null) => ({
  ...(personId ? { personId } : {}),
  ...(legalEntityId ? { legalEntityId } : {}),
});
