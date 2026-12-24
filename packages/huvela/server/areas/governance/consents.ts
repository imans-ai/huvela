/**
 * Consent records (ADR 0072; LGPD art. 8): a Person's consent to one optional processing purpose at
 * one Legal Entity, proved by an Acceptance the Person gave (documents kernel) or, when the Person
 * cannot sign in (a candidate), by an evidence Document a member of staff recorded with the exact
 * text version the Person agreed to; given by the Person or by a named guardian; until withdrawn or
 * until its expiry day. Withdrawal is free and never undone; a renewal is a new record.
 *
 * Consent is never a basis for anything mandatory: the purpose is an item of the Organization's
 * `governance.consent_purpose` Catalog or a purpose an area registered, and a purpose whose code
 * is an activity the Processing Registry declares on another legal basis is refused
 * (`consent_not_the_basis`).
 *
 * Who may record: `huvela.requests.manage` for a Catalog purpose; the purpose's own capability, over
 * the Person, for an area's purpose. Withdrawing also needs that, or `huvela.requests.manage` (the
 * privacy officer answering a revocation). A withdrawal or an expiry publishes its event once, for
 * the owning area. Reads go through the access projection.
 */
import { and, desc, eq, getTableColumns, gt, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { DataClass } from '../../db/schema/columns';
import { authorize, readWithAccess } from '../../kernel/access';
import { recordAuditEvent } from '../../kernel/audit';
import { resolveCatalogItem } from '../../kernel/catalog';
import { acceptancesGivenBy, documentFacts } from '../../kernel/documents';
import { HuvelaError } from '../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import { Id } from '../../kernel/ids';
import { publish } from '../../kernel/outbox';
import { activeOnly, declarations } from '../../kernel/privacy';
import { type DueWork, cancel, defineWorkKind, schedule } from '../../kernel/scheduler';
import { getLegalEntity } from '../../kernel/structure';
import { Instant, type LocalDate, TimeZone } from '../../kernel/time';
import { type ConsentGiverKind, type ConsentMeans, type ConsentState, consentMayCover, consentProofProblem, consentState } from './domain/consent';
import { notFound, refuse } from './errors';
import { consentExpired, consentWithdrawn } from './events';
import { consentKind, consentPurpose, governanceToday } from './kinds';
import { PEOPLE_VIEW, REQUESTS_MANAGE, actorId, requirePermission, requireView } from './permissions';
import { type RegisteredPurpose, areaPurpose } from './purposes';
import { consent } from './schema';
import { CONSENTS_ACTIVITY, personNames, registryHolds, text, userNames } from './shared';

/** A guardian who consented for the Person (a minor's parent, a curator). */
export interface ConsentGuardian {
  readonly name: string;
  /** How they relate to the Person, in the words of the evidence. */
  readonly relation?: string | null;
}

export interface RecordConsentInput {
  readonly personId: Id;
  readonly legalEntityId: Id;
  /** A code of the `governance.consent_purpose` Catalog, or a purpose an area registered (`recruiting.talent_pool`). */
  readonly purpose: string;
  /** Default `acceptance`. `guest_link` and `public_form` wait for the Host's Guest sessions and are refused. */
  readonly means?: ConsentMeans;
  /** `acceptance`: the Acceptance, given by the same Person, that proves the consent. */
  readonly acceptanceId?: Id | null;
  /** `recorded_by_staff`: the Document about the Person that shows the consent was given (a signed form, the message received). */
  readonly evidenceDocumentId?: Id | null;
  /**
   * The Document version holding the exact text the Person agreed to. Required for
   * `recorded_by_staff`; for `acceptance` it is the version accepted, and another one is refused.
   */
  readonly textVersionId?: Id | null;
  /** Default `subject`; `guardian` needs `guardian`. An Acceptance is always the subject's own. */
  readonly givenBy?: ConsentGiverKind;
  readonly guardian?: ConsentGuardian | null;
  /** `recorded_by_staff`: when the consent was given, as the evidence shows; default now, never later. */
  readonly givenAt?: Instant | null;
  /** The day the consent ends by itself, after today; none: until withdrawn. */
  readonly expiresOn?: LocalDate | null;
}

export interface ConsentView {
  readonly id: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly legalEntityId: Id;
  readonly purpose: string;
  /** The module that owns the purpose: `governance` for a Catalog purpose. */
  readonly owner: string;
  /** The purpose's label in the Catalog: a copy key, or the labels the Organization typed by locale. */
  readonly purposeLabel: { readonly key: string | null; readonly labels: Readonly<Record<string, string>> };
  readonly means: ConsentMeans;
  readonly acceptanceId: Id | null;
  readonly evidenceDocumentId: Id | null;
  readonly evidenceVersionId: Id | null;
  readonly textVersionId: Id | null;
  readonly givenBy: ConsentGiverKind;
  readonly guardianName: string | null;
  readonly guardianRelation: string | null;
  readonly givenAt: Instant;
  readonly expiresOn: LocalDate | null;
  /** On today's date: `expired` from the expiry day on, even before the expiry is recorded. */
  readonly state: ConsentState;
  readonly recordedAt: Instant;
  readonly recordedByName: string | null;
  readonly withdrawnAt: Instant | null;
  readonly withdrawnByName: string | null;
  readonly withdrawalReason: string | null;
  readonly version: number;
}

type ConsentRow = typeof consent.$inferSelect;
type Projected = Partial<ConsentRow> & { id: Id };

/** The Data Class a consent write touches: it names the Person, and a guardian. */
const CONSENT_CLASSES: readonly DataClass[] = ['personal_identity'];

/** Due on a consent's expiry day: records the expiry and tells the owning area. */
export const consentExpiryWork = defineWorkKind('governance.consentExpiry', z.object({ consentId: Id.schema }));

const expiryKey = (consentId: Id) => `consent-expiry:${consentId}`;

/** The owner of a purpose code: the area that registered it, or this area for a Catalog purpose. */
const ownerOf = (purpose: string): string => areaPurpose(purpose)?.owner ?? 'governance';

/** The label of a purpose code, or the code itself when the Catalog no longer offers it. */
async function purposeLabels(ctx: OperationContext, rows: readonly Projected[]): Promise<Map<string, ConsentView['purposeLabel']>> {
  const labels = new Map<string, ConsentView['purposeLabel']>();
  for (const row of rows) {
    const key = `${row.legalEntityId}:${row.purpose}`;
    if (labels.has(key)) continue;
    const owned = areaPurpose(row.purpose!);
    if (owned) {
      labels.set(key, { key: owned.labelKey, labels: {} });
      continue;
    }
    try {
      const item = await resolveCatalogItem(ctx, { kind: consentPurpose.key, code: row.purpose!, on: governanceToday(ctx), legalEntityId: row.legalEntityId! });
      labels.set(key, { key: item.labelKey, labels: item.labels });
    }
    catch (error) {
      if (!HuvelaError.is(error)) throw error;
      labels.set(key, { key: null, labels: { und: row.purpose! } });
    }
  }
  return labels;
}

async function views(ctx: OperationContext, rows: readonly Projected[]): Promise<ConsentView[]> {
  const names = await personNames(ctx, rows.flatMap(row => (row.personId ? [row.personId] : [])));
  const users = await userNames(ctx, rows.flatMap(row => [row.recordedBy ?? null, row.withdrawnBy ?? null]));
  const labels = await purposeLabels(ctx, rows);
  const today = governanceToday(ctx);
  return rows.map(row => ({
    id: row.id,
    personId: row.personId!,
    personName: names.get(row.personId!) ?? null,
    legalEntityId: row.legalEntityId!,
    purpose: row.purpose!,
    owner: ownerOf(row.purpose!),
    purposeLabel: labels.get(`${row.legalEntityId}:${row.purpose}`) ?? { key: null, labels: { und: row.purpose! } },
    means: row.means!,
    acceptanceId: row.acceptanceId ?? null,
    evidenceDocumentId: row.evidenceDocumentId ?? null,
    evidenceVersionId: row.evidenceVersionId ?? null,
    textVersionId: row.textVersionId ?? null,
    givenBy: row.givenBy!,
    guardianName: row.guardianName ?? null,
    guardianRelation: row.guardianRelation ?? null,
    givenAt: row.givenAt!,
    expiresOn: row.expiresOn ?? null,
    state: consentState({ withdrawnAt: row.withdrawnAt ?? null, expiredAt: row.expiredAt ?? null, expiresOn: row.expiresOn ?? null }, today),
    recordedAt: row.recordedAt!,
    recordedByName: row.recordedBy ? users.get(row.recordedBy) ?? null : null,
    withdrawnAt: row.withdrawnAt ?? null,
    withdrawnByName: row.withdrawnBy ? users.get(row.withdrawnBy) ?? null : null,
    withdrawalReason: row.withdrawalReason ?? null,
    version: row.version!,
  }));
}

/**
 * Checks the actor may record or withdraw consents for a purpose: the Catalog's under
 * `huvela.requests.manage`, an area's under its capability over the Person. `orManage` lets
 * `huvela.requests.manage` withdraw an area's consent too.
 */
async function authorizePurpose(ctx: OperationContext, owned: RegisteredPurpose | null, subject: { personId: Id; legalEntityId: Id }, orManage: boolean): Promise<void> {
  if (owned === null || (orManage && ctx.can(REQUESTS_MANAGE))) {
    requirePermission(ctx, REQUESTS_MANAGE);
    return;
  }
  await authorize(ctx, { capability: owned.capability, subject, classes: CONSENT_CLASSES });
}

/** The proof of a consent, as stored: checked against the Acceptance or the evidence Document. */
interface Proof {
  readonly acceptanceId: Id | null;
  readonly evidenceDocumentId: Id | null;
  readonly evidenceVersionId: Id | null;
  readonly textVersionId: Id | null;
  readonly givenAt: Instant;
}

async function proofOf(ctx: CommandContext, input: RecordConsentInput, means: ConsentMeans): Promise<Proof> {
  if (means === 'acceptance') {
    const [given] = await acceptancesGivenBy(ctx, { personId: input.personId, acceptanceId: input.acceptanceId! });
    if (!given) throw refuse('invalid_input', 'acceptance_not_of_person', ['acceptanceId']);
    if (input.textVersionId && input.textVersionId !== given.versionId) throw refuse('invalid_input', 'text_version_not_accepted', ['textVersionId']);
    return { acceptanceId: given.id, evidenceDocumentId: null, evidenceVersionId: null, textVersionId: given.versionId, givenAt: given.acceptedAt };
  }
  const evidence = (await documentFacts(ctx, { personIds: [input.personId] })).find(item => item.id === input.evidenceDocumentId);
  if (!evidence) throw refuse('invalid_input', 'evidence_not_of_person', ['evidenceDocumentId']);
  if (evidence.current === null) throw refuse('domain_rule_violated', 'evidence_not_issued', ['evidenceDocumentId']);
  const now = ctx.clock.now();
  const givenAt = input.givenAt ?? now;
  if (Instant.compare(givenAt, now) > 0) throw refuse('invalid_input', 'given_in_future', ['givenAt']);
  return { acceptanceId: null, evidenceDocumentId: evidence.id, evidenceVersionId: evidence.current.id, textVersionId: input.textVersionId!, givenAt };
}

/** Records the expiry of a consent still given whose expiry day came, once: audit and event. */
async function expire(ctx: CommandContext, consentId: Id): Promise<void> {
  const [row] = await ctx.tx.select().from(consent)
    .where(and(eq(consent.organizationId, ctx.organization.id), eq(consent.id, consentId)))
    .for('update');
  if (!row || row.withdrawnAt !== null || row.expiredAt !== null || row.expiresOn === null) return;
  if (consentState(row, governanceToday(ctx)) !== 'expired') return;
  await ctx.tx.update(consent)
    .set({ expiredAt: ctx.clock.now(), version: sql`${consent.version} + 1` })
    .where(eq(consent.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'governance.consent.expired',
    subject: { kind: consentKind, id: row.id, legalEntityId: row.legalEntityId, personId: row.personId },
    changes: [{ table: consent, id: row.id, fields: [consent.expiredAt] }],
  });
  await publish(ctx, consentExpired, {
    subject: { kind: consentKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { consentId: row.id, purpose: row.purpose, owner: ownerOf(row.purpose), personId: row.personId, legalEntityId: row.legalEntityId },
  });
}

/** The handler of `governance.consentExpiry`: re-reads the consent and does nothing when it ended otherwise. */
export async function onConsentExpiry(ctx: CommandContext, work: DueWork<{ consentId: Id }>): Promise<void> {
  await expire(ctx, work.payload.consentId);
}

/** Writes a consent with its audit event and its expiry work, after the caller authorised it; the command and the demo seed come here. */
export async function insertConsent(ctx: CommandContext, input: RecordConsentInput): Promise<ConsentRow> {
  const purpose = text(input.purpose);
  if (purpose === null) throw refuse('invalid_input', 'purpose_required', ['purpose']);
  const owned = areaPurpose(purpose);
  await getLegalEntity(ctx, { id: input.legalEntityId });
  const declared = declarations().find(entry => entry.declaration.activity === purpose);
  if (!consentMayCover(declared ? declared.declaration.legalBasis : null)) throw refuse('domain_rule_violated', 'consent_not_the_basis', ['purpose']);
  if (owned === null) {
    try {
      await resolveCatalogItem(ctx, { kind: consentPurpose.key, code: purpose, on: governanceToday(ctx), legalEntityId: input.legalEntityId });
    }
    catch (error) {
      if (HuvelaError.is(error, 'not_found') || HuvelaError.is(error, 'invalid_input')) throw refuse('invalid_input', 'unknown_purpose', ['purpose']);
      throw error;
    }
  }
  const means = input.means ?? 'acceptance';
  const givenBy = input.givenBy ?? 'subject';
  const guardianName = givenBy === 'guardian' ? text(input.guardian?.name) : null;
  const expiresOn = input.expiresOn ?? null;
  const today = governanceToday(ctx);
  const problem = consentProofProblem({
    means,
    hasAcceptance: Boolean(input.acceptanceId),
    hasEvidence: Boolean(input.evidenceDocumentId),
    hasTextVersion: Boolean(input.textVersionId),
    givenBy,
    guardianNamed: guardianName !== null,
    expiresOn,
  }, today);
  if (problem) throw refuse(problem.code, problem.rule, [problem.field]);
  const proof = await proofOf(ctx, input, means);

  const given = await ctx.tx.select({ id: consent.id, expiresOn: consent.expiresOn }).from(consent).where(and(
    eq(consent.organizationId, ctx.organization.id),
    eq(consent.personId, input.personId),
    eq(consent.legalEntityId, input.legalEntityId),
    eq(consent.purpose, purpose),
    isNull(consent.withdrawnAt),
    isNull(consent.expiredAt),
  ));
  for (const earlier of given) {
    // A consent past its expiry day whose work has not run yet ends now, so its renewal can be recorded.
    if (earlier.expiresOn !== null && earlier.expiresOn <= today) await expire(ctx, earlier.id);
    else throw refuse('domain_rule_violated', 'consent_already_given', ['purpose']);
  }
  const [row] = await ctx.tx.insert(consent).values({
    organizationId: ctx.organization.id,
    personId: input.personId,
    legalEntityId: input.legalEntityId,
    purpose,
    means,
    acceptanceId: proof.acceptanceId,
    evidenceDocumentId: proof.evidenceDocumentId,
    evidenceVersionId: proof.evidenceVersionId,
    textVersionId: proof.textVersionId,
    givenBy,
    guardianName,
    guardianRelation: guardianName === null ? null : text(input.guardian?.relation),
    givenAt: proof.givenAt,
    expiresOn,
    recordedAt: ctx.clock.now(),
    recordedBy: actorId(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'governance.consent.recorded',
    subject: { kind: consentKind, id: row!.id, legalEntityId: input.legalEntityId, personId: input.personId },
    changes: [{
      table: consent,
      id: row!.id,
      fields: [
        { column: consent.purpose, to: purpose },
        { column: consent.means, to: means },
        { column: consent.acceptanceId, to: proof.acceptanceId },
        { column: consent.evidenceDocumentId, to: proof.evidenceDocumentId },
        { column: consent.textVersionId, to: proof.textVersionId },
        { column: consent.givenBy, to: givenBy },
        { column: consent.expiresOn, to: expiresOn },
      ],
    }],
  });
  if (expiresOn !== null) {
    await schedule(ctx, consentExpiryWork, {
      subject: { kind: consentKind, id: row!.id },
      key: expiryKey(row!.id),
      due: { date: expiresOn, timeZone: TimeZone.utc },
      payload: { consentId: row!.id },
    });
  }
  return row!;
}

/**
 * Records a Person's consent to an optional purpose, proved by their Acceptance or by evidence a
 * member of staff recorded (`means: 'recorded_by_staff'`, `evidenceDocumentId`, `textVersionId`).
 */
export const recordConsent = defineCommand('governance.recordConsent', async (ctx, input: RecordConsentInput): Promise<ConsentView> => {
  await authorizePurpose(ctx, areaPurpose(input.purpose.trim()), { personId: input.personId, legalEntityId: input.legalEntityId }, false);
  const [view] = await views(ctx, [await insertConsent(ctx, input)]);
  return view!;
});

/** Withdraws a consent, with an optional reason, and tells the owning area. Send its `version` as the expected version. */
export const withdrawConsent = defineCommand('governance.withdrawConsent', async (ctx, input: { id: Id; reason?: string | null }): Promise<ConsentView> => {
  const [row] = await ctx.tx.select().from(consent)
    .where(and(eq(consent.organizationId, ctx.organization.id), eq(consent.id, input.id)))
    .for('update');
  if (!row) throw notFound('consent');
  await authorizePurpose(ctx, areaPurpose(row.purpose), { personId: row.personId, legalEntityId: row.legalEntityId }, true);
  ctx.expectVersion(row.version);
  if (row.withdrawnAt !== null) throw refuse('domain_rule_violated', 'consent_already_withdrawn');
  if (consentState(row, governanceToday(ctx)) === 'expired') throw refuse('domain_rule_violated', 'consent_expired');
  const [updated] = await ctx.tx.update(consent)
    .set({ withdrawnAt: ctx.clock.now(), withdrawnBy: actorId(ctx), withdrawalReason: text(input.reason), version: sql`${consent.version} + 1` })
    .where(eq(consent.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'governance.consent.withdrawn',
    subject: { kind: consentKind, id: row.id, legalEntityId: row.legalEntityId, personId: row.personId },
    reason: text(input.reason) ?? undefined,
    changes: [{ table: consent, id: row.id, fields: [consent.withdrawnAt] }],
  });
  await publish(ctx, consentWithdrawn, {
    subject: { kind: consentKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { consentId: row.id, purpose: row.purpose, owner: ownerOf(row.purpose), personId: row.personId, legalEntityId: row.legalEntityId },
  });
  if (row.expiresOn !== null) await cancel(ctx, consentExpiryWork, { key: expiryKey(row.id) });
  const [view] = await views(ctx, [updated!]);
  return view!;
});

/** The consents the viewer may see, given ones first, newest first; `personId` narrows them; `includeWithdrawn` adds the withdrawn and expired ones. */
export const listConsents = defineQuery('governance.listConsents', async (ctx, input: { personId?: Id | null; includeWithdrawn?: boolean | null }): Promise<ConsentView[]> => {
  requireView(ctx, REQUESTS_MANAGE);
  if (!ctx.can(PEOPLE_VIEW)) return [];
  const today = governanceToday(ctx);
  const rows = await readWithAccess<ConsentRow>(ctx, {
    capability: PEOPLE_VIEW,
    subjectKind: consentKind,
    subject: { person: consent.personId, legalEntity: consent.legalEntityId },
    tables: consent,
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(consent), ...select })
      .from(consent)
      .where(and(
        eq(consent.organizationId, ctx.organization.id),
        where,
        input.personId ? eq(consent.personId, input.personId) : undefined,
        input.includeWithdrawn ? undefined : and(isNull(consent.withdrawnAt), isNull(consent.expiredAt), or(isNull(consent.expiresOn), gt(consent.expiresOn, today))),
        registryHolds(CONSENTS_ACTIVITY) ? activeOnly(ctx, { activity: CONSENTS_ACTIVITY, person: consent.personId, legalEntity: consent.legalEntityId }) : undefined,
      ))
      .orderBy(sql`${consent.withdrawnAt} is not null or ${consent.expiredAt} is not null`, desc(consent.givenAt), desc(consent.id)) as unknown as Promise<ConsentRow[]>,
  });
  return views(ctx, rows as Projected[]);
});

/** The Acceptances a Person gave that may prove a consent, for the consent form. */
export const consentProofs = defineQuery('governance.consentProofs', async (ctx, input: { personId: Id }) => {
  requirePermission(ctx, REQUESTS_MANAGE);
  return { items: await acceptancesGivenBy(ctx, { personId: input.personId }) };
});
