/**
 * Policy Documents: a Document a Legal Entity publishes to the people on its member list, each
 * asked to accept every version it publishes. Organization settings, under
 * `huvela.policies.publish`.
 *
 * - `createPolicy` renders the text as a generated HTML Document of type `policy`, issues it,
 *   stores the member list (one row per Person) and asks each member for an Acceptance at the
 *   policy's level (raised by the Country Pack where the law demands). The list is given by hand
 *   (`members: { list }`) or taken from an Audience version (`members: { audience: { audienceId,
 *   version } }`): its members on the day are stored at each publication, because a consumer stores
 *   who was obliged and nothing re-evaluates the Audience later.
 * - `publishPolicyVersion` issues a new version with the reason for it. Pending requests for the
 *   earlier version are superseded and every member is asked again: an earlier Acceptance never
 *   counts for the new text. A policy taken from an Audience first stores the members of its
 *   Audience version (or of a newer one given) on the day; nobody is taken off the list by it.
 * - Each publication publishes `documents.policy.published.v1` (ids only), once per version.
 * - `addPolicyMembers` asks the new members for the version in force; `removePolicyMember` withdraws
 *   what was pending for that Person (what they accepted stays: it is Evidence).
 * - Reads: `listPolicies` (with how many members accepted the version in force), `policyStatus`
 *   (who has and has not accepted it; members outside the reader's population under
 *   `huvela.documents.view` are left out; and, per published version, the member list counted by
 *   follow-up state with the visible members by name), `policyMemberCandidates` (the people search
 *   of the member picker).
 * - For the intranet's Follow-up List (ADR 0142 as amended): `acceptanceStates(ctx, { policyId,
 *   personIds })`, one state per Person given and nothing else (see there).
 */
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { linkedUsersOf, population } from '../access';
import { describeAudience, snapshotAudience } from '../audience';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, newId } from '../ids';
import { publish } from '../outbox';
import { type PersonMatch, people } from '../people-port';
import { type AcceptanceLevel, BUILT_IN_LEVELS, requiredLevel } from './domain/acceptance';
import { type AcceptanceState, type FollowUpState, type PolicyMemberSource, acceptanceState, followUpState, noFollowUp } from './domain/members';
import { renderText } from './domain/templates';
import { openAcceptanceRequest } from './acceptance';
import { actorId, addVersion, checkType, createDocument, lockDocument, readingDate } from './documents';
import { policyPublished } from './events';
import { POLICIES, VIEW, documentPolicyKind } from './kinds';
import { providerFor } from './signatures';
import { acceptance, acceptanceRequest, document, documentPolicy, documentPolicyMember, documentVersion } from './schema';

type PolicyRow = typeof documentPolicy.$inferSelect;
type DocumentRow = typeof document.$inferSelect;

/** The Document type of a policy's text. */
export const POLICY_TYPE = 'policy';

function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, fields: readonly string[]): HuvelaError {
  return new HuvelaError(code, {
    i18nKey: `huvela.acceptance.errors.${rule}`,
    message: `documents: ${rule}`,
    details: { rule: `documents.${rule}`, fields },
  });
}

const policyNotFound = () => new HuvelaError('not_found', { params: { subject: 'document_policy' }, message: 'documents: no policy' });

function checkSettings(ctx: OperationContext): void {
  if (!ctx.can(POLICIES)) throw new HuvelaError('no_permission', { params: { permission: POLICIES } });
}

const auditSubject = (row: PolicyRow) => ({ kind: documentPolicyKind, id: row.id, legalEntityId: row.legalEntityId });

// ---------------------------------------------------------------------------------------------
// Views

export interface PolicyView {
  readonly id: Id;
  readonly documentId: Id;
  readonly legalEntityId: Id;
  readonly title: string;
  readonly level: AcceptanceLevel;
  /** The issued version in force. */
  readonly currentVersionId: Id | null;
  readonly versionNumber: number;
  readonly publishedAt: string | null;
  /** Where the member list comes from, and the Audience version when it is one. */
  readonly memberSource: PolicyMemberSource;
  readonly audience: AudienceRef | null;
  /** How many people the member list holds, and how many accepted the version in force. */
  readonly members: number;
  readonly accepted: number;
  readonly version: number;
}

async function policyViews(ctx: OperationContext, rows: readonly PolicyRow[]): Promise<PolicyView[]> {
  if (rows.length === 0) return [];
  const organizationId = ctx.organization.id;
  const documents = await ctx.tx.select().from(document)
    .where(and(eq(document.organizationId, organizationId), inArray(document.id, rows.map(row => row.documentId))));
  const currentIds = documents.map(row => row.currentVersionId).filter((id): id is Id => id !== null);
  const versions: Pick<typeof documentVersion.$inferSelect, 'id' | 'number' | 'issuedAt'>[] = currentIds.length === 0
    ? []
    : await ctx.tx.select({ id: documentVersion.id, number: documentVersion.number, issuedAt: documentVersion.issuedAt }).from(documentVersion)
        .where(and(eq(documentVersion.organizationId, organizationId), inArray(documentVersion.id, currentIds)));
  const sizes = await ctx.tx.select({ policyId: documentPolicyMember.policyId, count: sql<number>`count(*)::int` }).from(documentPolicyMember)
    .where(and(eq(documentPolicyMember.organizationId, organizationId), inArray(documentPolicyMember.policyId, rows.map(row => row.id))))
    .groupBy(documentPolicyMember.policyId);
  const accepted: { versionId: Id; count: number }[] = currentIds.length === 0
    ? []
    : await ctx.tx.select({ versionId: acceptance.versionId, count: sql<number>`count(distinct ${acceptance.personId})::int` }).from(acceptance)
        .where(and(eq(acceptance.organizationId, organizationId), inArray(acceptance.versionId, currentIds)))
        .groupBy(acceptance.versionId);
  return rows.map((row) => {
    const owner = documents.find(item => item.id === row.documentId);
    const current = versions.find(item => item.id === owner?.currentVersionId);
    return {
      id: row.id,
      documentId: row.documentId,
      legalEntityId: row.legalEntityId,
      title: row.title,
      level: row.level,
      currentVersionId: current?.id ?? null,
      versionNumber: current?.number ?? 0,
      publishedAt: current?.issuedAt ?? null,
      memberSource: row.memberSource,
      audience: row.audienceId && row.audienceVersionId ? { audienceId: row.audienceId, version: row.audienceVersionId } : null,
      members: sizes.find(item => item.policyId === row.id)?.count ?? 0,
      accepted: accepted.find(item => item.versionId === current?.id)?.count ?? 0,
      version: row.version,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Writing

/** A member given by hand: a relationship (which gives the Person and Legal Entity) or a Person. */
export interface PolicyMember {
  readonly personId?: Id | null;
  readonly relationshipId?: Id | null;
}

/** An Audience version (of the `audience` kernel) a member list is taken from. */
export interface AudienceRef {
  readonly audienceId: Id;
  /** The version's id, as `defineAudience` returned it. */
  readonly version: Id;
}

/** Where a policy's member list comes from: people given by hand, or an Audience version. */
export type PolicyMembers
  = | { readonly list: readonly PolicyMember[] }
    | { readonly audience: AudienceRef };

export interface ResolvedMember {
  readonly personId: Id;
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id;
  /** The Audience version the member was stored from, when it was. */
  readonly audienceVersionId?: Id | null;
}

/** Whom each member is: a relationship gives its Person and Legal Entity; a Person alone belongs to the policy's Legal Entity. */
async function resolveMembers(ctx: OperationContext, policy: Pick<PolicyRow, 'legalEntityId'>, members: readonly PolicyMember[]): Promise<ResolvedMember[]> {
  const resolved = new Map<Id, ResolvedMember>();
  for (const member of members) {
    if (member.relationshipId) {
      const facts = await people(ctx).employment(ctx, { relationshipId: member.relationshipId });
      if (!facts || (member.personId && member.personId !== facts.personId)) throw refuse('invalid_input', 'member_unknown', ['members']);
      resolved.set(facts.personId, { personId: facts.personId, relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId });
    }
    else if (member.personId) {
      if (!resolved.has(member.personId)) resolved.set(member.personId, { personId: member.personId, relationshipId: null, legalEntityId: policy.legalEntityId });
    }
    else {
      throw refuse('invalid_input', 'member_unknown', ['members']);
    }
  }
  return [...resolved.values()];
}

/**
 * The members of an Audience version on the day, as they are stored at a publication: each with a
 * relationship in force, the one in the policy's Legal Entity when there is one.
 */
export async function audienceMembers(ctx: OperationContext, policy: Pick<PolicyRow, 'legalEntityId'>, ref: AudienceRef): Promise<ResolvedMember[]> {
  const described = await describeAudience(ctx, { version: ref.version });
  if (described.audienceId !== ref.audienceId) throw refuse('invalid_input', 'audience_version_mismatch', ['members']);
  const on = readingDate(ctx);
  const members: ResolvedMember[] = [];
  for (const personId of await snapshotAudience(ctx, { version: ref.version, on })) {
    const relationships = await people(ctx).relationshipsOf(ctx, { personId, on });
    const chosen = relationships.find(item => item.legalEntityId === policy.legalEntityId) ?? relationships[0];
    members.push({
      personId,
      relationshipId: chosen?.relationshipId ?? null,
      legalEntityId: chosen?.legalEntityId ?? policy.legalEntityId,
      audienceVersionId: ref.version,
    });
  }
  return members;
}

/** The members a creation names: the list given, or the Audience version's members on the day. */
async function membersGiven(ctx: OperationContext, policy: Pick<PolicyRow, 'legalEntityId'>, members: PolicyMembers): Promise<{ members: ResolvedMember[]; audience: AudienceRef | null }> {
  if ('audience' in members) return { members: await audienceMembers(ctx, policy, members.audience), audience: members.audience };
  return { members: await resolveMembers(ctx, policy, members.list), audience: null };
}

/**
 * Adds the members the list lacks and asks every member given for the version in force (once: a
 * pending request is kept). Returns the ids of the member rows it added, for the audit event.
 */
async function admitMembers(ctx: CommandContext, policy: PolicyRow, owner: DocumentRow, members: readonly ResolvedMember[]): Promise<Id[]> {
  const added: Id[] = [];
  for (const member of members) {
    const inserted = await ctx.tx.insert(documentPolicyMember).values({
      id: newId(),
      organizationId: ctx.organization.id,
      policyId: policy.id,
      personId: member.personId,
      employmentRelationshipId: member.relationshipId,
      legalEntityId: member.legalEntityId,
      audienceVersionId: member.audienceVersionId ?? null,
      addedBy: actorId(ctx),
    }).onConflictDoNothing().returning({ id: documentPolicyMember.id });
    added.push(...inserted.map(row => row.id));
    await openAcceptanceRequest(ctx, { document: owner, person: member, level: policy.level, policyId: policy.id });
  }
  return added;
}

/** The member rows a command added, named in its audit event. */
const memberChanges = (memberIds: readonly Id[]) => memberIds.map(id => ({ table: documentPolicyMember, id, fields: [documentPolicyMember.personId] }));

async function membersOf(ctx: OperationContext, policyId: Id): Promise<ResolvedMember[]> {
  const rows = await ctx.tx.select().from(documentPolicyMember)
    .where(and(eq(documentPolicyMember.organizationId, ctx.organization.id), eq(documentPolicyMember.policyId, policyId)));
  return rows.map(row => ({ personId: row.personId, relationshipId: row.employmentRelationshipId, legalEntityId: row.legalEntityId }));
}

async function lockPolicy(ctx: CommandContext, id: Id): Promise<PolicyRow> {
  const [row] = await ctx.tx.select().from(documentPolicy)
    .where(and(eq(documentPolicy.organizationId, ctx.organization.id), eq(documentPolicy.id, id)))
    .for('update');
  if (!row) throw policyNotFound();
  return row;
}

async function bumpPolicy(ctx: CommandContext, row: PolicyRow): Promise<PolicyRow> {
  const [updated] = await ctx.tx.update(documentPolicy)
    .set({ version: sql`${documentPolicy.version} + 1` })
    .where(eq(documentPolicy.id, row.id))
    .returning();
  return updated!;
}

const policyFile = (title: string, text: string, language: string) => ({
  name: 'policy.html',
  bytes: new TextEncoder().encode(renderText({ title, text, language })),
  generated: 'text/html' as const,
});

function checkText(title: string, text: string): void {
  if (title.trim() === '') throw refuse('invalid_input', 'policy_title_required', ['title']);
  if (text.trim() === '') throw refuse('invalid_input', 'policy_text_required', ['text']);
}

// ---------------------------------------------------------------------------------------------
// Commands

export interface CreatePolicyInput {
  /** The Legal Entity that publishes it. */
  readonly legalEntityId: Id;
  readonly title: string;
  /** The text as written (plain text; blank lines separate paragraphs). It is shown as written, never translated. */
  readonly text: string;
  /** The level asked of the members; default an acknowledgement. The Country Pack may raise it. */
  readonly level?: AcceptanceLevel | null;
  /** The member list: people given by hand, or an Audience version whose members are stored now. */
  readonly members: PolicyMembers;
  /** The language the text is written in; default `pt-BR`. */
  readonly language?: string | null;
  /** For deterministic demo data. */
  readonly id?: Id;
  readonly documentId?: Id;
}

/**
 * Creates a Policy Document with its first version and asks the members given; the caller has
 * checked the Permission and resolved the members, and records the audit event (`createPolicy`;
 * the demo seed).
 */
export async function openPolicy(
  ctx: CommandContext,
  input: Omit<CreatePolicyInput, 'members'> & { members: readonly ResolvedMember[]; audience?: AudienceRef | null },
): Promise<OpenedPolicy> {
  const title = input.title.trim();
  checkText(title, input.text);
  const level = requiredLevel({ declared: input.level ?? null });
  // A level only a provider collects needs one before anything is written.
  if (!BUILT_IN_LEVELS.includes(level)) providerFor(level);
  const created = await createDocument(ctx, {
    ...(input.documentId ? { id: input.documentId } : {}),
    type: POLICY_TYPE,
    anchors: { personId: null, relationshipId: null, legalEntityId: input.legalEntityId },
    dataClass: 'employment',
    title,
    file: policyFile(title, input.text, input.language?.trim() || 'pt-BR'),
    issue: true,
  });
  const [row] = await ctx.tx.insert(documentPolicy).values({
    id: input.id ?? newId(),
    organizationId: ctx.organization.id,
    documentId: created.document.id,
    legalEntityId: input.legalEntityId,
    title,
    level,
    memberSource: input.audience ? 'audience' : 'list',
    audienceId: input.audience?.audienceId ?? null,
    audienceVersionId: input.audience?.version ?? null,
    createdBy: actorId(ctx),
  }).returning();
  const memberIds = await admitMembers(ctx, row!, created.document, input.members);
  await announce(ctx, row!, created.version.id);
  return { policy: row!, document: created.document, versionId: created.version.id, sha256: created.version.sha256, memberIds };
}

/** A policy `openPolicy` created: its row, its Document and first version, and the member rows added. */
export interface OpenedPolicy {
  readonly policy: PolicyRow;
  readonly document: DocumentRow;
  readonly versionId: Id;
  readonly sha256: string;
  readonly memberIds: readonly Id[];
}

/** The audit event of a new policy, naming its first version and its members (`createPolicy`; the demo seed, through `openPolicy`). */
export async function auditPolicyCreated(ctx: CommandContext, opened: OpenedPolicy): Promise<void> {
  await recordAuditEvent(ctx, {
    action: 'documents.policy.created',
    subject: auditSubject(opened.policy),
    changes: [
      {
        table: documentPolicy,
        id: opened.policy.id,
        fields: [{ column: documentPolicy.title, to: opened.policy.title }, { column: documentPolicy.level, to: opened.policy.level }, { column: documentPolicy.memberSource, to: opened.policy.memberSource }],
      },
      { table: documentVersion, id: opened.versionId, fields: [{ column: documentVersion.sha256, to: opened.sha256 }] },
      ...memberChanges(opened.memberIds),
    ],
  });
}

/** Says that a version of a policy was published (once per version; ids only). */
async function announce(ctx: CommandContext, row: PolicyRow, versionId: Id): Promise<void> {
  await publish(ctx, policyPublished, {
    subject: { kind: documentPolicyKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { policyId: row.id, documentId: row.documentId, versionId },
  });
}

/** Creates a Policy Document, publishes its first version and asks its members to accept it. */
export const createPolicy = defineCommand('documents.createPolicy', async (ctx, input: CreatePolicyInput): Promise<PolicyView> => {
  checkSettings(ctx);
  await checkType(ctx, { type: POLICY_TYPE, legalEntityId: input.legalEntityId });
  const given = await membersGiven(ctx, { legalEntityId: input.legalEntityId }, input.members);
  const opened = await openPolicy(ctx, { ...input, members: given.members, audience: given.audience });
  await auditPolicyCreated(ctx, opened);
  const [view] = await policyViews(ctx, [opened.policy]);
  return view!;
});

export interface PublishPolicyInput {
  readonly policyId: Id;
  readonly text: string;
  /** Why the text changes; required (a correction is a new version that says why). */
  readonly reason: string;
  /** A new title; default the current one. */
  readonly title?: string | null;
  readonly language?: string | null;
  /** For a policy taken from an Audience: a newer version of the same Audience to store members from; default the one stored. */
  readonly audience?: AudienceRef | null;
}

/**
 * Publishes a new version of a policy (send the policy's version last read). Pending requests for
 * the earlier version are superseded and every member is asked again. A policy taken from an
 * Audience first stores the Audience version's members on the day.
 */
export const publishPolicyVersion = defineCommand('documents.publishPolicyVersion', async (ctx, input: PublishPolicyInput): Promise<PolicyView> => {
  checkSettings(ctx);
  const row = await lockPolicy(ctx, input.policyId);
  ctx.expectVersion(row.version);
  const title = input.title?.trim() || row.title;
  checkText(title, input.text);
  const reason = input.reason.trim();
  if (reason === '') throw refuse('invalid_input', 'policy_reason_required', ['reason']);
  if (input.audience && row.memberSource !== 'audience') throw refuse('domain_rule_violated', 'policy_members_by_hand', ['audience']);
  if (input.audience && input.audience.audienceId !== row.audienceId) throw refuse('invalid_input', 'audience_version_mismatch', ['audience']);
  const added = await addVersion(ctx, await lockDocument(ctx, row.documentId), { file: policyFile(title, input.text, input.language?.trim() || 'pt-BR'), reason, issue: true });
  if (title !== row.title) {
    await ctx.tx.update(documentPolicy).set({ title }).where(eq(documentPolicy.id, row.id));
    await ctx.tx.update(document).set({ title }).where(eq(document.id, row.documentId));
  }
  const ref = row.audienceId && row.audienceVersionId ? { audienceId: row.audienceId, version: input.audience?.version ?? row.audienceVersionId } : null;
  if (ref && ref.version !== row.audienceVersionId) await ctx.tx.update(documentPolicy).set({ audienceVersionId: ref.version }).where(eq(documentPolicy.id, row.id));
  const updated = await bumpPolicy(ctx, { ...row, title });
  const memberIds = ref ? await admitMembers(ctx, updated, added.document, await audienceMembers(ctx, row, ref)) : [];
  await admitMembers(ctx, updated, added.document, await membersOf(ctx, row.id));
  await announce(ctx, updated, added.version.id);
  await auditPolicyPublished(ctx, {
    row,
    version: added.version,
    reason,
    memberIds,
    audienceVersion: ref && ref.version !== row.audienceVersionId ? ref.version : null,
  });
  const [view] = await policyViews(ctx, [updated]);
  return view!;
});

/** The audit event of a new version of a policy (`publishPolicyVersion`; the demo seed, through `republishPolicy`). */
async function auditPolicyPublished(
  ctx: CommandContext,
  input: { row: PolicyRow; version: { id: Id; number: number; sha256: string }; reason: string; memberIds: readonly Id[]; audienceVersion: Id | null },
): Promise<void> {
  const { row, version } = input;
  await recordAuditEvent(ctx, {
    action: 'documents.policy.published',
    subject: auditSubject(row),
    reason: input.reason,
    changes: [
      { table: documentVersion, id: version.id, fields: [{ column: documentVersion.number, to: version.number }, { column: documentVersion.sha256, to: version.sha256 }] },
      ...(input.audienceVersion
        ? [{ table: documentPolicy, id: row.id, fields: [{ column: documentPolicy.audienceVersionId, from: row.audienceVersionId, to: input.audienceVersion }] }]
        : []),
      ...memberChanges(input.memberIds),
    ],
  });
}

/**
 * Issues a new version of a policy whose members are given by hand and asks every member again,
 * recording the audit event `publishPolicyVersion` records but without its Permission and version
 * checks: for the demo seed, which holds no Grant to pass them with. `join` adds people to the list
 * with the new version, as if they were added just after it was published.
 */
export async function republishPolicy(
  ctx: CommandContext,
  input: { policyId: Id; text: string; reason: string; join?: readonly ResolvedMember[] },
): Promise<{ policy: PolicyRow; versionId: Id }> {
  const row = await lockPolicy(ctx, input.policyId);
  const added = await addVersion(ctx, await lockDocument(ctx, row.documentId), { file: policyFile(row.title, input.text, 'pt-BR'), reason: input.reason, issue: true });
  const updated = await bumpPolicy(ctx, row);
  const memberIds = await admitMembers(ctx, updated, added.document, input.join ?? []);
  await admitMembers(ctx, updated, added.document, await membersOf(ctx, row.id));
  await announce(ctx, updated, added.version.id);
  await auditPolicyPublished(ctx, { row, version: added.version, reason: input.reason, memberIds, audienceVersion: null });
  return { policy: updated, versionId: added.version.id };
}

/** Adds people to a policy's member list by hand (send its version last read) and asks them for the version in force. */
export const addPolicyMembers = defineCommand('documents.addPolicyMembers', async (ctx, input: { policyId: Id; members: readonly PolicyMember[] }): Promise<PolicyView> => {
  checkSettings(ctx);
  const row = await lockPolicy(ctx, input.policyId);
  ctx.expectVersion(row.version);
  const members = await resolveMembers(ctx, row, input.members);
  if (members.length === 0) throw refuse('invalid_input', 'member_unknown', ['members']);
  const memberIds = await admitMembers(ctx, row, await lockDocument(ctx, row.documentId), members);
  const updated = await bumpPolicy(ctx, row);
  await recordAuditEvent(ctx, {
    action: 'documents.policy.members_added',
    subject: auditSubject(row),
    changes: [{ table: documentPolicy, id: row.id, fields: [{ column: documentPolicy.version, from: row.version, to: updated.version }] }, ...memberChanges(memberIds)],
  });
  const [view] = await policyViews(ctx, [updated]);
  return view!;
});

/** Removes a Person from a policy's member list (send its version last read); their pending request is withdrawn, what they accepted stays. */
export const removePolicyMember = defineCommand('documents.removePolicyMember', async (ctx, input: { policyId: Id; personId: Id }): Promise<PolicyView> => {
  checkSettings(ctx);
  const row = await lockPolicy(ctx, input.policyId);
  ctx.expectVersion(row.version);
  const removed = await ctx.tx.delete(documentPolicyMember)
    .where(and(eq(documentPolicyMember.organizationId, ctx.organization.id), eq(documentPolicyMember.policyId, row.id), eq(documentPolicyMember.personId, input.personId)))
    .returning({ id: documentPolicyMember.id });
  if (removed.length === 0) throw refuse('invalid_input', 'member_unknown', ['personId']);
  await ctx.tx.update(acceptanceRequest)
    .set({ state: 'withdrawn', closedAt: ctx.clock.now(), version: sql`${acceptanceRequest.version} + 1` })
    .where(and(
      eq(acceptanceRequest.organizationId, ctx.organization.id),
      eq(acceptanceRequest.policyId, row.id),
      eq(acceptanceRequest.personId, input.personId),
      eq(acceptanceRequest.state, 'pending'),
    ));
  const updated = await bumpPolicy(ctx, row);
  await recordAuditEvent(ctx, {
    action: 'documents.policy.member_removed',
    subject: { ...auditSubject(row), personId: input.personId },
    changes: [{ table: documentPolicyMember, id: removed[0]!.id, fields: [documentPolicyMember.personId] }],
  });
  const [view] = await policyViews(ctx, [updated]);
  return view!;
});

// ---------------------------------------------------------------------------------------------
// Queries

/** The Organization's policies by title, each with its member count and acceptances of the version in force. */
export const listPolicies = defineQuery('documents.policies', async (ctx, _input: Record<string, never>): Promise<PolicyView[]> => {
  checkSettings(ctx);
  const rows = await ctx.tx.select().from(documentPolicy)
    .where(eq(documentPolicy.organizationId, ctx.organization.id))
    .orderBy(asc(documentPolicy.title));
  return policyViews(ctx, rows);
});

/** One member of the member list and where they stand on the version in force. */
export interface PolicyMemberStatus {
  readonly personId: Id;
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id;
  readonly name: string | null;
  /** `accepted` the version in force, `pending`, or `not_asked` (removed requests, or asked before a provider existed). */
  readonly state: 'accepted' | 'pending' | 'not_asked';
  readonly requestId: Id | null;
  readonly acceptedAt: string | null;
  /** When they accepted an earlier version only: it does not count for this one. */
  readonly acceptedEarlier: boolean;
}

const memberState = (done: boolean, waiting: boolean): PolicyMemberStatus['state'] => {
  if (done) return 'accepted';
  return waiting ? 'pending' : 'not_asked';
};

export interface PolicyStatus {
  readonly policy: PolicyView;
  /** The members the reader may see, by name. */
  readonly members: readonly PolicyMemberStatus[];
  /** The follow-up of every published version, newest first. */
  readonly versions: readonly PolicyVersionFollowUp[];
}

/** A member the reader may see, and where they stand on one version. */
export interface FollowUpPerson {
  readonly personId: Id;
  readonly name: string | null;
  readonly state: FollowUpState;
  readonly acceptedAt: string | null;
}

/**
 * Where the member list stands on one published version. `counts` covers the whole list, as the
 * policy's member and acceptance totals already do; `people` names only the members inside the
 * reader's population, and `hidden` says how many of each state are outside it.
 */
export interface PolicyVersionFollowUp {
  readonly versionId: Id;
  readonly number: number;
  readonly issuedAt: string | null;
  /** The version in force; an older one was superseded, so "pending" there means it was never accepted. */
  readonly current: boolean;
  readonly counts: Readonly<Record<FollowUpState, number>>;
  readonly hidden: Readonly<Record<FollowUpState, number>>;
  readonly people: readonly FollowUpPerson[];
}

type MemberRow = typeof documentPolicyMember.$inferSelect;

/**
 * The follow-up of every issued version of a policy for its member list: each member's state per
 * version (`followUpState`), counted over the whole list and named only inside the reader's
 * population. Whether a member can sign in is read from the access module's links now; who can
 * identify at a kiosk is not asked of the `devices` module (ADR 0173), so `kiosk_only` stays at
 * zero.
 */
async function followUps(
  ctx: OperationContext,
  row: PolicyRow,
  input: { members: readonly MemberRow[]; visible: ReadonlySet<Id>; names: ReadonlyMap<Id, string>; currentVersionId: Id | null },
): Promise<PolicyVersionFollowUp[]> {
  const organizationId = ctx.organization.id;
  const versions = await ctx.tx.select({ id: documentVersion.id, number: documentVersion.number, issuedAt: documentVersion.issuedAt }).from(documentVersion)
    .where(and(eq(documentVersion.organizationId, organizationId), eq(documentVersion.documentId, row.documentId), eq(documentVersion.state, 'issued')))
    .orderBy(desc(documentVersion.number));
  if (versions.length === 0) return [];
  const personIds = input.members.map(member => member.personId);
  const asked = personIds.length === 0
    ? []
    : await ctx.tx.select({ personId: acceptanceRequest.personId, versionId: acceptanceRequest.versionId }).from(acceptanceRequest)
        .where(and(
          eq(acceptanceRequest.organizationId, organizationId),
          eq(acceptanceRequest.policyId, row.id),
          inArray(acceptanceRequest.personId, personIds),
          ne(acceptanceRequest.state, 'withdrawn'),
        ));
  const accepted = personIds.length === 0
    ? []
    : await ctx.tx.select({ personId: acceptance.personId, versionId: acceptance.versionId, acceptedAt: acceptance.acceptedAt }).from(acceptance)
        .where(and(eq(acceptance.organizationId, organizationId), eq(acceptance.documentId, row.documentId), inArray(acceptance.personId, personIds)));
  const signsIn = await linkedUsersOf(ctx, personIds);
  const kioskOnly = new Set<Id>();
  const key = (personId: Id, versionId: Id) => `${personId}:${versionId}`;
  const askedFor = new Set(asked.map(item => key(item.personId, item.versionId)));
  const acceptedOn = new Map<string, string>();
  for (const item of accepted) {
    const at = acceptedOn.get(key(item.personId, item.versionId));
    if (at === undefined || item.acceptedAt < at) acceptedOn.set(key(item.personId, item.versionId), item.acceptedAt);
  }
  return versions.map((version) => {
    const counts = noFollowUp();
    const hidden = noFollowUp();
    const shown: FollowUpPerson[] = [];
    for (const member of input.members) {
      const acceptedAt = acceptedOn.get(key(member.personId, version.id)) ?? null;
      const state = followUpState({
        accepted: acceptedAt !== null,
        asked: askedFor.has(key(member.personId, version.id)),
        signsIn: signsIn.has(member.personId),
        kioskOnly: kioskOnly.has(member.personId),
      });
      counts[state] += 1;
      if (input.visible.has(member.personId)) shown.push({ personId: member.personId, name: input.names.get(member.personId) ?? null, state, acceptedAt });
      else hidden[state] += 1;
    }
    return {
      versionId: version.id,
      number: version.number,
      issuedAt: version.issuedAt,
      current: version.id === input.currentVersionId,
      counts,
      hidden,
      people: shown.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')),
    };
  });
}

/**
 * Who has and has not accepted the version in force of a policy. Members outside the reader's
 * population under `huvela.documents.view` are left out, as if they were not on the member list.
 */
export const policyStatus = defineQuery('documents.policyStatus', async (ctx, input: { policyId: Id }): Promise<PolicyStatus> => {
  checkSettings(ctx);
  const [row] = await ctx.tx.select().from(documentPolicy)
    .where(and(eq(documentPolicy.organizationId, ctx.organization.id), eq(documentPolicy.id, input.policyId)));
  if (!row) throw policyNotFound();
  const [view] = await policyViews(ctx, [row]);
  const inPopulation = await population(ctx, {
    capability: VIEW,
    subject: { person: documentPolicyMember.personId, relationship: documentPolicyMember.employmentRelationshipId, legalEntity: documentPolicyMember.legalEntityId },
  });
  const everyone = await ctx.tx.select().from(documentPolicyMember)
    .where(and(eq(documentPolicyMember.organizationId, ctx.organization.id), eq(documentPolicyMember.policyId, row.id)));
  const members = await ctx.tx.select().from(documentPolicyMember)
    .where(and(eq(documentPolicyMember.organizationId, ctx.organization.id), eq(documentPolicyMember.policyId, row.id), inPopulation));
  const visible = new Set(members.map(member => member.personId));
  const names: ReadonlyMap<Id, string> = visible.size === 0 ? new Map() : await people(ctx).displayNames(ctx, { personIds: [...visible], purpose: 'everyday' });
  const versions = await followUps(ctx, row, { members: everyone, visible, names, currentVersionId: view!.currentVersionId });
  if (members.length === 0) return { policy: view!, members: [], versions };
  const personIds = members.map(member => member.personId);
  const requests = await ctx.tx.select().from(acceptanceRequest)
    .where(and(eq(acceptanceRequest.organizationId, ctx.organization.id), eq(acceptanceRequest.policyId, row.id), inArray(acceptanceRequest.personId, personIds)));
  const accepted = await ctx.tx.select({ requestId: acceptance.requestId, versionId: acceptance.versionId, personId: acceptance.personId, acceptedAt: acceptance.acceptedAt }).from(acceptance)
    .where(and(eq(acceptance.organizationId, ctx.organization.id), eq(acceptance.documentId, row.documentId), inArray(acceptance.personId, personIds)));
  const current = view!.currentVersionId;
  const statuses = members.map((member): PolicyMemberStatus => {
    const forCurrent = requests.filter(request => request.personId === member.personId && request.versionId === current);
    const done = accepted.find(item => item.personId === member.personId && item.versionId === current);
    const waiting = forCurrent.find(request => request.state === 'pending');
    return {
      personId: member.personId,
      relationshipId: member.employmentRelationshipId,
      legalEntityId: member.legalEntityId,
      name: names.get(member.personId) ?? null,
      state: memberState(Boolean(done), Boolean(waiting)),
      requestId: done?.requestId ?? waiting?.id ?? null,
      acceptedAt: done?.acceptedAt ?? null,
      acceptedEarlier: !done && accepted.some(item => item.personId === member.personId),
    };
  });
  return { policy: view!, members: statuses.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')), versions };
});

/** People matching a text, for the member picker of a policy (Organization settings). */
export const policyMemberCandidates = defineQuery('documents.policyMemberCandidates', async (ctx, input: { text: string }): Promise<readonly PersonMatch[]> => {
  checkSettings(ctx);
  const text = input.text.trim();
  if (text.length < 2) return [];
  try {
    return await people(ctx).search(ctx, { text, on: readingDate(ctx), limit: 20 });
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return [];
    throw error;
  }
});

/** How many Persons one call of `acceptanceStates` may ask about (one announcement's addressees). */
export const ACCEPTANCE_STATES_LIMIT = 5000;

/**
 * The narrow read of the intranet's Follow-up List (ADR 0142 as amended): for each Person given,
 * their Acceptance of the version in force of one policy, as `accepted`, `pending` or
 * `not_required` (not on the member list). It returns nothing else: never the level, the instant,
 * the method or an earlier version's Acceptance, and nothing about members who were not asked
 * about. The caller decided who may see the Persons it names, inside its own entry point, and
 * stores nothing of the answer; this read is declared in the Processing Registry (`privacy.ts`). A
 * policy that does not exist, or has no version in force, is `not_found`.
 */
export const acceptanceStates = defineQuery('documents.acceptanceStates', async (ctx, input: { policyId: Id; personIds: readonly Id[] }): Promise<Readonly<Record<Id, AcceptanceState>>> => {
  const personIds = [...new Set(input.personIds)];
  if (personIds.length > ACCEPTANCE_STATES_LIMIT) throw refuse('invalid_input', 'too_many_people', ['personIds']);
  const organizationId = ctx.organization.id;
  const [row] = await ctx.tx.select({ id: documentPolicy.id, currentVersionId: document.currentVersionId }).from(documentPolicy)
    .innerJoin(document, and(eq(document.organizationId, documentPolicy.organizationId), eq(document.id, documentPolicy.documentId)))
    .where(and(eq(documentPolicy.organizationId, organizationId), eq(documentPolicy.id, input.policyId)));
  const versionId = row?.currentVersionId ?? null;
  if (!row || versionId === null) throw policyNotFound();
  if (personIds.length === 0) return {};
  const members = await ctx.tx.select({ personId: documentPolicyMember.personId }).from(documentPolicyMember)
    .where(and(eq(documentPolicyMember.organizationId, organizationId), eq(documentPolicyMember.policyId, row.id), inArray(documentPolicyMember.personId, personIds)));
  const accepted = await ctx.tx.selectDistinct({ personId: acceptance.personId }).from(acceptance)
    .where(and(eq(acceptance.organizationId, organizationId), eq(acceptance.versionId, versionId), inArray(acceptance.personId, personIds)));
  const onList = new Set(members.map(member => member.personId));
  const done = new Set(accepted.map(item => item.personId));
  const states: Record<Id, AcceptanceState> = {};
  for (const personId of personIds) states[personId] = acceptanceState({ member: onList.has(personId), acceptedCurrent: done.has(personId) });
  return states;
});
