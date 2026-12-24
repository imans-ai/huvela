/**
 * The External Parties sheet (`people.external_parties`; ADR 0018): agencies, providers, contractor
 * companies, schools and training entities, matched by country and tax identifier.
 *
 * - A new party is saved through the `relationships/external` group's own write path, which
 *   validates the identifier with the pack of the party's country: a refusal is the row's issue.
 * - A party already recorded is left as it is: a file that gives other values for it is shown a
 *   warning, and the party is changed on its own page (its role and type rules depend on the
 *   contract terms that name it).
 * - Undo archives a party the run created, with the version the commit left.
 *
 * A natural-person party (an intern's supervisor) is personal data: its name, identifier and
 * contact carry the `employment` class, as the owner declares them.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type CellValue, type RecordRef, type RowIssue, type RowPlan, type SheetColumn, type SheetDefinition, type StagedRow, commandStep, planRows } from '../../../kernel/import';
import { EXTERNAL_PARTY_ROLES, EXTERNAL_PARTY_TYPES, type ExternalPartyType, isExternalPartyRole } from '../relationships/external/domain/parties';
import { externalPartyKind } from '../relationships/external/kinds';
import { type ExternalPartyInput, findParty, insertParty } from '../relationships/external/parties';
import { peopleExternalParty } from '../relationships/external/party-schema';
import { KEY, SHEETS, column, compact, issueOf, listOf, refused, required, text } from './cells';

const SHEET = 'external_parties';
const EMPLOYMENT = { dataClass: 'employment' as const };

const PARTY_COLUMNS: readonly SheetColumn[] = [
  column(SHEET, 'country', 'text', { required: true, maxLength: 2 }),
  column(SHEET, 'tax_id', 'text', { required: true, maxLength: 40, ...EMPLOYMENT }),
  column(SHEET, 'tax_id_kind', 'text', { maxLength: 40 }),
  column(SHEET, 'type', 'option', { required: true, options: EXTERNAL_PARTY_TYPES }),
  column(SHEET, 'name', 'text', { required: true, maxLength: 200, ...EMPLOYMENT }),
  column(SHEET, 'roles', 'text', { required: true, maxLength: 200 }),
  column(SHEET, 'contact_email', 'text', { maxLength: 254, ...EMPLOYMENT }),
  column(SHEET, 'contact_phone', 'text', { maxLength: 40, ...EMPLOYMENT }),
];

type PartyRow = typeof peopleExternalParty.$inferSelect;

/** A party as a row describes it, before the owner's checks. */
interface PartyRowInput {
  readonly type: ExternalPartyType;
  readonly name: string;
  readonly country: string;
  readonly taxIdKind: string | null;
  readonly taxId: string;
  readonly roles: readonly string[];
  readonly contactEmail: string | null;
  readonly contactPhone: string | null;
}

function partyInput(values: Readonly<Record<string, CellValue>>): PartyRowInput {
  return {
    type: required(values.type) as ExternalPartyType,
    name: required(values.name).replace(/\s+/g, ' '),
    country: required(values.country).toUpperCase(),
    taxIdKind: text(values.tax_id_kind),
    taxId: required(values.tax_id),
    roles: listOf(values.roles).map(role => role.toLowerCase()),
    contactEmail: text(values.contact_email)?.toLowerCase() ?? null,
    contactPhone: text(values.contact_phone),
  };
}

/** The party recorded with this tax identifier in the country, archived ones included. */
export async function partyByKey(ctx: OperationContext, key: { readonly country: string; readonly taxId: string }): Promise<PartyRow | null> {
  const rows = await ctx.tx.select().from(peopleExternalParty)
    .where(and(eq(peopleExternalParty.organizationId, ctx.organization.id), eq(peopleExternalParty.country, key.country.toUpperCase())));
  return rows.find(row => row.taxId !== null && compact(row.taxId) === compact(key.taxId)) ?? null;
}

/** Saves one imported External Party through the owner's write path. */
export const importExternalParty = defineCommand('people.importExternalParty', async (ctx, input: PartyRowInput) => {
  const roles = input.roles.filter(isExternalPartyRole);
  const party: ExternalPartyInput = {
    type: input.type,
    name: input.name,
    country: input.country,
    taxIdKind: input.taxIdKind,
    taxId: input.taxId,
    roles,
    contactEmail: input.contactEmail,
    contactPhone: input.contactPhone,
  };
  return insertParty(ctx, party);
});

/** Undoes an imported External Party: archives it. Send the version the commit left. */
export const revertImportedExternalParty = defineCommand('people.revertImportedExternalParty', async (ctx, input: { id: Id }) => {
  const row = await findParty(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  const [changed] = await ctx.tx.update(peopleExternalParty).set({ archivedAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(eq(peopleExternalParty.organizationId, ctx.organization.id), eq(peopleExternalParty.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'people.external_party.archived',
    subject: { kind: externalPartyKind, id: row.id },
    reason: 'import_reverted',
    changes: [{ table: peopleExternalParty, id: row.id, fields: [peopleExternalParty.archivedAt] }],
  });
  return { id: row.id, version: changed!.version };
});

/** The columns whose value in the file differs from the recorded party. */
function differences(row: PartyRow, input: PartyRowInput): string[] {
  const compared: [string, unknown, unknown][] = [
    ['type', row.type, input.type],
    ['name', row.name, input.name],
    ['roles', [...row.roles].sort().join('; '), [...input.roles].sort().join('; ')],
    ['contact_email', row.contactEmail, input.contactEmail],
    ['contact_phone', row.contactPhone, input.contactPhone],
  ];
  return compared.filter(([, before, after]) => after !== null && before !== after).map(([code]) => code);
}

async function planParty(ctx: OperationContext, values: Readonly<Record<string, CellValue>>): Promise<RowPlan> {
  const input = partyInput(values);
  const unknownRole = input.roles.find(role => !(EXTERNAL_PARTY_ROLES as readonly string[]).includes(role));
  if (input.roles.length === 0 || unknownRole !== undefined) return refused('roles', 'party_role_unknown', unknownRole ? { role: unknownRole } : undefined);
  const found = await partyByKey(ctx, input);
  if (!found) {
    return { action: 'create', subject: {}, step: commandStep(importExternalParty, input, { created: party => ({ kind: 'external_party', id: party.id, version: party.version }) }) };
  }
  const ref: RecordRef = { kind: 'external_party', id: found.id, version: found.version };
  return { action: 'unchanged', ref };
}

/** A warning for each recorded party the file describes differently: it is not changed by the file. */
async function partyWarnings(ctx: OperationContext, rows: readonly StagedRow[]): Promise<{ row: StagedRow; issue: RowIssue }[]> {
  const found: { row: StagedRow; issue: RowIssue }[] = [];
  for (const row of rows) {
    const input = partyInput(row.values);
    if (input.country.length !== 2 || input.taxId === '') continue;
    const party = await partyByKey(ctx, input);
    const differing = party ? differences(party, input) : [];
    const first = differing[0];
    if (first) found.push({ row, issue: issueOf(first, 'party_differs', { columns: differing.join(', ') }, 'warning') });
  }
  return found;
}

export const partiesSheet: SheetDefinition = {
  code: SHEETS.externalParties,
  module: 'people',
  labelKey: `${KEY}.${SHEET}.label`,
  columns: PARTY_COLUMNS,
  matchKeys: ['country', 'tax_id'],
  async validate(ctx, rows) {
    return partyWarnings(ctx, rows);
  },
  async plan(ctx, rows) {
    return planRows(rows, row => planParty(ctx, row.values));
  },
  undo(record) {
    return commandStep(revertImportedExternalParty, { id: record.id });
  },
};
