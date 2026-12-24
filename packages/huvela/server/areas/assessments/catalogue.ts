/**
 * The catalogue of Assessment Instruments (ADR 0133).
 *
 * - `saveInstrument`: a new immutable version of an Organization's instrument (`organization`, with
 *   items and factors, or `external_result`, which only records results obtained elsewhere). Its items
 *   are published as a Questionnaire (`assessments.<code>`). `allowed_uses` is `development` and
 *   nothing else; there is no input for it. The shipped instrument is the reference defaults' and is
 *   not edited here.
 * - `makeAvailable`: offers the latest version once its rights cover application, a licence is in
 *   force and at least one locale is offered; opens the identified Collection whose Admissions are
 *   its Applications. `suspendInstrument` stops new offers and starts.
 * - `recordTranslationReview`: a review of one locale by two reviewers; until one exists the
 *   instrument is not offered in a translated locale.
 * - `recordClassification`: by a registered professional only, with a status the country's pack
 *   declares and the reference it asks for.
 * - Reads: `catalogue` (what the viewer may start, and why not), `instruments` (the administration
 *   list with each gate as a checklist).
 */
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { recordAuditEvent } from '../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import { type Id, newId } from '../../kernel/ids';
import { linkedPersonOf } from '../../kernel/access';
import { openCollection, publishQuestionnaire } from '../../kernel/questionnaire';
import { isDemoOrganization } from '../../kernel/seeding';
import type { LocalDate } from '../../kernel/time';
import { DEFAULT_RETAKE_MONTHS, DEFAULT_VALIDITY_MONTHS, retakeOpensOn } from './domain/lifecycle';
import { type GateRefusal, type GatesView, classificationRuleFor, gatesOf, offeredLocales, refusalFor, rightsRefusal } from './gates';
import {
  ASSESSMENTS_APPLY, ASSESSMENTS_MANAGE, ASSESSMENTS_USE, LOCALES, actorLabel, assessmentsToday, instrumentKind, notFound, refuse, requirePermission,
} from './kinds';
import { activeProfessionalOf } from './actors';
import {
  type AdministrationMode, type FeedbackRule, type InstrumentOrigin, type InstrumentState, type LocalizedText, type StoredConditions, type StoredDefinition,
  type StoredEvidence, type StoredFactor, type StoredLocale, type StoredRights, assessmentsApplication, assessmentsClassification, assessmentsInstrument,
  assessmentsInstrumentVersion, assessmentsResult, assessmentsTranslationReview,
} from './schema';
import {
  SHIPPED_CODE, SHIPPED_CONDITIONS, SHIPPED_CONSTRUCTS, SHIPPED_CREDIT, SHIPPED_DEFINITION, SHIPPED_DISCLAIMER, SHIPPED_EVIDENCE, SHIPPED_FACTORS, SHIPPED_LOCALES,
  SHIPPED_NAME, SHIPPED_PURPOSE, SHIPPED_RIGHTS,
} from './shipped';

export type InstrumentRow = typeof assessmentsInstrument.$inferSelect;
export type VersionRow = typeof assessmentsInstrumentVersion.$inferSelect;

const CODE = /^[a-z][a-z0-9_]{1,47}$/;

// ---------------------------------------------------------------------------------------------
// Rows

export async function findInstrument(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<InstrumentRow> {
  const query = ctx.tx.select().from(assessmentsInstrument)
    .where(and(eq(assessmentsInstrument.organizationId, ctx.organization.id), eq(assessmentsInstrument.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('assessment_instrument');
  return row;
}

export async function findVersion(ctx: OperationContext, id: Id): Promise<VersionRow> {
  const [row] = await ctx.tx.select().from(assessmentsInstrumentVersion)
    .where(and(eq(assessmentsInstrumentVersion.organizationId, ctx.organization.id), eq(assessmentsInstrumentVersion.id, id)));
  if (!row) throw notFound('assessment_instrument');
  return row;
}

/** The version on offer of an available instrument, or a typed refusal. */
export async function availableVersion(ctx: OperationContext, instrument: InstrumentRow): Promise<VersionRow> {
  if (instrument.state !== 'available' || instrument.availableVersionId === null) throw refuse('domain_rule_violated', 'instrument_not_available');
  return findVersion(ctx, instrument.availableVersionId);
}

/** The text of a locale, else English, else any. */
export const textIn = (value: LocalizedText, locale: string): string => value[locale] ?? value.en ?? Object.values(value)[0] ?? '';

// ---------------------------------------------------------------------------------------------
// Saving versions

export interface SaveInstrumentInput {
  readonly id?: Id | null;
  readonly code: string;
  readonly origin: Exclude<InstrumentOrigin, 'shipped'>;
  readonly name: LocalizedText;
  readonly purpose: LocalizedText;
  readonly constructs?: readonly LocalizedText[] | null;
  readonly credit?: LocalizedText | null;
  readonly rights: Omit<StoredRights, 'attestedBy'>;
  readonly evidence: StoredEvidence;
  readonly locales: readonly StoredLocale[];
  readonly conditions: StoredConditions;
  readonly feedback: FeedbackRule;
  readonly validityMonths?: number | null;
  readonly retakeMonths?: number | null;
  readonly definition?: StoredDefinition | null;
  readonly factors?: readonly StoredFactor[] | null;
  readonly disclaimer: LocalizedText;
}

interface VersionContent {
  readonly name: LocalizedText;
  readonly purpose: LocalizedText;
  readonly constructs: readonly LocalizedText[];
  readonly credit: LocalizedText;
  readonly rights: StoredRights;
  readonly evidence: StoredEvidence;
  readonly locales: readonly StoredLocale[];
  readonly conditions: StoredConditions;
  readonly feedback: FeedbackRule;
  readonly validityMonths: number;
  readonly retakeMonths: number;
  readonly definition: StoredDefinition | null;
  readonly factors: readonly StoredFactor[];
  readonly disclaimer: LocalizedText;
}

const nonEmpty = (text: LocalizedText | null | undefined): boolean => Object.values(text ?? {}).some(value => value.trim() !== '');

/** Refuses a version whose items, factors and locales do not hang together. */
function checkContent(origin: InstrumentOrigin, content: VersionContent): void {
  if (!nonEmpty(content.name)) throw refuse('invalid_input', 'required', ['name']);
  if (!nonEmpty(content.disclaimer)) throw refuse('invalid_input', 'disclaimer_required', ['disclaimer']);
  if (content.locales.length === 0) throw refuse('invalid_input', 'locales_required', ['locales']);
  const locales = content.locales.map(entry => entry.locale);
  if (new Set(locales).size !== locales.length) throw refuse('invalid_input', 'locale_twice', ['locales']);
  if (!Number.isInteger(content.conditions.minimumAge) || content.conditions.minimumAge < 18) throw refuse('invalid_input', 'minimum_age', ['conditions', 'minimumAge']);
  if (origin === 'external_result') {
    if (content.definition !== null || content.factors.length > 0) throw refuse('invalid_input', 'external_has_no_items', ['definition']);
    return;
  }
  const definition = content.definition;
  if (definition === null || definition.items.length === 0) throw refuse('invalid_input', 'items_required', ['definition']);
  if (definition.scaleLabels.length !== 5) throw refuse('invalid_input', 'five_point_scale', ['definition', 'scaleLabels']);
  const items = new Set(definition.items.map(item => item.id));
  if (items.size !== definition.items.length) throw refuse('invalid_input', 'item_twice', ['definition', 'items']);
  if (content.factors.length === 0) throw refuse('invalid_input', 'factors_required', ['factors']);
  const used = new Set<string>();
  content.factors.forEach((factor, index) => {
    if (factor.items.length === 0) throw refuse('invalid_input', 'factor_items_required', ['factors', index, 'items']);
    for (const { item } of factor.items) {
      if (!items.has(item) || used.has(item)) throw refuse('invalid_input', 'factor_item_unknown', ['factors', index, 'items']);
      used.add(item);
    }
  });
}

/** The Questionnaire the engine stores for an instrument's items: one five-point scale item each. */
function questionnaireOf(code: string, name: LocalizedText, definition: StoredDefinition) {
  const [low, , , , high] = definition.scaleLabels;
  return {
    key: `assessments.${code}`,
    title: name,
    description: definition.instructions,
    items: definition.items.map(item => ({
      id: item.id,
      type: 'scale' as const,
      text: item.text,
      scale: { min: 1, max: 5, ...(low ? { minLabel: low } : {}), ...(high ? { maxLabel: high } : {}) },
    })),
  };
}

/** Writes the next version of an instrument (the first when `instrument` is null) and returns both rows. */
async function writeVersion(ctx: CommandContext, input: {
  readonly instrument: InstrumentRow | null;
  readonly code: string;
  readonly origin: InstrumentOrigin;
  readonly content: VersionContent;
  readonly ids?: { readonly instrument?: Id; readonly version?: Id };
}): Promise<{ instrument: InstrumentRow; version: VersionRow }> {
  checkContent(input.origin, input.content);
  const organizationId = ctx.organization.id;
  let instrument = input.instrument;
  if (instrument === null) {
    const [taken] = await ctx.tx.select({ id: assessmentsInstrument.id }).from(assessmentsInstrument)
      .where(and(eq(assessmentsInstrument.organizationId, organizationId), eq(assessmentsInstrument.code, input.code)));
    if (taken) throw refuse('domain_rule_violated', 'code_taken', ['code']);
    const [inserted] = await ctx.tx.insert(assessmentsInstrument).values({
      id: input.ids?.instrument ?? newId(),
      organizationId,
      code: input.code,
      origin: input.origin,
      state: 'draft',
    }).returning();
    instrument = inserted!;
  }
  const [last] = await ctx.tx.select({ number: assessmentsInstrumentVersion.number }).from(assessmentsInstrumentVersion)
    .where(and(eq(assessmentsInstrumentVersion.organizationId, organizationId), eq(assessmentsInstrumentVersion.instrumentId, instrument!.id)))
    .orderBy(desc(assessmentsInstrumentVersion.number))
    .limit(1);
  const published = input.content.definition === null
    ? null
    : await publishQuestionnaire(ctx, { definition: questionnaireOf(instrument!.code, input.content.name, input.content.definition) });
  const [version] = await ctx.tx.insert(assessmentsInstrumentVersion).values({
    id: input.ids?.version ?? newId(),
    organizationId,
    instrumentId: instrument!.id,
    number: (last?.number ?? 0) + 1,
    ...input.content,
    allowedUses: ['development'],
    questionnaireVersionId: published?.versionId ?? null,
    savedAt: ctx.clock.now(),
    savedBy: actorLabel(ctx),
  }).returning();
  const [updated] = await ctx.tx.update(assessmentsInstrument)
    .set({ latestVersionId: version!.id, version: input.instrument === null ? instrument!.version : instrument!.version + 1 })
    .where(eq(assessmentsInstrument.id, instrument!.id))
    .returning();
  return { instrument: updated!, version: version! };
}

export interface InstrumentSaved {
  readonly id: Id;
  readonly versionId: Id;
  readonly number: number;
  readonly state: InstrumentState;
  readonly version: number;
}

/**
 * Saves the next version of an Organization's instrument (send the instrument's version last read
 * when it exists). A version is immutable; the instrument keeps offering its available version
 * until `makeAvailable` offers the new one.
 */
export const saveInstrument = defineCommand('assessments.saveInstrument', async (ctx, input: SaveInstrumentInput): Promise<InstrumentSaved> => {
  requirePermission(ctx, ASSESSMENTS_MANAGE);
  const code = input.code.trim();
  if (!CODE.test(code)) throw refuse('invalid_input', 'code_format', ['code']);
  if ((input.origin as string) === 'shipped') throw refuse('invalid_input', 'origin_shipped', ['origin']);
  const current = input.id ? await findInstrument(ctx, input.id, { lock: true }) : null;
  if (current) {
    ctx.expectVersion(current.version);
    if (current.origin === 'shipped') throw refuse('domain_rule_violated', 'shipped_read_only');
    if (current.origin !== input.origin || current.code !== code) throw refuse('invalid_input', 'identity_fixed', ['code']);
    if (current.state === 'retired') throw refuse('domain_rule_violated', 'instrument_retired');
  }
  const { instrument, version } = await writeVersion(ctx, {
    instrument: current,
    code,
    origin: input.origin,
    content: {
      name: input.name,
      purpose: input.purpose,
      constructs: input.constructs ?? [],
      credit: input.credit ?? {},
      rights: { ...input.rights, attestedBy: actorLabel(ctx) },
      evidence: input.evidence,
      locales: input.locales,
      conditions: input.conditions,
      feedback: input.feedback,
      validityMonths: input.validityMonths ?? DEFAULT_VALIDITY_MONTHS,
      retakeMonths: input.retakeMonths ?? DEFAULT_RETAKE_MONTHS,
      definition: input.origin === 'external_result' ? null : input.definition ?? null,
      factors: input.origin === 'external_result' ? [] : input.factors ?? [],
      disclaimer: input.disclaimer,
    },
  });
  await recordAuditEvent(ctx, {
    action: current ? 'assessments.instrument.revised' : 'assessments.instrument.created',
    subject: { kind: instrumentKind, id: instrument.id },
    changes: [{ table: assessmentsInstrumentVersion, id: version.id, fields: [assessmentsInstrumentVersion.name, assessmentsInstrumentVersion.definition] }],
  });
  return { id: instrument.id, versionId: version.id, number: version.number, state: instrument.state, version: instrument.version };
});

/**
 * The shipped instrument, inserted once into every Organization by the reference defaults: a draft
 * with every locale an unreviewed translation, so it is offered nowhere until a review is recorded
 * and an administrator makes it available.
 */
export async function insertShippedInstrument(ctx: CommandContext): Promise<void> {
  const [existing] = await ctx.tx.select({ id: assessmentsInstrument.id }).from(assessmentsInstrument)
    .where(and(eq(assessmentsInstrument.organizationId, ctx.organization.id), eq(assessmentsInstrument.code, SHIPPED_CODE)));
  if (existing) return;
  const { instrument, version } = await writeVersion(ctx, {
    instrument: null,
    code: SHIPPED_CODE,
    origin: 'shipped',
    content: {
      name: SHIPPED_NAME,
      purpose: SHIPPED_PURPOSE,
      constructs: SHIPPED_CONSTRUCTS,
      credit: SHIPPED_CREDIT,
      rights: SHIPPED_RIGHTS,
      evidence: SHIPPED_EVIDENCE,
      locales: SHIPPED_LOCALES,
      conditions: SHIPPED_CONDITIONS,
      feedback: 'optional',
      validityMonths: DEFAULT_VALIDITY_MONTHS,
      retakeMonths: DEFAULT_RETAKE_MONTHS,
      definition: SHIPPED_DEFINITION,
      factors: SHIPPED_FACTORS,
      disclaimer: SHIPPED_DISCLAIMER,
    },
  });
  await recordAuditEvent(ctx, {
    action: 'assessments.instrument.created',
    subject: { kind: instrumentKind, id: instrument.id },
    changes: [{ table: assessmentsInstrumentVersion, id: version.id, fields: [assessmentsInstrumentVersion.name, assessmentsInstrumentVersion.definition] }],
  });
}

// ---------------------------------------------------------------------------------------------
// States

/**
 * Offers the latest version of an instrument: its rights cover application and any licence is in
 * force, and, for an instrument with items, at least one locale is offered. Opens the identified
 * Collection its Applications are Admissions of (Data Class `performance`). Send the version last read.
 */
export const makeAvailable = defineCommand('assessments.makeAvailable', async (ctx, input: { id: Id }): Promise<InstrumentSaved> => {
  requirePermission(ctx, ASSESSMENTS_MANAGE);
  const instrument = await findInstrument(ctx, input.id, { lock: true });
  ctx.expectVersion(instrument.version);
  if (instrument.state === 'retired') throw refuse('domain_rule_violated', 'instrument_retired');
  if (instrument.state === 'available' && instrument.availableVersionId === instrument.latestVersionId) throw refuse('domain_rule_violated', 'already_available');
  const version = await findVersion(ctx, instrument.latestVersionId!);
  const rights = rightsRefusal(version, assessmentsToday(ctx));
  if (rights) throw refuse('domain_rule_violated', rights);
  let collectionId: Id | null = instrument.availableVersionId === version.id ? instrument.collectionId : null;
  if (version.questionnaireVersionId !== null) {
    if ((await offeredLocales(ctx, version)).length === 0) throw refuse('domain_rule_violated', 'no_locale_offered');
    if (collectionId === null) {
      collectionId = (await openCollection(ctx, { versionId: version.questionnaireVersionId, identityMode: 'identified', dataClass: 'performance' })).id;
    }
  }
  const [updated] = await ctx.tx.update(assessmentsInstrument)
    .set({ state: 'available', availableVersionId: version.id, collectionId, version: instrument.version + 1 })
    .where(eq(assessmentsInstrument.id, instrument.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'assessments.instrument.made_available',
    subject: { kind: instrumentKind, id: instrument.id },
    changes: [{ table: assessmentsInstrument, id: instrument.id, fields: [{ column: assessmentsInstrument.state, from: instrument.state, to: 'available' }] }],
  });
  return { id: updated!.id, versionId: version.id, number: version.number, state: updated!.state, version: updated!.version };
});

/** Stops new offers and starts of an available instrument; Applications already accepted may finish. */
export const suspendInstrument = defineCommand('assessments.suspendInstrument', async (ctx, input: { id: Id; reason: string }): Promise<InstrumentSaved> => {
  requirePermission(ctx, ASSESSMENTS_MANAGE);
  const reason = input.reason?.trim() ?? '';
  if (reason === '') throw refuse('invalid_input', 'reason_required', ['reason']);
  const instrument = await findInstrument(ctx, input.id, { lock: true });
  ctx.expectVersion(instrument.version);
  if (instrument.state !== 'available') throw refuse('domain_rule_violated', 'instrument_not_available');
  const [updated] = await ctx.tx.update(assessmentsInstrument)
    .set({ state: 'suspended', version: instrument.version + 1 })
    .where(eq(assessmentsInstrument.id, instrument.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'assessments.instrument.suspended',
    subject: { kind: instrumentKind, id: instrument.id },
    reason,
    changes: [{ table: assessmentsInstrument, id: instrument.id, fields: [{ column: assessmentsInstrument.state, from: 'available', to: 'suspended' }] }],
  });
  return { id: updated!.id, versionId: updated!.availableVersionId!, number: 0, state: updated!.state, version: updated!.version };
});

// ---------------------------------------------------------------------------------------------
// Translation reviews and classifications

export interface TranslationReviewInput {
  readonly instrumentId: Id;
  readonly locale: string;
  /** The two reviewers (forward and back translation), by name. */
  readonly reviewers: readonly string[];
  readonly reviewedOn: LocalDate;
  /** A fictional review of the demo story; refused outside a demo Organization. */
  readonly demo?: boolean;
}

/** Records the review of one locale of the instrument's latest version; the locale is then offered. */
export const recordTranslationReview = defineCommand('assessments.recordTranslationReview', async (ctx, input: TranslationReviewInput): Promise<{ readonly instrumentId: Id; readonly locale: string }> => {
  requirePermission(ctx, ASSESSMENTS_MANAGE);
  const instrument = await findInstrument(ctx, input.instrumentId);
  const version = await findVersion(ctx, instrument.latestVersionId!);
  const locale = input.locale.trim().toLowerCase();
  const entry = version.locales.find(item => item.locale === locale);
  if (!entry) throw refuse('invalid_input', 'locale_unknown', ['locale']);
  if (entry.status === 'source') throw refuse('domain_rule_violated', 'source_needs_no_review', ['locale']);
  const reviewers = input.reviewers.map(name => name.trim()).filter(name => name !== '');
  if (reviewers.length !== 2 || reviewers[0]!.toLowerCase() === reviewers[1]!.toLowerCase()) throw refuse('invalid_input', 'two_reviewers', ['reviewers']);
  if (input.reviewedOn > assessmentsToday(ctx)) throw refuse('invalid_input', 'date_in_future', ['reviewedOn']);
  const demo = input.demo === true;
  if (demo && !(await isDemoOrganization(ctx))) throw refuse('invalid_input', 'demo_only', ['demo']);
  const id = newId();
  await ctx.tx.insert(assessmentsTranslationReview).values({
    id,
    organizationId: ctx.organization.id,
    instrumentVersionId: version.id,
    locale,
    reviewers,
    reviewedOn: input.reviewedOn,
    demo,
    recordedAt: ctx.clock.now(),
    recordedBy: actorLabel(ctx),
  });
  await recordAuditEvent(ctx, {
    action: 'assessments.translation.reviewed',
    subject: { kind: instrumentKind, id: instrument.id },
    changes: [{ table: assessmentsTranslationReview, id, fields: [{ column: assessmentsTranslationReview.locale, to: locale }, assessmentsTranslationReview.reviewers] }],
  });
  return { instrumentId: instrument.id, locale };
});

export interface ClassificationInput {
  readonly instrumentId: Id;
  /** ISO 3166-1 alpha-2 (`BR`). */
  readonly country: string;
  readonly status: string;
  readonly reference?: string | null;
  readonly authorisedModes?: readonly AdministrationMode[] | null;
  readonly demo?: boolean;
}

/**
 * Records an instrument's classification in a country, by a registered professional (the actor's
 * linked Person, active, holding `huvela.assessments.apply`), with a status the country's pack
 * declares and the reference it asks for. A country whose pack asks for none refuses it.
 */
export const recordClassification = defineCommand('assessments.recordClassification', async (ctx, input: ClassificationInput): Promise<{ readonly instrumentId: Id; readonly country: string; readonly status: string }> => {
  requirePermission(ctx, ASSESSMENTS_APPLY);
  const professional = await activeProfessionalOf(ctx);
  if (!professional) throw refuse('no_access', 'professional_only');
  const instrument = await findInstrument(ctx, input.instrumentId);
  const country = input.country.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw refuse('invalid_input', 'country_format', ['country']);
  const rule = classificationRuleFor(country, assessmentsToday(ctx));
  if (rule === null) throw refuse('domain_rule_violated', 'classification_not_asked', ['country']);
  if (!rule.statuses.includes(input.status)) throw refuse('invalid_input', 'classification_status', ['status']);
  const reference = input.reference?.trim() || null;
  if (rule.referenceRequired.includes(input.status) && reference === null) throw refuse('invalid_input', 'reference_required', ['reference']);
  const demo = input.demo === true;
  if (demo && !(await isDemoOrganization(ctx))) throw refuse('invalid_input', 'demo_only', ['demo']);
  const id = newId();
  await ctx.tx.insert(assessmentsClassification).values({
    id,
    organizationId: ctx.organization.id,
    instrumentId: instrument.id,
    country,
    status: input.status,
    reference,
    authorisedModes: [...(input.authorisedModes ?? [])],
    professionalId: professional.id,
    recordedOn: assessmentsToday(ctx),
    demo,
    recordedAt: ctx.clock.now(),
    recordedBy: actorLabel(ctx),
  });
  await recordAuditEvent(ctx, {
    action: 'assessments.instrument.classified',
    subject: { kind: instrumentKind, id: instrument.id },
    changes: [{
      table: assessmentsClassification,
      id,
      fields: [{ column: assessmentsClassification.country, to: country }, { column: assessmentsClassification.status, to: input.status }],
    }],
  });
  return { instrumentId: instrument.id, country, status: input.status };
});

// ---------------------------------------------------------------------------------------------
// Reads

export interface CatalogueEntry {
  readonly instrumentId: Id;
  readonly name: LocalizedText;
  readonly purpose: LocalizedText;
  readonly credit: LocalizedText;
  readonly minutes: number;
  readonly mode: AdministrationMode;
  readonly feedback: FeedbackRule;
  /** The locales the viewer may answer in. */
  readonly locales: readonly string[];
  /** Why the viewer cannot start it now; none when they can. */
  readonly refusal: GateRefusal | 'supervised' | 'retake_too_soon' | 'application_open' | null;
  /** The first day a re-take may start, when that is the refusal. */
  readonly retakeOpensOn: LocalDate | null;
  /** An Application of the viewer's that is offered or under way. */
  readonly openApplicationId: Id | null;
}

const OPEN_STATES = ['offered', 'accepted', 'in_progress'] as const;

/**
 * What the viewer may take: every available instrument with items and an offered locale, with the
 * reason when they cannot start it now (a gate of their country, a supervised instrument, the
 * re-take interval, an Application already open).
 */
export const catalogue = defineQuery('assessments.catalogue', async (ctx, _input: Record<string, never>): Promise<CatalogueEntry[]> => {
  requirePermission(ctx, ASSESSMENTS_USE);
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return [];
  const today = assessmentsToday(ctx);
  const instruments = await ctx.tx.select().from(assessmentsInstrument)
    .where(and(
      eq(assessmentsInstrument.organizationId, ctx.organization.id),
      eq(assessmentsInstrument.state, 'available'),
      ne(assessmentsInstrument.origin, 'external_result'),
    ))
    .orderBy(asc(assessmentsInstrument.code));
  const entries: CatalogueEntry[] = [];
  for (const instrument of instruments) {
    const version = await findVersion(ctx, instrument.availableVersionId!);
    const locales = await offeredLocales(ctx, version);
    if (locales.length === 0) continue;
    const mine = await ctx.tx.select({ id: assessmentsApplication.id, state: assessmentsApplication.state, expiresOn: assessmentsApplication.expiresOn })
      .from(assessmentsApplication)
      .where(and(
        eq(assessmentsApplication.organizationId, ctx.organization.id),
        eq(assessmentsApplication.personId, personId),
        eq(assessmentsApplication.instrumentId, instrument.id),
        inArray(assessmentsApplication.state, [...OPEN_STATES]),
      ));
    const open = mine.find(row => row.state !== 'offered' || row.expiresOn === null || row.expiresOn > today) ?? null;
    const [last] = await ctx.tx.select({ completedOn: assessmentsResult.completedOn }).from(assessmentsResult)
      .where(and(
        eq(assessmentsResult.organizationId, ctx.organization.id),
        eq(assessmentsResult.personId, personId),
        eq(assessmentsResult.instrumentId, instrument.id),
        eq(assessmentsResult.origin, 'computed'),
      ))
      .orderBy(desc(assessmentsResult.completedOn))
      .limit(1);
    const opensOn = last ? retakeOpensOn(last.completedOn, version.retakeMonths) : null;
    let refusal: CatalogueEntry['refusal'] = await refusalFor(ctx, { instrumentId: instrument.id, version, personId, locale: null, professionalId: null, today });
    if (refusal === null && version.conditions.mode === 'supervised') refusal = 'supervised';
    if (refusal === null && open) refusal = 'application_open';
    if (refusal === null && opensOn !== null && today < opensOn) refusal = 'retake_too_soon';
    entries.push({
      instrumentId: instrument.id,
      name: version.name,
      purpose: version.purpose,
      credit: version.credit,
      minutes: version.conditions.minutes,
      mode: version.conditions.mode,
      feedback: version.feedback,
      locales: [...LOCALES.filter(locale => locales.includes(locale)), ...locales.filter(locale => !(LOCALES as readonly string[]).includes(locale))],
      refusal,
      retakeOpensOn: refusal === 'retake_too_soon' ? opensOn : null,
      openApplicationId: open?.id ?? null,
    });
  }
  return entries;
});

export interface InstrumentView {
  readonly id: Id;
  readonly code: string;
  readonly origin: InstrumentOrigin;
  readonly state: InstrumentState;
  readonly version: number;
  readonly latest: {
    readonly id: Id;
    readonly number: number;
    readonly name: LocalizedText;
    readonly purpose: LocalizedText;
    readonly credit: LocalizedText;
    readonly locales: readonly StoredLocale[];
    readonly conditions: StoredConditions;
    readonly feedback: FeedbackRule;
    readonly validityMonths: number;
    readonly retakeMonths: number;
    readonly allowedUses: readonly string[];
    readonly items: number;
    readonly factors: readonly { readonly code: string; readonly name: LocalizedText }[];
    readonly rights: StoredRights;
  };
  readonly availableNumber: number | null;
  readonly gates: GatesView;
}

/**
 * The administration list: every instrument with its latest version and each gate as a checklist,
 * for an administrator and for a professional, who records classifications.
 */
export const instruments = defineQuery('assessments.instruments', async (ctx, _input: Record<string, never>): Promise<InstrumentView[]> => {
  if (!ctx.can(ASSESSMENTS_APPLY)) requirePermission(ctx, ASSESSMENTS_MANAGE);
  const today = assessmentsToday(ctx);
  const rows = await ctx.tx.select().from(assessmentsInstrument)
    .where(eq(assessmentsInstrument.organizationId, ctx.organization.id))
    .orderBy(asc(assessmentsInstrument.code));
  const views: InstrumentView[] = [];
  for (const row of rows) {
    if (row.latestVersionId === null) continue;
    const latest = await findVersion(ctx, row.latestVersionId);
    const available = row.availableVersionId ? await findVersion(ctx, row.availableVersionId) : null;
    views.push({
      id: row.id,
      code: row.code,
      origin: row.origin,
      state: row.state,
      version: row.version,
      latest: {
        id: latest.id,
        number: latest.number,
        name: latest.name,
        purpose: latest.purpose,
        credit: latest.credit,
        locales: latest.locales,
        conditions: latest.conditions,
        feedback: latest.feedback,
        validityMonths: latest.validityMonths,
        retakeMonths: latest.retakeMonths,
        allowedUses: latest.allowedUses,
        items: latest.definition?.items.length ?? 0,
        factors: latest.factors.map(factor => ({ code: factor.code, name: factor.name })),
        rights: latest.rights,
      },
      availableNumber: available?.number ?? null,
      gates: await gatesOf(ctx, row.id, latest, today),
    });
  }
  return views;
});
