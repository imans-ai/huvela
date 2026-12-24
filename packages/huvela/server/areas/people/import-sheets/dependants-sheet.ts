/**
 * The Dependants sheet (`people.dependants`; ADR 0018): one row per Dependant of a Person, matched
 * by the Person's primary Identifier, the Dependant's name and birth date, and saved through the
 * `identity/dependants` group's own write path. The relation is a code of the serving pack's
 * relations; a Dependant whose Identifier a Person of the Organization holds is linked to that
 * Person.
 *
 * Only the Dependant is imported: never a Designation or its evidence, a Statutory Declaration,
 * Quota Eligibility or a Voluntary Self-identification (protected records are recorded in Huvela,
 * never loaded from a spreadsheet).
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type CellValue, type RecordRef, type RowPlan, type SheetColumn, type SheetContext, type SheetDefinition, commandStep, planRows } from '../../../kernel/import';
import type { LocalDate } from '../../../kernel/time';
import { insertActiveDependant } from '../identity/dependants/dependants';
import { dependantKind } from '../identity/dependants/kinds';
import { dependantRules, findDependant } from '../identity/dependants/rows';
import { peopleDependant, peopleDependantDesignation } from '../identity/dependants/schema';
import { checkValue } from '../identity/persons/identifiers';
import { KEY, type PersonKey, SHEETS, column, dateOf, issueOf, refusal, refused, required, subjectOf, text } from './cells';
import { holdersOf, personByIdentifier } from './persons-sheet';

const SHEET = 'dependants';
const PI = { dataClass: 'personal_identity' as const };

const DEPENDANT_COLUMNS: readonly SheetColumn[] = [
  column(SHEET, 'person_identifier_scheme', 'text', { required: true, maxLength: 40 }),
  column(SHEET, 'person_identifier_value', 'text', { required: true, maxLength: 64, ...PI }),
  column(SHEET, 'person_identifier_country', 'text', { maxLength: 2, ...PI }),
  column(SHEET, 'name', 'text', { required: true, maxLength: 200, ...PI }),
  column(SHEET, 'birth_date', 'date', { required: true, ...PI }),
  column(SHEET, 'relation', 'text', { required: true, maxLength: 40, ...PI }),
  column(SHEET, 'identifier_scheme', 'text', { maxLength: 40 }),
  column(SHEET, 'identifier_value', 'text', { maxLength: 64, ...PI }),
  column(SHEET, 'identifier_country', 'text', { maxLength: 2, ...PI }),
];

const fold = (name: string): string => name.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase();

interface DependantRowInput {
  readonly person: PersonKey;
  readonly name: string;
  readonly birthDate: LocalDate;
  readonly relation: string;
  readonly identifier: { readonly scheme: string; readonly issuingCountry: string | null; readonly value: string } | null;
}

function rowInput(values: Readonly<Record<string, CellValue>>): DependantRowInput {
  const scheme = text(values.identifier_scheme);
  const value = text(values.identifier_value);
  return {
    person: { scheme: required(values.person_identifier_scheme), issuingCountry: text(values.person_identifier_country)?.toUpperCase() ?? null, value: required(values.person_identifier_value) },
    name: required(values.name).replace(/\s+/g, ' '),
    birthDate: dateOf(values.birth_date)!,
    relation: required(values.relation),
    identifier: scheme !== null && value !== null ? { scheme, issuingCountry: text(values.identifier_country)?.toUpperCase() ?? null, value } : null,
  };
}

/** The Dependant's Identifier as checked by its pack, and the Person of the Organization who holds it, if any. */
async function identifierOf(ctx: OperationContext, identifier: DependantRowInput['identifier']) {
  if (identifier === null) return { checked: null, linkedPersonId: null };
  const checked = await checkValue(ctx, identifier);
  const [holder] = await holdersOf(ctx, checked);
  return { checked, linkedPersonId: holder ?? null };
}

/** A Person's Dependants as the sheet compares them. */
async function dependantsOf(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({ id: peopleDependant.id, name: peopleDependant.name, birthDate: peopleDependant.birthDate, relation: peopleDependant.relation, version: peopleDependant.version })
    .from(peopleDependant)
    .where(and(eq(peopleDependant.organizationId, ctx.organization.id), eq(peopleDependant.personId, personId)));
}

/** Records one Dependant: the Person by primary Identifier and any linked Person, found at commit, then the owner's write. */
export const importDependant = defineCommand('people.importDependant', async (ctx, input: DependantRowInput) => {
  const { personId } = await personByIdentifier(ctx, input.person);
  if (personId === null) throw refusal(issueOf('person_identifier_value', 'person_unknown'));
  const { checked, linkedPersonId } = await identifierOf(ctx, input.identifier);
  const id = await insertActiveDependant(ctx, {
    personId,
    name: input.name,
    birthDate: input.birthDate,
    relation: input.relation,
    identifier: checked ? { scheme: checked.scheme, issuingCountry: checked.issuingCountry, value: checked.value } : null,
    linkedPersonId: linkedPersonId === personId ? null : linkedPersonId,
  });
  const row = await findDependant(ctx, id);
  return { id, version: row.version };
});

/** Undoes an imported Dependant: removed while nothing was designated for it. Send the version the commit left. */
export const revertImportedDependant = defineCommand('people.revertImportedDependant', async (ctx, input: { id: Id }) => {
  const row = await findDependant(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  const [designated] = await ctx.tx.select({ id: peopleDependantDesignation.id }).from(peopleDependantDesignation)
    .where(and(eq(peopleDependantDesignation.organizationId, ctx.organization.id), eq(peopleDependantDesignation.dependantId, row.id)))
    .limit(1);
  if (designated) throw new HuvelaError('version_conflict', { details: { expected: row.version, current: row.version + 1 } });
  await ctx.tx.delete(peopleDependant).where(and(eq(peopleDependant.organizationId, ctx.organization.id), eq(peopleDependant.id, row.id)));
  await recordAuditEvent(ctx, { action: 'people.dependant.import_reverted', subject: { kind: dependantKind, id: row.id, personId: row.personId }, reason: 'import_reverted' });
  return { id: row.id };
});

async function planDependant(ctx: OperationContext, values: Readonly<Record<string, CellValue>>, context: SheetContext): Promise<RowPlan> {
  const input = rowInput(values);
  const created = { created: (made: { id: Id; version: number }) => ({ kind: 'dependant', id: made.id, version: made.version }) };
  const rules = await dependantRules(ctx, context.cutoverDate);
  if (!rules.relations.some(item => item.code === input.relation)) return refused('relation', 'relation_unknown');
  const { linkedPersonId } = await identifierOf(ctx, input.identifier);
  const { personId } = await personByIdentifier(ctx, input.person);
  if (personId === null) {
    if (context.fromRun(SHEETS.persons, { identifier_scheme: input.person.scheme, identifier_value: input.person.value }) === null) {
      return refused('person_identifier_value', 'person_unknown');
    }
    return { action: 'create', subject: {}, step: commandStep(importDependant, input, created) };
  }
  if (linkedPersonId === personId) return refused('identifier_value', 'dependant_is_the_person');
  const existing = (await dependantsOf(ctx, personId)).find(item => fold(item.name) === fold(input.name) && item.birthDate === input.birthDate);
  const subject = subjectOf(personId, null);
  if (existing) {
    const ref: RecordRef = { kind: 'dependant', id: existing.id, version: existing.version };
    if (existing.relation !== input.relation) return refused('relation', 'relation_differs');
    return { action: 'unchanged', ref, subject };
  }
  return { action: 'create', subject, step: commandStep(importDependant, input, created) };
}

export const dependantsSheet: SheetDefinition = {
  code: SHEETS.dependants,
  module: 'people',
  labelKey: `${KEY}.${SHEET}.label`,
  columns: DEPENDANT_COLUMNS,
  matchKeys: ['person_identifier_scheme', 'person_identifier_value', 'name', 'birth_date'],
  dependsOn: [SHEETS.persons],
  async plan(ctx, rows, context) {
    return planRows(rows, row => planDependant(ctx, row.values, context));
  },
  undo(record) {
    return commandStep(revertImportedDependant, { id: record.id });
  },
};
