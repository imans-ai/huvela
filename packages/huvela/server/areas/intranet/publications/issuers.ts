/**
 * Issuers: in whose name an announcement speaks: the Organization, a Legal Entity, an Establishment
 * or a unit. The byline shows the Issuer, with the everyday name of the acting Person beside it.
 *
 * - Authority: a communicator holds `huvela.intranet.announce` with a Grant covering the Issuer: one
 *   Grant over the whole Organization for the Organization, one naming the Legal Entity (or every
 *   one) for a Legal Entity or an Establishment of it, one naming the unit (or every unit) for a
 *   unit. The derived rules never cover an Issuer.
 * - `saveIssuer(ctx, { id?, kind, referenceId?, name, reviewAll? })` (send the version when editing)
 *   and `endIssuer(ctx, { id })`, under that same authority; one active Issuer per reference.
 * - `issuers(ctx, {})`: the active Issuers the actor may speak for, for the editor's picker.
 * - A Space owner speaks in the name of the bound unit: `unitIssuer` finds or creates its Issuer.
 */
import { and, asc, eq, isNull } from 'drizzle-orm';
import { resolveStructure } from '../../org';
import { type AccessScope, covers } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { HuvelaError } from '../../../kernel/errors';
import type { IssuerKind } from './domain/model';
import { noAuthority, noPermission, notFound, refuse } from './errors';
import { INTRANET_ANNOUNCE, intranetToday, issuerKind } from './kinds';
import { intranetIssuer } from './schema';

export type IssuerRow = typeof intranetIssuer.$inferSelect;

export interface IssuerView {
  readonly id: Id;
  readonly kind: IssuerKind;
  readonly referenceId: Id | null;
  readonly legalEntityId: Id | null;
  readonly name: string;
  readonly reviewAll: boolean;
  readonly active: boolean;
  readonly version: number;
}

export const issuerView = (row: IssuerRow): IssuerView => ({
  id: row.id,
  kind: row.kind,
  referenceId: row.referenceId,
  legalEntityId: row.legalEntityId,
  name: row.name,
  reviewAll: row.reviewAll,
  active: row.endedAt === null,
  version: row.version,
});

export async function findIssuer(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<IssuerRow> {
  const query = ctx.tx.select().from(intranetIssuer).where(and(eq(intranetIssuer.organizationId, ctx.organization.id), eq(intranetIssuer.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('issuer');
  return row;
}

/** The scope a communicator's Grant must hold whole to speak for an Issuer. */
function scopeOf(issuer: Pick<IssuerRow, 'kind' | 'referenceId' | 'legalEntityId'>): AccessScope {
  switch (issuer.kind) {
    case 'organization':
      return {};
    case 'legal_entity':
    case 'establishment':
      return { legalEntityIds: [issuer.legalEntityId!] };
    case 'unit':
      return { unitIds: [issuer.referenceId!] };
  }
}

/** Whether the actor speaks for an Issuer as a communicator: `announce` with one Grant covering it. */
export async function coversIssuer(ctx: OperationContext, issuer: Pick<IssuerRow, 'kind' | 'referenceId' | 'legalEntityId'>): Promise<boolean> {
  if (!ctx.can(INTRANET_ANNOUNCE)) return false;
  return covers(ctx, { capability: INTRANET_ANNOUNCE, scope: scopeOf(issuer), classes: [] });
}

/** The Legal Entity, Establishment or unit an Issuer names, checked; its Legal Entity when it has one. */
async function resolveReference(ctx: OperationContext, kind: IssuerKind, referenceId: Id | null): Promise<{ referenceId: Id | null; legalEntityId: Id | null }> {
  if (kind === 'organization') {
    if (referenceId) throw refuse('invalid_input', 'organization_has_no_reference', ['referenceId']);
    return { referenceId: null, legalEntityId: null };
  }
  if (!referenceId) throw refuse('invalid_input', 'reference_required', ['referenceId']);
  const missing = (subject: 'legal_entity' | 'establishment' | 'unit') => refuse('invalid_input', `unknown_${subject}`, ['referenceId']);
  try {
    if (kind === 'legal_entity') return { referenceId, legalEntityId: (await getLegalEntity(ctx, { id: referenceId })).id };
    if (kind === 'establishment') return { referenceId, legalEntityId: (await getEstablishment(ctx, { id: referenceId })).legalEntityId };
  }
  catch (error) {
    if (HuvelaError.is(error, 'not_found')) throw missing(kind);
    throw error;
  }
  const unit = (await resolveStructure(ctx, { on: intranetToday(ctx), unitIds: [referenceId] })).units[referenceId];
  if (!unit || unit.standing === 'missing') throw missing('unit');
  return { referenceId, legalEntityId: null };
}

async function activeFor(ctx: OperationContext, kind: IssuerKind, referenceId: Id | null): Promise<IssuerRow | null> {
  const [row] = await ctx.tx.select().from(intranetIssuer).where(and(
    eq(intranetIssuer.organizationId, ctx.organization.id),
    eq(intranetIssuer.kind, kind),
    referenceId === null ? isNull(intranetIssuer.referenceId) : eq(intranetIssuer.referenceId, referenceId),
    isNull(intranetIssuer.endedAt),
  ));
  return row ?? null;
}

export interface SaveIssuerInput {
  readonly id?: Id | null;
  readonly kind: IssuerKind;
  readonly referenceId?: Id | null;
  readonly name: string;
  readonly reviewAll?: boolean;
}

/** Writes an Issuer without the authority check; the command, a Space owner's announcement and the demo come here. */
export async function writeIssuer(ctx: CommandContext, input: SaveIssuerInput & { readonly newId?: Id }): Promise<IssuerRow> {
  const name = input.name.trim();
  if (name.length === 0) throw refuse('invalid_input', 'name_required', ['name']);
  if (name.length > 160) throw refuse('invalid_input', 'name_too_long', ['name'], { max: 160 });
  if (input.id) {
    const row = await findIssuer(ctx, input.id, { lock: true });
    ctx.expectVersion(row.version);
    if (row.endedAt !== null) throw refuse('domain_rule_violated', 'issuer_ended');
    if (row.kind !== input.kind || row.referenceId !== (input.referenceId ?? null)) throw refuse('invalid_input', 'issuer_reference_fixed', ['referenceId']);
    const reviewAll = input.reviewAll ?? row.reviewAll;
    const [updated] = await ctx.tx.update(intranetIssuer).set({ name, reviewAll, version: row.version + 1 })
      .where(and(eq(intranetIssuer.organizationId, ctx.organization.id), eq(intranetIssuer.id, row.id))).returning();
    await recordAuditEvent(ctx, {
      action: 'intranet.issuer.changed',
      subject: { kind: issuerKind, id: row.id, legalEntityId: row.legalEntityId ?? undefined },
      changes: [{ table: intranetIssuer, id: row.id, fields: [{ column: intranetIssuer.name, from: row.name, to: name }, { column: intranetIssuer.reviewAll, from: row.reviewAll, to: reviewAll }] }],
    });
    return updated!;
  }
  const reference = await resolveReference(ctx, input.kind, input.referenceId ?? null);
  if (await activeFor(ctx, input.kind, reference.referenceId)) throw refuse('domain_rule_violated', 'issuer_exists', ['referenceId']);
  const [row] = await ctx.tx.insert(intranetIssuer).values({
    organizationId: ctx.organization.id,
    ...(input.newId ? { id: input.newId } : {}),
    kind: input.kind,
    referenceId: reference.referenceId,
    legalEntityId: reference.legalEntityId,
    name,
    reviewAll: input.reviewAll ?? false,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.issuer.created',
    subject: { kind: issuerKind, id: row!.id, legalEntityId: row!.legalEntityId ?? undefined },
    changes: [{ table: intranetIssuer, id: row!.id, fields: [{ column: intranetIssuer.kind, to: input.kind }, { column: intranetIssuer.name, to: name }] }],
  });
  return row!;
}

async function authorizeIssuer(ctx: OperationContext, issuer: Pick<IssuerRow, 'kind' | 'referenceId' | 'legalEntityId'>): Promise<void> {
  if (!ctx.can(INTRANET_ANNOUNCE)) throw noPermission(INTRANET_ANNOUNCE);
  if (!await coversIssuer(ctx, issuer)) throw noAuthority('issuer_not_covered');
}

/** Creates or edits an Issuer the actor speaks for. */
export const saveIssuer = defineCommand('intranet.saveIssuer', async (ctx, input: SaveIssuerInput): Promise<IssuerView> => {
  if (input.id) await authorizeIssuer(ctx, await findIssuer(ctx, input.id));
  else await authorizeIssuer(ctx, { kind: input.kind, ...await resolveReference(ctx, input.kind, input.referenceId ?? null) });
  return issuerView(await writeIssuer(ctx, input));
});

/** Ends an Issuer: no new announcement speaks in its name; published ones keep it. */
export const endIssuer = defineCommand('intranet.endIssuer', async (ctx, input: { id: Id }): Promise<IssuerView> => {
  const row = await findIssuer(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  await authorizeIssuer(ctx, row);
  if (row.endedAt !== null) throw refuse('domain_rule_violated', 'issuer_ended');
  const endedAt = ctx.clock.now();
  const [updated] = await ctx.tx.update(intranetIssuer).set({ endedAt, version: row.version + 1 })
    .where(and(eq(intranetIssuer.organizationId, ctx.organization.id), eq(intranetIssuer.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.issuer.ended',
    subject: { kind: issuerKind, id: row.id, legalEntityId: row.legalEntityId ?? undefined },
    changes: [{ table: intranetIssuer, id: row.id, fields: [{ column: intranetIssuer.endedAt, to: endedAt }] }],
  });
  return issuerView(updated!);
});

/** The active Issuers the actor speaks for as a communicator, by name. */
export const issuers = defineQuery('intranet.issuers', async (ctx, _input: Record<string, never>): Promise<{ readonly items: readonly IssuerView[] }> => {
  if (!ctx.can(INTRANET_ANNOUNCE)) return { items: [] };
  const rows = await ctx.tx.select().from(intranetIssuer)
    .where(and(eq(intranetIssuer.organizationId, ctx.organization.id), isNull(intranetIssuer.endedAt)))
    .orderBy(asc(intranetIssuer.name));
  const items: IssuerView[] = [];
  for (const row of rows) {
    if (await coversIssuer(ctx, row)) items.push(issuerView(row));
  }
  return { items };
});

/** The Issuer of a unit, created in the unit's name when a Space owner first announces for it. */
export async function unitIssuer(ctx: CommandContext, unitId: Id): Promise<IssuerRow> {
  const existing = await activeFor(ctx, 'unit', unitId);
  if (existing) return existing;
  const unit = (await resolveStructure(ctx, { on: intranetToday(ctx), unitIds: [unitId] })).units[unitId];
  if (!unit || unit.standing === 'missing') throw notFound('unit');
  return writeIssuer(ctx, { kind: 'unit', referenceId: unitId, name: unit.label ?? unitId });
}
