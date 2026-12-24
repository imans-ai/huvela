/**
 * Spaces (ADR 0141, ADR 0143): the Company Space, built in and one per Organization, and Rule-bound
 * Spaces, whose membership is an Audience evaluated at read time and whose owner is derived: the
 * Unit Head of the bound unit on the day. Nobody joins or leaves a Rule-bound Space; it is created
 * by `huvela.intranet.spaces_manage`, never automatically per unit.
 *
 * - `spaces(ctx, { view })`: `mine`, the Spaces the viewer may read (the visibility rule's steps 1
 *   to 3), the Company Space first; `all`, the administrative list for `spaces_manage` (name, kind,
 *   owners, state; never content or members).
 * - `space(ctx, { id })`: one Space, to a reader or to `spaces_manage`.
 * - `saveSpace(ctx, { id?, name, description?, boundUnitId?, audience? })`: creates or edits a
 *   Rule-bound Space (send its version). Without an Audience, a new Space bound to a unit addresses
 *   the unit with its descendants, and an edit keeps the Audience it has.
 */
import { and, asc, eq } from 'drizzle-orm';
import { resolveStructure } from '../../org';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineAudience, describeAudience, parseAudienceDefinition } from '../../../kernel/audience';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { noPermission, notFound, refuse } from '../publications/errors';
import { INTRANET_ANNOUNCE, INTRANET_POST, INTRANET_SPACES_MANAGE, intranetToday, spaceKind } from '../publications/kinds';
import { type PersonLabel, personLabels } from '../publications/names';
import { type SpaceRow, type Subject, openSpaces, readerOf, spaceFacts } from '../publications/visibility';
import { communityRoles, eligibleForCommunity, membershipOf } from './membership';
import { type SpaceState, intranetSpace, intranetSpaceMembership, intranetSpaceRequest } from './schema';

/** The name the Company Space is stored under; screens show the translated name of a built-in Space. */
const COMPANY_SPACE_NAME = 'Company Space';
const NAME_MAX = 120;
const DESCRIPTION_MAX = 1000;

export interface SpaceView {
  readonly id: Id;
  readonly kind: SpaceRow['kind'];
  readonly name: string;
  /** A built-in Space (the Company Space): screens show its translated name. */
  readonly builtIn: boolean;
  readonly description: string | null;
  readonly state: SpaceState;
  readonly boundUnit: { readonly id: Id; readonly name: string | null } | null;
  /** The Audience version that decides membership, for `AudienceSummary`. */
  readonly audienceVersion: Id | null;
  /** The derived owners on the day. */
  readonly owners: readonly PersonLabel[];
  /** The viewer may announce here: a communicator (Issuer coverage is checked in the editor), or an owner holding `huvela.intranet.post`. */
  readonly canAnnounce: boolean;
  readonly version: number;
  readonly joinMode: SpaceRow['joinMode'];
  readonly membership: typeof intranetSpaceMembership.$inferSelect['state'] | null;
  readonly canRead: boolean;
  readonly canManage: boolean;
  readonly members: readonly PersonLabel[] | null;
  readonly requests: readonly PersonLabel[];
  readonly showMembers: boolean;
}

export interface SpacesView {
  readonly items: readonly SpaceView[];
}

export async function findSpace(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<SpaceRow> {
  const query = ctx.tx.select().from(intranetSpace).where(and(eq(intranetSpace.organizationId, ctx.organization.id), eq(intranetSpace.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('space');
  return row;
}

/** The Company Space, if it was created. */
export async function companySpace(ctx: OperationContext): Promise<SpaceRow | null> {
  const [row] = await ctx.tx.select().from(intranetSpace).where(and(eq(intranetSpace.organizationId, ctx.organization.id), eq(intranetSpace.kind, 'company')));
  return row ?? null;
}

/** The Company Space, created on first use (and by the reference defaults). */
export async function ensureCompanySpace(ctx: CommandContext): Promise<SpaceRow> {
  const existing = await companySpace(ctx);
  if (existing) return existing;
  const [row] = await ctx.tx.insert(intranetSpace).values({ organizationId: ctx.organization.id, kind: 'company', name: COMPANY_SPACE_NAME }).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.space.created',
    subject: { kind: spaceKind, id: row!.id },
    changes: [{ table: intranetSpace, id: row!.id, fields: [{ column: intranetSpace.kind, to: 'company' }] }],
  });
  return row!;
}

export async function ensureWelcomeSpace(ctx: CommandContext): Promise<SpaceRow> {
  const [row] = await ctx.tx.insert(intranetSpace).values({ organizationId: ctx.organization.id, kind: 'welcome', name: 'Welcome Space' }).onConflictDoNothing().returning();
  if (!row) {
    const [existing] = await ctx.tx.select().from(intranetSpace).where(and(eq(intranetSpace.organizationId, ctx.organization.id), eq(intranetSpace.kind, 'welcome')));
    if (!existing) throw notFound('space');
    return existing;
  }
  await recordAuditEvent(ctx, { action: 'intranet.space.created', subject: { kind: spaceKind, id: row.id }, changes: [{ table: intranetSpace, id: row.id, fields: [intranetSpace.kind] }] });
  return row;
}

/** The Persons who own a Space by derivation on the day: the Unit Head of its bound unit. */
export async function spaceOwners(ctx: OperationContext, space: SpaceRow): Promise<Id[]> {
  if (space.kind === 'community') return (await communityRoles(ctx, space)).filter(role => role.role === 'owner').map(role => role.personId);
  if (space.kind !== 'rule_bound' || space.boundUnitId === null) return [];
  const head = await people(ctx).unitHead(ctx, { unitId: space.boundUnitId, on: intranetToday(ctx) });
  if (head === null) return [];
  const facts = await people(ctx).employment(ctx, { relationshipId: head });
  return facts ? [facts.personId] : [];
}

/** Whether a Person owns a Space today. */
export async function ownsSpace(ctx: OperationContext, space: SpaceRow, personId: Id | null): Promise<boolean> {
  return personId !== null && (await spaceOwners(ctx, space)).includes(personId);
}

async function viewOf(ctx: OperationContext, row: SpaceRow, subject: Subject | null, admin = false): Promise<SpaceView> {
  const personId = subject?.personId;
  const membership = row.kind === 'community' && personId ? (await membershipOf(ctx, row.id, personId))?.state ?? null : null;
  const canRead = subject !== null && (row.kind === 'community' ? (await spaceFacts(ctx, subject, row)).member : (await openSpaces(ctx, subject)).has(row.id));
  const roles = row.kind === 'community' && (admin || canRead) ? await communityRoles(ctx, row) : [];
  const owners = row.kind === 'community' ? roles.filter(role => role.role === 'owner').map(role => role.personId) : await spaceOwners(ctx, row);
  const canManage = canRead && membership === 'member' && roles.some(role => role.personId === personId);
  const peopleIn = async (state: 'member' | 'requested') => {
    const rows = await ctx.tx.select({ personId: intranetSpaceMembership.personId }).from(intranetSpaceMembership)
      .where(and(eq(intranetSpaceMembership.organizationId, ctx.organization.id), eq(intranetSpaceMembership.spaceId, row.id), eq(intranetSpaceMembership.state, state)));
    const people = await Promise.all(rows.map(async ({ personId }) => await eligibleForCommunity(ctx, row, personId) ? personId : null));
    return [...(await personLabels(ctx, people.filter((personId): personId is Id => personId !== null))).values()];
  };
  const labels = await personLabels(ctx, owners);
  const unitName = row.boundUnitId
    ? (await resolveStructure(ctx, { on: intranetToday(ctx), unitIds: [row.boundUnitId] })).units[row.boundUnitId]?.label ?? null
    : null;
  const owner = subject?.personId ? owners.includes(subject.personId) : false;
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    builtIn: row.kind === 'company',
    description: row.description,
    state: row.kind === 'community' && row.state === 'active' && (admin || canRead) && owners.length === 0 ? 'orphaned' : row.state,
    boundUnit: row.boundUnitId ? { id: row.boundUnitId, name: unitName } : null,
    audienceVersion: row.audienceVersionId,
    owners: owners.map(personId => labels.get(personId)!),
    canAnnounce: subject?.viewer.stage !== 'pre_hire' && row.kind !== 'representatives_board' && (ctx.can(INTRANET_ANNOUNCE) || (row.kind === 'rule_bound' && owner && ctx.can(INTRANET_POST))),
    version: row.version,
    joinMode: row.joinMode,
    membership: admin ? null : membership,
    canRead: !admin && canRead,
    canManage: !admin && canManage,
    members: !admin && canRead && membership === 'member' && row.showMembers ? await peopleIn('member') : null,
    requests: !admin && canManage ? await peopleIn('requested') : [],
    showMembers: row.showMembers,
  };
}

const ORDER: Readonly<Record<SpaceRow['kind'], number>> = { company: 0, welcome: 1, rule_bound: 2, community: 3, representatives_board: 4 };
const byKindAndName = (a: SpaceRow, b: SpaceRow) => ORDER[a.kind] - ORDER[b.kind] || a.name.localeCompare(b.name);

/** The Spaces the viewer reads (`mine`), or every Space for `spaces_manage` (`all`). */
export const spaces = defineQuery('intranet.spaces', async (ctx, input: { view?: 'mine' | 'all' | 'discover' | null }): Promise<SpacesView> => {
  const subject = await readerOf(ctx);
  if (input.view === 'all') {
    if (!ctx.can(INTRANET_SPACES_MANAGE)) throw noPermission(INTRANET_SPACES_MANAGE);
    const rows = await ctx.tx.select().from(intranetSpace).where(eq(intranetSpace.organizationId, ctx.organization.id)).orderBy(asc(intranetSpace.name));
    const items: SpaceView[] = [];
    for (const row of [...rows].sort(byKindAndName)) items.push(await viewOf(ctx, row, subject, true));
    return { items };
  }
  const candidates = input.view === 'discover'
    ? await ctx.tx.select().from(intranetSpace).where(and(eq(intranetSpace.organizationId, ctx.organization.id), eq(intranetSpace.kind, 'community')))
    : [...(await openSpaces(ctx, subject)).values()];
  const rows = candidates.filter(row => row.state !== 'archived').sort(byKindAndName);
  const items: SpaceView[] = [];
  for (const row of rows) {
    if (row.kind === 'community') {
      if (!subject.personId || !await eligibleForCommunity(ctx, row, subject.personId)) continue;
      if (input.view !== 'discover' && (await membershipOf(ctx, row.id, subject.personId))?.state !== 'member') continue;
    }
    items.push(await viewOf(ctx, row, subject));
  }
  return { items };
});

/** One Space: to a reader it is open to, or to `spaces_manage`. */
export const space = defineQuery('intranet.space', async (ctx, input: { id: Id }): Promise<SpaceView> => {
  const row = await findSpace(ctx, input.id);
  const subject = await readerOf(ctx);
  if (row.kind === 'community' && row.state !== 'archived' && subject.personId && await eligibleForCommunity(ctx, row, subject.personId)) return viewOf(ctx, row, subject);
  if (!ctx.can(INTRANET_SPACES_MANAGE) && !(await openSpaces(ctx, subject)).has(row.id)) throw notFound('space');
  return viewOf(ctx, row, subject);
});

export const spacesAdmin = defineQuery('intranet.spacesAdmin', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(INTRANET_SPACES_MANAGE)) throw noPermission(INTRANET_SPACES_MANAGE);
  const rows = await ctx.tx.select().from(intranetSpace).where(eq(intranetSpace.organizationId, ctx.organization.id));
  const items = await Promise.all(rows.sort(byKindAndName).map(async (row) => {
    const { id, name, kind, owners, state, version } = await viewOf(ctx, row, null, true);
    const memberships = await ctx.tx.select({ personId: intranetSpaceMembership.personId }).from(intranetSpaceMembership)
      .where(and(eq(intranetSpaceMembership.organizationId, ctx.organization.id), eq(intranetSpaceMembership.spaceId, id), eq(intranetSpaceMembership.state, 'member')));
    const eligible = await Promise.all(memberships.map(({ personId }) => eligibleForCommunity(ctx, row, personId)));
    return { id, name, kind, owners, state, version, size: kind === 'community' ? eligible.filter(Boolean).length : null };
  }));
  const requests = await ctx.tx.select({ id: intranetSpaceRequest.id, name: intranetSpaceRequest.name, version: intranetSpaceRequest.version, mode: intranetSpaceRequest.joinMode })
    .from(intranetSpaceRequest).where(and(eq(intranetSpaceRequest.organizationId, ctx.organization.id), eq(intranetSpaceRequest.state, 'pending')));
  return { items, requests };
});

export interface SaveSpaceInput {
  readonly id?: Id | null;
  readonly name: string;
  readonly description?: string | null;
  readonly boundUnitId?: Id | null;
  /** An Audience definition (`audience` kernel); absent with a bound unit: the unit and its descendants. */
  readonly audience?: unknown;
}

export function cleanText(value: string | null | undefined, max: number, field: string, required: boolean): string | null {
  const text = value?.trim() ?? '';
  if (text.length === 0) {
    if (required) throw refuse('invalid_input', `${field}_required`, [field]);
    return null;
  }
  if (text.length > max) throw refuse('invalid_input', `${field}_too_long`, [field], { max });
  return text;
}

/** The same definition, compared as stored. */
const sameDefinition = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The Audience version a Space stores: the existing one when the definition did not change. */
export async function spaceAudience(ctx: CommandContext, input: { definition: unknown; current: Id | null }): Promise<Id> {
  const definition = parseAudienceDefinition(input.definition);
  if (input.current) {
    const described = await describeAudience(ctx, { version: input.current });
    const stored = parseAudienceDefinition({
      groups: described.groups,
      persons: described.persons.map(item => item.personId),
      exclusions: { groups: described.exclusions.groups, persons: described.exclusions.persons.map(item => item.personId) },
    });
    if (sameDefinition(stored, definition)) return input.current;
    return (await defineAudience(ctx, { definition, audienceId: described.audienceId })).version;
  }
  return (await defineAudience(ctx, { definition, owner: 'intranet' })).version;
}

/** Writes a Rule-bound Space; the command and the demo seed come here. */
export async function writeSpace(ctx: CommandContext, input: SaveSpaceInput & { readonly newId?: Id }): Promise<SpaceRow> {
  const name = cleanText(input.name, NAME_MAX, 'name', true)!;
  const description = cleanText(input.description, DESCRIPTION_MAX, 'description', false);
  const boundUnitId = input.boundUnitId ?? null;
  if (boundUnitId) {
    const unit = (await resolveStructure(ctx, { on: intranetToday(ctx), unitIds: [boundUnitId] })).units[boundUnitId];
    if (!unit || unit.standing === 'missing') throw refuse('invalid_input', 'unknown_unit', ['boundUnitId']);
  }
  const hasAudience = input.audience !== undefined && input.audience !== null;
  const unitAudience = boundUnitId ? { groups: [[{ kind: 'unit', values: [boundUnitId], descendants: true }]] } : null;

  if (!input.id) {
    const definition = hasAudience ? input.audience : unitAudience;
    if (definition === null) throw refuse('invalid_input', 'audience_required', ['audience']);
    const audienceVersionId = await spaceAudience(ctx, { definition, current: null });
    const [row] = await ctx.tx.insert(intranetSpace).values({
      organizationId: ctx.organization.id,
      ...(input.newId ? { id: input.newId } : {}),
      kind: 'rule_bound',
      name,
      description,
      boundUnitId,
      audienceVersionId,
    }).returning();
    await recordAuditEvent(ctx, {
      action: 'intranet.space.created',
      subject: { kind: spaceKind, id: row!.id },
      changes: [{ table: intranetSpace, id: row!.id, fields: [{ column: intranetSpace.kind, to: 'rule_bound' }, { column: intranetSpace.name, to: name }, { column: intranetSpace.audienceVersionId, to: audienceVersionId }] }],
    });
    return row!;
  }
  const row = await findSpace(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.kind !== 'rule_bound') throw refuse('domain_rule_violated', 'space_built_in');
  // Without an Audience, an edit keeps the current one, unless the bound unit changed.
  const definition = hasAudience ? input.audience : boundUnitId !== row.boundUnitId ? unitAudience : undefined;
  const audienceVersionId = definition === undefined
    ? row.audienceVersionId
    : definition === null
      ? null
      : await spaceAudience(ctx, { definition, current: row.audienceVersionId });
  if (audienceVersionId === null) throw refuse('invalid_input', 'audience_required', ['audience']);
  const [updated] = await ctx.tx.update(intranetSpace).set({ name, description, boundUnitId, audienceVersionId, version: row.version + 1 })
    .where(and(eq(intranetSpace.organizationId, ctx.organization.id), eq(intranetSpace.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.space.changed',
    subject: { kind: spaceKind, id: row.id },
    changes: [{
      table: intranetSpace,
      id: row.id,
      fields: [
        { column: intranetSpace.name, from: row.name, to: name },
        { column: intranetSpace.boundUnitId, from: row.boundUnitId, to: boundUnitId },
        { column: intranetSpace.audienceVersionId, from: row.audienceVersionId, to: audienceVersionId },
      ],
    }],
  });
  return updated!;
}

/** Creates or edits a Rule-bound Space (`huvela.intranet.spaces_manage`). */
export const saveSpace = defineCommand('intranet.saveSpace', async (ctx, input: SaveSpaceInput): Promise<SpaceView> => {
  if (!ctx.can(INTRANET_SPACES_MANAGE)) throw noPermission(INTRANET_SPACES_MANAGE);
  const row = await writeSpace(ctx, input);
  return viewOf(ctx, row, await readerOf(ctx));
});
