/**
 * The employer structure's import sheets (ADR 0018): Legal Entities and Establishments, planned
 * only from the `structure` kernel module's own natural-key commands (`planLegalEntity` /
 * `saveLegalEntity`, `planEstablishment` / `saveEstablishment`). They live in this group rather
 * than in the kernel module because the module stack puts `structure` below `import`:
 * the kernel module cannot import the sheet registry.
 *
 * - A Legal Entity is matched by country and tax identifier. A new one is created; a known one whose
 *   values differ is updated (before go-live only: both sheets accept `initial_load` runs alone).
 * - An Establishment is matched by its Legal Entity (country and tax identifier, from the database
 *   or from the Legal Entities sheet of the same run) and its registration number. A new one opens
 *   on the file's `opened_on`, or on the run's cutover date; changed attributes of a known one take
 *   effect on the cutover date.
 * - The pack of the country validates identifiers and registration numbers: a refusal becomes the
 *   row's issue with the pack's copy key.
 * - Undo deactivates what the run created, with the version the commit left.
 *
 * The legal name, tax identifier, registration number and address are `personal_identity`: the
 * employer may be a natural person (the structure module's Processing Registry declaration).
 */
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import {
  type CellValue, type ExistingRecord, type FieldChange, type RecordRef, type RowPlan, type SheetColumn, type SheetDefinition, type StagedRow, classifyRow,
  commandStep, planRows,
} from '../../../kernel/import';
import {
  type Address, type LegalEntityInput, type LegalEntityView, deactivateEstablishment, deactivateLegalEntity, listEstablishments, listLegalEntities,
  planEstablishment, planLegalEntity, saveEstablishment, saveLegalEntity,
} from '../../../kernel/structure';
import { type LocalDate, TimeZone } from '../../../kernel/time';

export const LEGAL_ENTITIES_SHEET = 'structure.legal_entities';
export const ESTABLISHMENTS_SHEET = 'structure.establishments';

const KEY = 'huvela.org.import_sheets';

const column = (sheet: string, code: string, type: SheetColumn['type'], extra: Partial<SheetColumn> = {}): SheetColumn => ({
  code,
  type,
  dataClass: null,
  headerKey: `${KEY}.${sheet}.columns.${code}`,
  ...extra,
});

const LEGAL_ENTITY_COLUMNS: readonly SheetColumn[] = [
  column('legal_entities', 'country', 'text', { required: true, maxLength: 2 }),
  column('legal_entities', 'tax_id', 'text', { required: true, maxLength: 40, dataClass: 'personal_identity' }),
  column('legal_entities', 'tax_id_kind', 'text', { maxLength: 40 }),
  column('legal_entities', 'legal_name', 'text', { required: true, maxLength: 200, dataClass: 'personal_identity' }),
  column('legal_entities', 'trade_name', 'text', { maxLength: 200, dataClass: 'personal_identity' }),
  column('legal_entities', 'currency', 'text', { required: true, maxLength: 3 }),
  column('legal_entities', 'time_zone', 'text', { required: true, maxLength: 64 }),
];

const ESTABLISHMENT_COLUMNS: readonly SheetColumn[] = [
  column('establishments', 'legal_entity_country', 'text', { required: true, maxLength: 2 }),
  column('establishments', 'legal_entity_tax_id', 'text', { required: true, maxLength: 40, dataClass: 'personal_identity' }),
  column('establishments', 'registration_number', 'text', { required: true, maxLength: 40, dataClass: 'personal_identity' }),
  column('establishments', 'registration_kind', 'text', { maxLength: 40 }),
  column('establishments', 'name', 'text', { required: true, maxLength: 200 }),
  column('establishments', 'head_office', 'boolean'),
  column('establishments', 'street', 'text', { maxLength: 200, dataClass: 'personal_identity' }),
  column('establishments', 'street_number', 'text', { maxLength: 20, dataClass: 'personal_identity' }),
  column('establishments', 'complement', 'text', { maxLength: 100, dataClass: 'personal_identity' }),
  column('establishments', 'district', 'text', { maxLength: 100, dataClass: 'personal_identity' }),
  column('establishments', 'city', 'text', { maxLength: 100, dataClass: 'personal_identity' }),
  column('establishments', 'postal_code', 'text', { maxLength: 20, dataClass: 'personal_identity' }),
  column('establishments', 'subdivision', 'text', { maxLength: 10 }),
  column('establishments', 'municipality_code', 'text', { maxLength: 20 }),
  column('establishments', 'time_zone', 'text', { maxLength: 64 }),
  column('establishments', 'opened_on', 'date'),
];

const text = (value: CellValue | undefined): string | null => (value === null || value === undefined || value === '' ? null : String(value).trim());
const required = (value: CellValue | undefined): string => text(value) ?? '';
/** A tax identifier or registration number as compared: letters and digits, upper case. */
const compact = (value: string | null): string => (value ?? '').replace(/[^0-9a-z]/gi, '').toUpperCase();

function issue(columnCode: string, code: string): { issues: readonly { column: string; code: string; severity: 'error' }[] } {
  return { issues: [{ column: columnCode, code: `${KEY}.issues.${code}`, severity: 'error' }] };
}

function timeZoneOf(value: CellValue | undefined): TimeZone | null {
  const raw = text(value);
  if (raw === null) return null;
  return TimeZone.schema.safeParse(raw).success ? TimeZone.parse(raw) : null;
}

// ---------------------------------------------------------------------------------------------
// Legal Entities

function legalEntityInput(values: Readonly<Record<string, CellValue>>): LegalEntityInput {
  return {
    country: required(values.country).toUpperCase(),
    taxIdKind: text(values.tax_id_kind),
    taxId: required(values.tax_id),
    legalName: required(values.legal_name),
    tradeName: text(values.trade_name),
    currency: required(values.currency).toUpperCase(),
    timeZone: TimeZone.parse(required(values.time_zone)),
  };
}

const legalEntityValues = (view: LegalEntityView): Record<string, CellValue> => ({
  country: view.country,
  tax_id: view.taxId,
  tax_id_kind: view.taxIdKind,
  legal_name: view.legalName,
  trade_name: view.tradeName,
  currency: view.currency,
  time_zone: view.timeZone,
});

const legalEntitySheet: SheetDefinition = {
  code: LEGAL_ENTITIES_SHEET,
  module: 'structure',
  labelKey: `${KEY}.legal_entities.label`,
  columns: LEGAL_ENTITY_COLUMNS,
  matchKeys: ['country', 'tax_id'],
  async validate(_ctx, rows) {
    return rows.flatMap((row) => {
      const found: { row: StagedRow; issue: { column: string; code: string; severity: 'error' } }[] = [];
      if (!/^[A-Za-z]{2}$/.test(required(row.values.country))) found.push({ row, issue: { column: 'country', code: `${KEY}.issues.country`, severity: 'error' } });
      if (!/^[A-Za-z]{3}$/.test(required(row.values.currency))) found.push({ row, issue: { column: 'currency', code: `${KEY}.issues.currency`, severity: 'error' } });
      if (timeZoneOf(row.values.time_zone) === null) found.push({ row, issue: { column: 'time_zone', code: `${KEY}.issues.time_zone`, severity: 'error' } });
      return found;
    });
  },
  async plan(ctx, rows) {
    const existing = await listLegalEntities(ctx, { includeInactive: true });
    return planRows(rows, async (row): Promise<RowPlan> => {
      const input = legalEntityInput(row.values);
      const outcome = await planLegalEntity(ctx, input);
      if (outcome.outcome === 'create') {
        return {
          action: 'create',
          subject: {},
          step: commandStep(saveLegalEntity, input, { created: result => ({ kind: 'legal_entity', id: result.record.id, version: result.record.version }) }),
        };
      }
      const ref: RecordRef = { kind: 'legal_entity', id: outcome.id, version: outcome.version };
      if (outcome.outcome === 'unchanged') return { action: 'unchanged', ref, subject: { legalEntityId: outcome.id } };
      const view = existing.find(item => item.id === outcome.id);
      const changes = changesOf(LEGAL_ENTITY_COLUMNS, ['country', 'tax_id'], view ? legalEntityValues(view) : {}, row.values, ref);
      return { action: 'update', ref, changes, subject: { legalEntityId: outcome.id }, step: commandStep(saveLegalEntity, input) };
    });
  },
  undo(record) {
    return commandStep(deactivateLegalEntity, { id: record.id });
  },
};

/** The preview's diff: the columns that differ, from the record's values (or the owner's field list when it is not readable). */
function changesOf(columns: readonly SheetColumn[], matchKeys: readonly string[], current: Readonly<Record<string, CellValue>>, values: Readonly<Record<string, CellValue>>, ref: RecordRef): readonly FieldChange[] {
  const existing: ExistingRecord<RecordRef>[] = [{ ref, values: { ...current, ...Object.fromEntries(matchKeys.map(code => [code, values[code] ?? null])) } }];
  const outcome = classifyRow({ matchKeys, columns: columns.map(item => item.code), values, existing });
  return outcome.action === 'update' ? outcome.changes : [];
}

// ---------------------------------------------------------------------------------------------
// Establishments

interface EstablishmentRowInput {
  readonly legalEntity: { readonly country: string; readonly taxId: string };
  readonly registrationKind: string | null;
  readonly registrationNumber: string;
  readonly name: string;
  readonly headOffice?: boolean;
  readonly address: Address | null;
  readonly subdivision: string | null;
  readonly municipalityCode: string | null;
  readonly timeZone: TimeZone | null;
  readonly openedOn: LocalDate | null;
  /** The day changed attributes of a known Establishment take effect: the run's cutover date. */
  readonly from: LocalDate;
}

function addressOf(values: Readonly<Record<string, CellValue>>): Address | null {
  const street = text(values.street);
  const city = text(values.city);
  if (street === null && city === null) return null;
  return {
    street: street ?? '',
    number: text(values.street_number),
    complement: text(values.complement),
    district: text(values.district),
    city: city ?? '',
    postalCode: text(values.postal_code),
  };
}

function establishmentInput(values: Readonly<Record<string, CellValue>>, cutoverDate: LocalDate): EstablishmentRowInput {
  return {
    legalEntity: { country: required(values.legal_entity_country).toUpperCase(), taxId: required(values.legal_entity_tax_id) },
    registrationKind: text(values.registration_kind),
    registrationNumber: required(values.registration_number),
    name: required(values.name),
    ...(typeof values.head_office === 'boolean' ? { headOffice: values.head_office } : {}),
    address: addressOf(values),
    subdivision: text(values.subdivision),
    municipalityCode: text(values.municipality_code),
    timeZone: timeZoneOf(values.time_zone),
    openedOn: (text(values.opened_on) as LocalDate | null) ?? null,
    from: cutoverDate,
  };
}

/** The Legal Entity a row names, by country and tax identifier, among those stored. */
async function legalEntityByKey(ctx: OperationContext, key: { country: string; taxId: string }): Promise<LegalEntityView | null> {
  const all = await listLegalEntities(ctx, { includeInactive: true });
  return all.find(item => item.country === key.country && compact(item.taxId) === compact(key.taxId)) ?? null;
}

const keyedInput = (legalEntityId: Id, input: EstablishmentRowInput) => ({
  legalEntityId,
  registrationKind: input.registrationKind,
  registrationNumber: input.registrationNumber,
  name: input.name,
  ...(input.headOffice !== undefined ? { headOffice: input.headOffice } : {}),
  address: input.address,
  subdivision: input.subdivision,
  municipalityCode: input.municipalityCode,
  timeZone: input.timeZone,
  openedOn: input.openedOn ?? input.from,
  from: input.from,
});

/**
 * Saves one Establishment row: finds its Legal Entity by natural key (created earlier in the same
 * commit when the run holds both sheets) and saves the Establishment by its own natural key.
 */
export const importEstablishment = defineCommand('org.importEstablishment', async (ctx, input: EstablishmentRowInput) => {
  const entity = await legalEntityByKey(ctx, input.legalEntity);
  if (!entity) throw new HuvelaError('invalid_input', { i18nKey: `${KEY}.issues.legal_entity_unknown`, message: 'structure: the Establishment names an unknown Legal Entity' });
  return saveEstablishment(ctx, keyedInput(entity.id, input));
});

const establishmentSheet: SheetDefinition = {
  code: ESTABLISHMENTS_SHEET,
  module: 'structure',
  labelKey: `${KEY}.establishments.label`,
  columns: ESTABLISHMENT_COLUMNS,
  matchKeys: ['legal_entity_country', 'legal_entity_tax_id', 'registration_number'],
  dependsOn: [LEGAL_ENTITIES_SHEET],
  async validate(_ctx, rows) {
    return rows.flatMap((row) => {
      const found: { row: StagedRow; issue: { column: string; code: string; severity: 'error' } }[] = [];
      if (text(row.values.time_zone) !== null && timeZoneOf(row.values.time_zone) === null) {
        found.push({ row, issue: { column: 'time_zone', code: `${KEY}.issues.time_zone`, severity: 'error' } });
      }
      const address = addressOf(row.values);
      if (address !== null && (address.street === '' || address.city === '')) {
        found.push({ row, issue: { column: address.street === '' ? 'street' : 'city', code: `${KEY}.issues.address_incomplete`, severity: 'error' } });
      }
      return found;
    });
  },
  async plan(ctx, rows, context) {
    return planRows(rows, async (row): Promise<RowPlan> => {
      const input = establishmentInput(row.values, context.cutoverDate);
      const entity = await legalEntityByKey(ctx, input.legalEntity);
      const creating = commandStep(importEstablishment, input, { created: result => ({ kind: 'establishment', id: result.record.id, version: result.record.version }) });
      if (!entity) {
        const inRun = context.fromRun(LEGAL_ENTITIES_SHEET, { country: input.legalEntity.country, tax_id: input.legalEntity.taxId });
        if (inRun === null) return issue('legal_entity_tax_id', 'legal_entity_unknown');
        return { action: 'create', subject: inRun === 'pending' ? {} : { legalEntityId: inRun.id }, step: creating };
      }
      const outcome = await planEstablishment(ctx, keyedInput(entity.id, input));
      if (outcome.outcome === 'create') return { action: 'create', subject: { legalEntityId: entity.id }, step: creating };
      const ref: RecordRef = { kind: 'establishment', id: outcome.id, version: outcome.version };
      if (outcome.outcome === 'unchanged') return { action: 'unchanged', ref, subject: { legalEntityId: entity.id } };
      const [view] = (await listEstablishments(ctx, { legalEntityId: entity.id, on: context.cutoverDate, includeInactive: true })).filter(item => item.id === outcome.id);
      const current: Record<string, CellValue> = view
        ? {
            registration_kind: view.registrationKind,
            name: view.attributes?.name ?? null,
            head_office: view.headOffice,
            street: view.attributes?.address?.street ?? null,
            street_number: view.attributes?.address?.number ?? null,
            complement: view.attributes?.address?.complement ?? null,
            district: view.attributes?.address?.district ?? null,
            city: view.attributes?.address?.city ?? null,
            postal_code: view.attributes?.address?.postalCode ?? null,
            subdivision: view.attributes?.subdivision ?? null,
            municipality_code: view.attributes?.municipalityCode ?? null,
            time_zone: view.attributes?.timeZone ?? null,
          }
        : {};
      const changes = changesOf(ESTABLISHMENT_COLUMNS.filter(item => item.code !== 'opened_on'), establishmentSheet.matchKeys, current, row.values, ref);
      return { action: 'update', ref, changes, subject: { legalEntityId: entity.id }, step: commandStep(importEstablishment, input) };
    });
  },
  undo(record) {
    return commandStep(deactivateEstablishment, { id: record.id });
  },
};

/** The two sheets, in the order a template lists them. */
export const structureSheets: readonly SheetDefinition[] = [legalEntitySheet, establishmentSheet];
