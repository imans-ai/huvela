/**
 * Recorders (ADR 0040): the built-in Recorder a punch lands on, found or created inside the
 * punching command, and the specialist's list.
 *
 * - `builtinRecorderFor(ctx, { legalEntityId, establishmentId, on })` (internal to the area): the
 *   open built-in Recorder of the pack's scope, created on first use with the classification the
 *   pack gives a new one. In Brazil that is `managerial`: nothing in the product claims a
 *   registered REP-P while no Program Registration is complete, and the project ships none.
 * - `recorderPolicy(ctx, { legalEntityId, on })`: the pack's answers with the core defaults when the
 *   pack has no `timeclock.recorder` implementation (the `generic` pack).
 * - `recorders(ctx, {})`: every Recorder of the Organization with its classification label and
 *   chain head, for `/huvela/time/recorders` (Host Permission `huvela.timeclock.manage`; a Recorder is
 *   not personal data).
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { capability, portFor } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { type Instant, type LocalDate, TimeZone, today } from '../../../kernel/time';
import { JOURNAL_GENESIS } from '../journal/domain/chain';
import { recorderKind } from './kinds';
import {
  type RecorderBackingCandidate, type RecorderClassificationInfo, type RecorderPort, recorderBackingCandidates, recorderBackingSource, recorderPort,
} from './ports';
import { type ExternalIdentity, type RecorderBackingRef, type RecorderKind, type RecorderState, timeclockRecorder } from './schema';

export type RecorderRow = typeof timeclockRecorder.$inferSelect;

/** The pack's answers for one Legal Entity on a date, or the core defaults. */
export interface RecorderPolicy {
  readonly pack: string;
  readonly scope: 'establishment' | 'legal_entity';
  readonly classifications: readonly RecorderClassificationInfo[];
  readonly precisionSeconds: number;
  /** The classification a new built-in Recorder gets; `null` when the pack classifies none. */
  newBuiltinClassification: () => string | null;
  /** The pack's reader and writer of external Recorders' raw files; `null` when the pack reads none. */
  readonly files: Pick<RecorderPort, 'fileLayouts' | 'parseFile' | 'serialiseFile' | 'sameEmployer'> | null;
}

/** The pack's Recorder answers for a Legal Entity on a date; the core defaults under a pack without the port. */
export async function recorderPolicy(ctx: OperationContext, input: { legalEntityId: Id; on: LocalDate }): Promise<RecorderPolicy> {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const holder = { country: entity.country };
  if (capability(holder, recorderPort, input.on).level === 'unsupported') {
    return { pack: entity.pack, scope: 'legal_entity', classifications: [], precisionSeconds: 1, newBuiltinClassification: () => null, files: null };
  }
  const port: RecorderPort = portFor(holder, recorderPort, input.on);
  return {
    pack: entity.pack,
    scope: port.builtinScope(input.on),
    classifications: port.classifications(input.on),
    precisionSeconds: port.precisionSeconds(input.on),
    // No Program Registration is ever complete in this repository (ADR 0040).
    newBuiltinClassification: () => port.builtinClassification({ on: input.on, registrationComplete: false }),
    files: port,
  };
}

/** The label and formality of a classification code under a policy (`null` code: no classification). */
export function classificationInfo(policy: RecorderPolicy, code: string | null): RecorderClassificationInfo | null {
  if (code === null) return null;
  return policy.classifications.find(item => item.code === code) ?? null;
}

/**
 * The open built-in Recorder that serves a place, created on first use inside the caller's command
 * (with its own audit event). The pack decides whether it serves the Establishment or the Legal
 * Entity; a punch whose Establishment is unknown lands on the Legal Entity's.
 */
export async function builtinRecorderFor(ctx: CommandContext, input: { legalEntityId: Id; establishmentId: Id | null; on: LocalDate; contingencyFor?: Id }): Promise<RecorderRow> {
  const policy = await recorderPolicy(ctx, { legalEntityId: input.legalEntityId, on: input.on });
  const establishmentId = policy.scope === 'establishment' ? input.establishmentId : null;
  const scopeKey = input.contingencyFor ? `contingency:${input.contingencyFor}` : establishmentId ? `establishment:${establishmentId}` : `legal_entity:${input.legalEntityId}`;
  const found = await findByScope(ctx, scopeKey);
  if (found) return found;

  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const name = establishmentId
    ? (await getEstablishment(ctx, { id: establishmentId, on: input.on })).attributes?.name ?? entity.displayName
    : entity.displayName;
  const classification = policy.newBuiltinClassification();
  const now = ctx.clock.now();
  const [created] = await ctx.tx.insert(timeclockRecorder).values({
    organizationId: ctx.organization.id,
    legalEntityId: input.legalEntityId,
    establishmentId,
    kind: 'builtin',
    name,
    state: 'active',
    classification,
    classifiedSince: classification === null ? null : now,
    externalIdentity: null,
    registrationId: null,
    scopeKey,
    lastSequence: 0,
    lastHash: JOURNAL_GENESIS,
    highWaterMark: 0,
  }).onConflictDoNothing().returning();
  if (!created) {
    const raced = await findByScope(ctx, scopeKey);
    if (raced) return raced;
    throw new TypeError('timeclock: the built-in Recorder was neither created nor found');
  }
  await recordAuditEvent(ctx, {
    action: 'timeclock.recorder.created',
    subject: { kind: recorderKind, id: created.id, legalEntityId: input.legalEntityId },
    changes: [{ table: timeclockRecorder, id: created.id, fields: [timeclockRecorder.kind, timeclockRecorder.classification, timeclockRecorder.establishmentId] }],
  });
  return created;
}

async function findByScope(ctx: OperationContext, scopeKey: string): Promise<RecorderRow | null> {
  const [row] = await ctx.tx.select().from(timeclockRecorder)
    .where(and(eq(timeclockRecorder.organizationId, ctx.organization.id), eq(timeclockRecorder.scopeKey, scopeKey)));
  return row ?? null;
}

/** A Recorder by id, or `not_found`. */
export async function findRecorder(ctx: OperationContext, id: Id): Promise<RecorderRow> {
  const [row] = await ctx.tx.select().from(timeclockRecorder)
    .where(and(eq(timeclockRecorder.organizationId, ctx.organization.id), eq(timeclockRecorder.id, id)));
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'timeclock_recorder' }, message: 'timeclock: no such Recorder' });
  return row;
}

/** The Recorder as screens show it: its classification label, never a claim it does not hold. */
export interface RecorderView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly establishmentId: Id | null;
  readonly name: string;
  readonly kind: RecorderKind;
  readonly state: RecorderState;
  readonly classification: { readonly code: string; readonly labelKey: string; readonly formal: boolean; readonly receiptNoticeKey: string } | null;
  /** The pack's precision for files, in seconds. */
  readonly precisionSeconds: number;
  /** Who made an external Recorder; `null` for a built-in one. */
  readonly externalIdentity: ExternalIdentity | null;
  /** The collective agreement clause that backs a `rep_a`; `null` otherwise. */
  readonly backing: RecorderBackingRef | null;
  readonly lastSequence: number;
  readonly lastRecordedAt: Instant | null;
  readonly version: number;
}

/** The view of one Recorder row, with its pack's labels on the date. */
export async function recorderView(ctx: OperationContext, row: RecorderRow, on: LocalDate): Promise<RecorderView> {
  const policy = await recorderPolicy(ctx, { legalEntityId: row.legalEntityId, on });
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const info = classificationInfo(policy, row.classification);
  return {
    id: row.id,
    legalEntityId: row.legalEntityId,
    legalEntityName: entity.displayName,
    establishmentId: row.establishmentId,
    name: row.name,
    kind: row.kind,
    state: row.state,
    classification: row.classification === null
      ? null
      : {
          code: row.classification,
          labelKey: info?.labelKey ?? 'huvela.timeclock.recorders.unknown_classification',
          // A suspended claim never reads as formal.
          formal: (info?.formal ?? false) && row.state === 'active',
          receiptNoticeKey: info?.receiptNoticeKey ?? 'huvela.timeclock.journal.receipt.not_statutory',
        },
    precisionSeconds: policy.precisionSeconds,
    externalIdentity: row.externalIdentity,
    backing: row.backing,
    lastSequence: row.lastSequence,
    lastRecordedAt: row.lastRecordedAt,
    version: row.version,
  };
}

/** Every Recorder of the Organization, by Legal Entity and name. */
export const recorders = defineQuery('timeclock.recorders', async (ctx, _input: Record<string, never>): Promise<{ readonly items: readonly RecorderView[] }> => {
  const rows = await ctx.tx.select().from(timeclockRecorder)
    .where(eq(timeclockRecorder.organizationId, ctx.organization.id))
    .orderBy(asc(timeclockRecorder.legalEntityId), asc(timeclockRecorder.name), asc(timeclockRecorder.id));
  const on = today(ctx.clock, TimeZone.utc);
  const items: RecorderView[] = [];
  for (const row of rows) items.push(await recorderView(ctx, row, on));
  return { items };
});

/** What the form that adds an external Recorder offers for a Legal Entity (and Establishment). */
export interface RecorderOptions {
  /** The pack's classifications; empty under a pack that classifies none. */
  readonly classifications: readonly RecorderClassificationInfo[];
  /** The collective agreement clauses a `rep_a` may name here. */
  readonly agreementClauses: readonly RecorderBackingCandidate[];
  /** Whether the pack reads raw files of external Recorders. */
  readonly readsFiles: boolean;
}

/** The choices of the form that adds an external Recorder. Host Permission `huvela.timeclock.manage` (the route's). */
export const recorderOptions = defineQuery('timeclock.recorderOptions', async (ctx, input: { legalEntityId: Id; establishmentId?: Id | null }): Promise<RecorderOptions> => {
  const on = today(ctx.clock, TimeZone.utc);
  const policy = await recorderPolicy(ctx, { legalEntityId: input.legalEntityId, on });
  const candidates = recorderBackingCandidates();
  const offersAgreements = policy.classifications.some(item => item.backing === 'collective_agreement');
  return {
    classifications: policy.classifications,
    agreementClauses: offersAgreements && candidates !== null
      ? await candidates(ctx, { legalEntityId: input.legalEntityId, establishmentId: input.establishmentId ?? null, on })
      : [],
    readsFiles: policy.files !== null,
  };
});

const ERRORS = 'huvela.timeclock.recorders.errors';

function refuse(rule: string, field: string | null = null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `${ERRORS}.${rule}`;
  return new HuvelaError('domain_rule_violated', {
    i18nKey,
    params,
    message: `timeclock recorder: ${rule}`,
    details: field ? { rule, issues: [{ path: [field], code: rule, message: i18nKey }] } : { rule },
  });
}

export interface SaveRecorderInput {
  /** Leave out to add an external Recorder; give to rename or re-describe one (send `If-Match`). */
  readonly id?: Id;
  /** Required when adding. */
  readonly legalEntityId?: Id;
  readonly establishmentId?: Id | null;
  /** Required when adding: a built-in Recorder is created by the first punch it records, never by hand. */
  readonly kind?: Exclude<RecorderKind, 'builtin'>;
  readonly name: string;
  /** The pack's classification code; only when adding. Left out under a pack that classifies none. */
  readonly classification?: string | null;
  readonly externalIdentity?: ExternalIdentity | null;
  /** Only when adding a Recorder whose classification needs a collective agreement (a `rep_a`): the clause that authorises it. */
  readonly backing?: { readonly agreementId: Id; readonly clauseId: Id } | null;
}

const text = (value: string | null | undefined) => (value ?? '').trim();

function identityOf(value: ExternalIdentity | null | undefined): ExternalIdentity | null {
  if (!value) return null;
  const clean = (item: string | null) => text(item) || null;
  const identity = { maker: clean(value.maker), model: clean(value.model), serial: clean(value.serial), program: clean(value.program) };
  return Object.values(identity).every(item => item === null) ? null : identity;
}

/**
 * Adds an external Recorder (a clock or a program whose marks are imported later) or renames a
 * Recorder. A Recorder's classification and kind never change: a punch keeps its Recorder forever
 * and turning a formal claim on creates a new one (ADR 0040). The pack decides which
 * classifications exist; one that needs backing is given only when the backing is confirmed (a
 * `rep_a` names its collective agreement clause; a `rep_p` is always refused, since no Program
 * Registration ships). Host Permission `huvela.timeclock.manage` (the route's).
 */
export const saveRecorder = defineCommand('timeclock.saveRecorder', async (ctx, input: SaveRecorderInput): Promise<RecorderView> => {
  const name = text(input.name);
  if (name === '' || name.length > 120) {
    throw new HuvelaError('invalid_input', {
      i18nKey: `${ERRORS}.name_required`,
      message: 'timeclock recorder: a name of 1 to 120 characters is required',
      details: { rule: 'name_required', issues: [{ path: ['name'], code: 'name_required', message: `${ERRORS}.name_required` }] },
    });
  }
  const on = today(ctx.clock, TimeZone.utc);
  if (input.id) {
    const row = await findRecorder(ctx, input.id);
    ctx.expectVersion(row.version);
    if (row.state === 'closed') throw refuse('recorder_closed');
    const identity = row.kind === 'builtin' ? null : identityOf(input.externalIdentity ?? row.externalIdentity);
    const [updated] = await ctx.tx.update(timeclockRecorder)
      .set({ name, externalIdentity: identity, version: sql`${timeclockRecorder.version} + 1` })
      .where(and(eq(timeclockRecorder.organizationId, ctx.organization.id), eq(timeclockRecorder.id, row.id)))
      .returning();
    await recordAuditEvent(ctx, {
      action: 'timeclock.recorder.changed',
      subject: { kind: recorderKind, id: row.id, legalEntityId: row.legalEntityId },
      changes: [{ table: timeclockRecorder, id: row.id, fields: [{ column: timeclockRecorder.name, from: row.name, to: name }, timeclockRecorder.externalIdentity] }],
    });
    return recorderView(ctx, updated!, on);
  }
  if (!input.legalEntityId) throw refuse('legal_entity_required', 'legalEntityId');
  if (input.kind !== 'external_device' && input.kind !== 'external_program') throw refuse('kind_required', 'kind');
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  if (input.establishmentId) {
    const establishment = await getEstablishment(ctx, { id: input.establishmentId, on });
    if (establishment.legalEntityId !== entity.id) throw refuse('establishment_of_another_legal_entity', 'establishmentId');
  }
  const policy = await recorderPolicy(ctx, { legalEntityId: entity.id, on });
  const classification = text(input.classification) || null;
  let backing: RecorderBackingRef | null = null;
  if (policy.classifications.length === 0) {
    if (classification !== null) throw refuse('no_classification_here', 'classification');
  }
  else {
    const info = classificationInfo(policy, classification);
    if (info === null) throw refuse('classification_required', 'classification');
    if (info.needsBacking) backing = await confirmBacking(ctx, { info, legalEntityId: entity.id, establishmentId: input.establishmentId ?? null, on, given: input.backing ?? null });
  }
  const now = ctx.clock.now();
  const [created] = await ctx.tx.insert(timeclockRecorder).values({
    id: newId(),
    organizationId: ctx.organization.id,
    legalEntityId: entity.id,
    establishmentId: input.establishmentId ?? null,
    kind: input.kind,
    name,
    state: 'active',
    classification,
    classifiedSince: classification === null ? null : now,
    externalIdentity: identityOf(input.externalIdentity),
    registrationId: null,
    backing,
    scopeKey: null,
    lastSequence: 0,
    lastHash: JOURNAL_GENESIS,
    highWaterMark: 0,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'timeclock.recorder.created',
    subject: { kind: recorderKind, id: created!.id, legalEntityId: entity.id },
    changes: [{ table: timeclockRecorder, id: created!.id, fields: [timeclockRecorder.kind, timeclockRecorder.classification, timeclockRecorder.establishmentId] }],
  });
  return recorderView(ctx, created!, on);
});

/**
 * The backing of a classification that needs one, confirmed: a `rep_a` names the collective
 * agreement clause that authorises it, which the registered source (composition, over the `rules`
 * kernel) confirms is approved and in force for the Recorder's place. A `rep_p` needs a complete
 * Program Registration, which the repository never ships (ADR 0040), so it is always refused.
 */
async function confirmBacking(ctx: CommandContext, input: {
  info: RecorderClassificationInfo;
  legalEntityId: Id;
  establishmentId: Id | null;
  on: LocalDate;
  given: { readonly agreementId: Id; readonly clauseId: Id } | null;
}): Promise<RecorderBackingRef> {
  const source = recorderBackingSource();
  if (input.info.backing !== 'collective_agreement' || source === null) throw refuse('classification_needs_backing', 'classification');
  if (input.given === null) throw refuse('backing_required', 'backing');
  const answer = await source(ctx, { legalEntityId: input.legalEntityId, establishmentId: input.establishmentId, agreementId: input.given.agreementId, clauseId: input.given.clauseId, on: input.on });
  if (!answer.confirmed) throw refuse('backing_not_confirmed', 'backing', { reason: answer.reason });
  return { kind: 'collective_agreement', agreementId: input.given.agreementId, clauseId: input.given.clauseId, reference: answer.reference };
}

/**
 * Closes a Recorder: it records nothing more and its chain stays as it is. A built-in Recorder's
 * place is freed, so the next punch of that Establishment (or Legal Entity) creates a new Recorder
 * with its own sequence, which is how a formal claim is switched on (ADR 0040).
 */
export const closeRecorder = defineCommand('timeclock.closeRecorder', async (ctx, input: { recorderId: Id; reason?: string | null }): Promise<RecorderView> => {
  const row = await findRecorder(ctx, input.recorderId);
  ctx.expectVersion(row.version);
  if (row.state === 'closed') throw refuse('recorder_closed');
  const [updated] = await ctx.tx.update(timeclockRecorder)
    .set({ state: 'closed', scopeKey: null, version: sql`${timeclockRecorder.version} + 1` })
    .where(and(eq(timeclockRecorder.organizationId, ctx.organization.id), eq(timeclockRecorder.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'timeclock.recorder.closed',
    subject: { kind: recorderKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table: timeclockRecorder, id: row.id, fields: [{ column: timeclockRecorder.state, from: row.state, to: 'closed' }] }],
    ...(text(input.reason) ? { reason: text(input.reason) } : {}),
  });
  return recorderView(ctx, updated!, today(ctx.clock, TimeZone.utc));
});
