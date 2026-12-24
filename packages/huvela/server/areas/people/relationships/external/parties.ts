/**
 * External Parties: saved, changed, archived and listed by holders of `huvela.people.manage`, and
 * checked when contract terms name one.
 *
 * An External Party is Organization data, not a record about a Person of the area, so the access
 * module's populations do not apply: the Host Permission decides, as for Organization settings. A
 * natural-person party (an intern's supervisor at the school) is personal data declared in the
 * Processing Registry; its name, identifier and contact carry the `employment` class.
 *
 * The tax identifier is validated by the pack of the party's country: an organisation's by the
 * kinds the pack offers for a Legal Entity (CNPJ, or CPF for a sole trader, in Brazil), a natural
 * person's by the kinds it offers for a person. A country whose pack offers no kind takes the
 * value as written.
 */
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { recordAuditEvent } from '../../../../kernel/audit';
import { identifierKinds, validateIdentifier } from '../../../../kernel/country';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import type { Instant } from '../../../../kernel/time';
import { type ExternalPartyRole, type ExternalPartyType, cleanPartyName, cleanRoles, foldPartyName } from './domain/parties';
import { notFound, refuse } from './errors';
import { externalPartyKind } from './kinds';
import { peopleExternalParty } from './party-schema';

const MANAGE: PermissionCode = 'huvela.people.manage';
const COUNTRY = /^[A-Z]{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[+\d][\d\s().-]{3,39}$/;
const FREE_TAX_ID = /^[\w./-]{1,40}$/;

type PartyRow = typeof peopleExternalParty.$inferSelect;

export interface ExternalPartyInput {
  /** A chosen id (the demo derives it from a story key); a new one otherwise. */
  readonly id?: Id | null;
  readonly type: ExternalPartyType;
  readonly name: string;
  /** ISO 3166-1 alpha-2, upper case. */
  readonly country: string;
  /** The pack's identifier kind; when left out, the one the value is valid for. */
  readonly taxIdKind?: string | null;
  readonly taxId?: string | null;
  readonly roles: readonly ExternalPartyRole[];
  readonly contactEmail?: string | null;
  readonly contactPhone?: string | null;
}

export interface ExternalPartyView {
  readonly id: Id;
  readonly type: ExternalPartyType;
  readonly name: string;
  readonly country: string;
  readonly taxIdKind: string | null;
  readonly taxId: string | null;
  /** As the pack shows it (`12.345.678/0001-95`). */
  readonly taxIdFormatted: string | null;
  readonly roles: readonly ExternalPartyRole[];
  readonly contactEmail: string | null;
  readonly contactPhone: string | null;
  readonly archived: boolean;
  readonly archivedAt: Instant | null;
  readonly version: number;
}

function requireManage(ctx: OperationContext): void {
  if (!ctx.can(MANAGE)) throw new HuvelaError('no_permission', { params: { permission: MANAGE } });
}

function formatted(row: Pick<PartyRow, 'country' | 'taxIdKind' | 'taxId'>): string | null {
  if (row.taxId === null) return null;
  if (row.taxIdKind === null) return row.taxId;
  const check = validateIdentifier({ country: row.country }, row.taxIdKind, row.taxId);
  return check.valid ? check.formatted : row.taxId;
}

export const viewOf = (row: PartyRow): ExternalPartyView => ({
  id: row.id,
  type: row.type,
  name: row.name,
  country: row.country,
  taxIdKind: row.taxIdKind,
  taxId: row.taxId,
  taxIdFormatted: formatted(row),
  roles: cleanRoles(row.roles),
  contactEmail: row.contactEmail,
  contactPhone: row.contactPhone,
  archived: row.archivedAt !== null,
  archivedAt: row.archivedAt,
  version: row.version,
});

/** The identifier as stored, validated by the pack of the party's country. */
function taxIdentifier(input: Pick<ExternalPartyInput, 'type' | 'country' | 'taxIdKind' | 'taxId'>): { taxIdKind: string | null; taxId: string | null } {
  const raw = input.taxId?.trim() || null;
  if (raw === null) return { taxIdKind: null, taxId: null };
  const holder = { country: input.country };
  const offered = identifierKinds(holder, input.type === 'natural_person' ? 'person' : 'legal_entity');
  if (offered.length === 0) {
    if (!FREE_TAX_ID.test(raw)) throw refuse('invalid_input', 'tax_id_format', ['taxId']);
    return { taxIdKind: input.taxIdKind?.trim() || null, taxId: raw.toUpperCase() };
  }
  // Without a kind, the one the value is valid for (a CNPJ and a CPF never look alike).
  const kind = input.taxIdKind?.trim()
    || offered.find(item => validateIdentifier(holder, item.code, raw).valid)?.code
    || (offered.length === 1 ? offered[0]!.code : null);
  if (kind === null) throw refuse('invalid_input', 'tax_id_kind_required', ['taxIdKind']);
  if (!offered.some(item => item.code === kind)) throw refuse('invalid_input', 'tax_id_kind_unknown', ['taxIdKind'], { kind });
  const check = validateIdentifier(holder, kind, raw);
  if (!check.valid) throw refuse('invalid_input', check.reason === 'check_digits' ? 'tax_id_check_digits' : 'tax_id_format', ['taxId']);
  return { taxIdKind: kind, taxId: check.value };
}

/** The input checked and shaped as stored; refused field by field. */
function shape(input: ExternalPartyInput) {
  const type = input.type;
  if (type !== 'organization' && type !== 'natural_person') throw refuse('invalid_input', 'party_type', ['type']);
  const name = cleanPartyName(input.name);
  if (name === null) throw refuse('invalid_input', 'party_name', ['name']);
  const country = (input.country ?? '').trim().toUpperCase();
  if (!COUNTRY.test(country)) throw refuse('invalid_input', 'party_country', ['country']);
  const roles = cleanRoles(input.roles ?? []);
  if (roles.length === 0) throw refuse('invalid_input', 'party_roles', ['roles']);
  const contactEmail = input.contactEmail?.trim().toLowerCase() || null;
  if (contactEmail !== null && (contactEmail.length > 254 || !EMAIL.test(contactEmail))) throw refuse('invalid_input', 'contact_email', ['contactEmail']);
  const contactPhone = input.contactPhone?.trim() || null;
  if (contactPhone !== null && !PHONE.test(contactPhone)) throw refuse('invalid_input', 'contact_phone', ['contactPhone']);
  return { type, name, searchName: foldPartyName(name), country, roles, contactEmail, contactPhone, ...taxIdentifier({ ...input, country }) };
}

async function checkTaxIdFree(ctx: OperationContext, values: { country: string; taxIdKind: string | null; taxId: string | null }, except: Id | null): Promise<void> {
  if (values.taxId === null) return;
  const [taken] = await ctx.tx.select({ id: peopleExternalParty.id }).from(peopleExternalParty)
    .where(and(
      eq(peopleExternalParty.organizationId, ctx.organization.id),
      eq(peopleExternalParty.country, values.country),
      values.taxIdKind === null ? isNull(peopleExternalParty.taxIdKind) : eq(peopleExternalParty.taxIdKind, values.taxIdKind),
      eq(peopleExternalParty.taxId, values.taxId),
      ...(except ? [ne(peopleExternalParty.id, except)] : []),
    ))
    .limit(1);
  if (taken) throw refuse('domain_rule_violated', 'tax_id_taken', ['taxId'], { partyId: taken.id });
}

/** The party, or `not_found`. With `lock`, the row is locked until the command commits. */
export async function findParty(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<PartyRow> {
  const query = ctx.tx.select().from(peopleExternalParty)
    .where(and(eq(peopleExternalParty.organizationId, ctx.organization.id), eq(peopleExternalParty.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('external_party');
  return row;
}

/** Saves a new External Party whose creation the caller authorized (the command below, the demo). */
export async function insertParty(ctx: CommandContext, input: ExternalPartyInput): Promise<ExternalPartyView> {
  const values = shape(input);
  const id = input.id ?? newId();
  const [exists] = await ctx.tx.select({ id: peopleExternalParty.id }).from(peopleExternalParty)
    .where(and(eq(peopleExternalParty.organizationId, ctx.organization.id), eq(peopleExternalParty.id, id)))
    .limit(1);
  if (exists) throw refuse('domain_rule_violated', 'party_exists');
  await checkTaxIdFree(ctx, values, null);
  const [row] = await ctx.tx.insert(peopleExternalParty).values({ id, organizationId: ctx.organization.id, ...values }).returning();
  await recordAuditEvent(ctx, {
    action: 'people.external_party.created',
    subject: { kind: externalPartyKind, id },
    changes: [{
      table: peopleExternalParty,
      id,
      fields: [peopleExternalParty.type, peopleExternalParty.name, peopleExternalParty.country, peopleExternalParty.taxIdKind, peopleExternalParty.taxId, peopleExternalParty.roles],
    }],
  });
  return viewOf(row!);
}

/** Saves a new External Party. */
export const createExternalParty = defineCommand('people.createExternalParty', async (ctx, input: ExternalPartyInput): Promise<ExternalPartyView> => {
  requireManage(ctx);
  return insertParty(ctx, input);
});

export interface ChangeExternalPartyInput extends ExternalPartyInput {
  readonly partyId: Id;
}

/**
 * Changes an External Party's name, identifier, roles or contact. A role that contract terms in
 * force rely on cannot be taken away (an agency still employing an external worker stays an
 * agency). Send the party's version.
 */
export const changeExternalParty = defineCommand('people.changeExternalParty', async (ctx, input: ChangeExternalPartyInput): Promise<ExternalPartyView> => {
  requireManage(ctx);
  const row = await findParty(ctx, input.partyId, { lock: true });
  ctx.expectVersion(row.version);
  if (row.archivedAt !== null) throw refuse('domain_rule_violated', 'party_archived');
  const values = shape(input);
  if (values.type !== row.type && (await partyInUse(ctx, row.id))) throw refuse('domain_rule_violated', 'party_type_in_use', ['type']);
  const dropped = cleanRoles(row.roles).filter(role => !values.roles.includes(role));
  if (dropped.length > 0 && (await partyInUse(ctx, row.id))) throw refuse('domain_rule_violated', 'party_role_in_use', ['roles'], { roles: dropped.join(', ') });
  await checkTaxIdFree(ctx, values, row.id);
  const [changed] = await ctx.tx.update(peopleExternalParty).set({ ...values, version: row.version + 1 })
    .where(and(eq(peopleExternalParty.organizationId, ctx.organization.id), eq(peopleExternalParty.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'people.external_party.changed',
    subject: { kind: externalPartyKind, id: row.id },
    changes: [{
      table: peopleExternalParty,
      id: row.id,
      fields: [
        peopleExternalParty.type, peopleExternalParty.name, peopleExternalParty.country, peopleExternalParty.taxIdKind, peopleExternalParty.taxId, peopleExternalParty.roles,
        peopleExternalParty.contactEmail, peopleExternalParty.contactPhone,
      ],
    }],
  });
  return viewOf(changed!);
});

/** Whether contract terms (believed rows, any date) name the party as External Party or supervisor. */
async function partyInUse(ctx: OperationContext, partyId: Id): Promise<boolean> {
  const result = await ctx.tx.execute(sql`select 1 from "huvela"."people_contract_terms" as "terms"
    where "terms"."organization_id" = ${ctx.organization.id} and "terms"."superseded_at" is null
      and ("terms"."external_party_id" = ${partyId} or "terms"."supervisor_party_id" = ${partyId}) limit 1`);
  const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as unknown[];
  return rows.length > 0;
}

export interface ArchiveExternalPartyInput {
  readonly partyId: Id;
  /** `false` takes an archived party back into use. */
  readonly archived: boolean;
}

/**
 * Archives an External Party, which then cannot be named by new contract terms; terms that already
 * name it keep it. Archiving again, or restoring an active party, changes nothing. Send the
 * party's version.
 */
export const archiveExternalParty = defineCommand('people.archiveExternalParty', async (ctx, input: ArchiveExternalPartyInput): Promise<ExternalPartyView> => {
  requireManage(ctx);
  const row = await findParty(ctx, input.partyId, { lock: true });
  ctx.expectVersion(row.version);
  if ((row.archivedAt !== null) === input.archived) throw refuse('domain_rule_violated', input.archived ? 'party_archived' : 'party_not_archived');
  const archivedAt = input.archived ? ctx.clock.now() : null;
  const [changed] = await ctx.tx.update(peopleExternalParty).set({ archivedAt, version: row.version + 1 })
    .where(and(eq(peopleExternalParty.organizationId, ctx.organization.id), eq(peopleExternalParty.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: input.archived ? 'people.external_party.archived' : 'people.external_party.restored',
    subject: { kind: externalPartyKind, id: row.id },
    changes: [{ table: peopleExternalParty, id: row.id, fields: [peopleExternalParty.archivedAt] }],
  });
  return viewOf(changed!);
});

export interface ListExternalPartiesInput {
  /** Words of the name or the identifier. */
  readonly text?: string | null;
  readonly role?: ExternalPartyRole | null;
  readonly includeArchived?: boolean;
}

export interface ExternalPartiesView {
  readonly parties: readonly ExternalPartyView[];
  /** The roles the listed parties hold, for the role filter. */
  readonly roles: readonly ExternalPartyRole[];
}

/** The Organization's External Parties, by name, for the External Parties page and the pickers. */
export const listExternalParties = defineQuery('people.listExternalParties', async (ctx, input: ListExternalPartiesInput): Promise<ExternalPartiesView> => {
  requireManage(ctx);
  const words = foldPartyName(input.text ?? '').split(' ').filter(word => word.length > 0);
  const digits = (input.text ?? '').replace(/[^\dA-Za-z]/g, '').toUpperCase();
  const rows = await ctx.tx.select().from(peopleExternalParty)
    .where(and(
      eq(peopleExternalParty.organizationId, ctx.organization.id),
      ...(input.includeArchived ? [] : [isNull(peopleExternalParty.archivedAt)]),
      ...(input.role ? [sql`${peopleExternalParty.roles} @> ${JSON.stringify([input.role])}::jsonb`] : []),
      ...(words.length > 0
        ? [sql`(${sql.join(words.map(word => sql`${peopleExternalParty.searchName} like ${`%${word}%`}`), sql` and `)}${digits.length >= 4 ? sql` or ${peopleExternalParty.taxId} like ${`%${digits}%`}` : sql``})`]
        : []),
    ))
    .orderBy(asc(peopleExternalParty.searchName), asc(peopleExternalParty.id))
    .limit(500);
  return { parties: rows.map(viewOf), roles: [...new Set(rows.flatMap(row => cleanRoles(row.roles)))] };
});

/** One External Party. */
export const getExternalParty = defineQuery('people.getExternalParty', async (ctx, input: { partyId: Id }): Promise<ExternalPartyView> => {
  requireManage(ctx);
  return viewOf(await findParty(ctx, input.partyId));
});

/**
 * The names of some parties, for the screens that show the parties a relationship names (the
 * Employment tab, the coordinator's read): no Permission of its own, the caller decided access to
 * the relationship.
 */
export async function partyNames(ctx: OperationContext, ids: readonly (Id | null)[]): Promise<ReadonlyMap<Id, { name: string; type: ExternalPartyType; roles: readonly ExternalPartyRole[] }>> {
  const wanted = [...new Set(ids.filter((id): id is Id => id !== null))];
  if (wanted.length === 0) return new Map();
  const rows = await ctx.tx.select({ id: peopleExternalParty.id, name: peopleExternalParty.name, type: peopleExternalParty.type, roles: peopleExternalParty.roles })
    .from(peopleExternalParty)
    .where(and(eq(peopleExternalParty.organizationId, ctx.organization.id), inArray(peopleExternalParty.id, wanted)));
  return new Map(rows.map(row => [row.id, { name: row.name, type: row.type, roles: cleanRoles(row.roles) }]));
}

/** For an authorized area picker: identifiers and names only, never party contact or tax details. */
export async function partyChoicesForRole(ctx: OperationContext, role: ExternalPartyRole) {
  return ctx.tx.select({ id: peopleExternalParty.id, name: peopleExternalParty.name }).from(peopleExternalParty)
    .where(and(eq(peopleExternalParty.organizationId, ctx.organization.id), isNull(peopleExternalParty.archivedAt),
      sql`${peopleExternalParty.roles} @> ${JSON.stringify([role])}::jsonb`))
    .orderBy(asc(peopleExternalParty.searchName), asc(peopleExternalParty.id));
}
