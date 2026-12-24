/**
 * Collections and admissions (ADR 0009). A collection runs one version in an identity mode with a
 * minimum group size, the group dimensions its Respondents are admitted with and the Data Class the
 * opening area declares for its answers and participation; an admission lets one Respondent answer
 * it once, about no subject or about one subject (`about.ts`). An identified collection may also
 * declare the Host Permission under which staff record an answer on behalf of a Respondent who
 * cannot sign in (`submitOnBehalf`).
 *
 * An anonymous collection declares its protocol (ADR 0171): `survey`, with a frozen Release Plan
 * (`domain/plan.ts`) and one Release at close (`release.ts`), or `rater_group`. Its minimum group
 * size is the larger of its family's Organization minimum at opening (`minimums.ts`) and the one
 * the area asks for; it never goes below 3.
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { type DataClass, isDataClass } from '../../db/schema/columns';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type OperationContext, defineCommand } from '../http';
import type { Id } from '../ids';
import { type About, aboutColumns, aboutOf, parseAbout } from './about';
import { IDENTIFYING_ITEM_TYPES, type QuestionnaireDefinition } from './domain/definition';
import { type DimensionInput, type ReleasePlan, type ReleasePlanInput, fitsVocabulary, parseReleasePlan, refuseSurveyItems } from './domain/plan';
import { admissionKind, collectionKind } from './kinds';
import { familyMinimum } from './minimums';
import { releaseSurvey, scheduleSurveyDisposal } from './release';
import {
  type AdmissionState, type CollectionState, type GroupValues, type IdentityMode, PROTOCOLS, type Protocol, collection, participation, questionnaireRelease,
  response,
} from './schema';
import { loadVersion } from './versions';

/** The minimum group size when the area names none, and the floor no collection may go below. */
export const DEFAULT_MIN_GROUP_SIZE = 5;
export const MIN_GROUP_SIZE_FLOOR = 3;
/** More dimensions make every cell smaller; four already gives sixteen ways to cut each result. */
const MAX_DIMENSIONS = 4;
const DIMENSION = /^[a-z][a-z0-9_]*$/;
const MAX_GROUP_VALUE_LENGTH = 200;
/** A Host Permission code, `huvela.<resource>.<action>`. */
const PERMISSION_CODE = /^huvela\.[a-z][a-z0-9_-]*\.[a-z][a-z0-9_]*$/;

export interface CollectionView {
  readonly id: Id;
  readonly versionId: Id;
  readonly identityMode: IdentityMode;
  /** The anonymous protocol; `null` for an identified or confidential collection. */
  readonly protocol: Protocol | null;
  readonly minGroupSize: number;
  readonly dimensions: readonly string[];
  /** The Data Class of its answers, declared when it was opened. */
  readonly dataClass: DataClass;
  /** The Data Class of who was admitted and who answered: the same, except on older collections. */
  readonly participationClass: DataClass;
  /** The Host Permission under which staff may record an answer on behalf of a Respondent; `null`: nobody may. */
  readonly onBehalfCapability: PermissionCode | null;
  /** The frozen Release Plan of a survey; `null` for every other collection. */
  readonly releasePlan: ReleasePlan | null;
  readonly state: CollectionState;
  readonly version: number;
}

/** An admission as the admitting area keeps it. */
export interface AdmissionView {
  readonly id: Id;
  readonly collectionId: Id;
  readonly personId: Id;
  /** What the admission is about, when the area named a subject. */
  readonly about: About | null;
  readonly state: AdmissionState;
}

/** Who is admitted: a Person, and the Host User who answers for them when the area knows it. */
export interface Respondent {
  readonly personId: Id;
  /**
   * The Host User who may open and answer the admission. Until Host Users are linked to Persons
   * (the access module), an admission without one can be answered by nobody.
   */
  readonly userId?: string | null;
}

type CollectionRow = typeof collection.$inferSelect;

const collectionView = (row: CollectionRow): CollectionView => ({
  id: row.id,
  versionId: row.versionId,
  identityMode: row.identityMode,
  protocol: row.protocol,
  minGroupSize: row.minGroupSize,
  dimensions: row.dimensions,
  dataClass: row.answerClass,
  participationClass: row.participationClass,
  onBehalfCapability: row.onBehalfCapability,
  releasePlan: row.releasePlan,
  state: row.state,
  version: row.version,
});

/**
 * The Person an admission is for. Every admission a command creates names one; a seat
 * has none and no command creates one yet.
 */
export function personOf(row: { readonly personId: Id | null }): Id {
  if (row.personId === null) throw new TypeError('An anonymous seat has no Person');
  return row.personId;
}

function refuse(message: string, path: readonly (string | number)[]): never {
  throw new HuvelaError('invalid_input', { message, details: { issues: [{ path, message }] } });
}

/** A collection of this Organization, or `not_found`. */
export async function findCollection(ctx: OperationContext, id: Id, options: { lock?: 'update' | 'share' } = {}): Promise<CollectionRow> {
  const query = ctx.tx.select().from(collection)
    .where(and(eq(collection.organizationId, ctx.organization.id), eq(collection.id, id)));
  const [row] = await (options.lock ? query.for(options.lock) : query);
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'questionnaire_collection' } });
  return row;
}

/**
 * An anonymous collection never asks for a Document (its version records who uploaded it) or a
 * Person: both would name someone next to an answer that must name nobody.
 */
function refuseIdentifyingItems(definition: QuestionnaireDefinition, identityMode: IdentityMode): void {
  if (identityMode !== 'anonymous') return;
  const identifying = definition.items.filter(item => !item.hidden && (IDENTIFYING_ITEM_TYPES as readonly string[]).includes(item.type));
  if (identifying.length === 0) return;
  throw new HuvelaError('domain_rule_violated', {
    i18nKey: 'huvela.questionnaire.errors.identifying_items_anonymous',
    params: { items: identifying.map(item => item.id).join(', ') },
    message: 'An anonymous collection asks for no attachment and no Person',
  });
}

function onBehalfIdentifiedOnly(): HuvelaError {
  return new HuvelaError('domain_rule_violated', {
    i18nKey: 'huvela.questionnaire.errors.on_behalf_identified_only',
    message: 'Only an identified collection takes answers recorded on behalf of a Respondent',
  });
}

function closedRefusal(): HuvelaError {
  return new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.questionnaire.errors.collection_closed', message: 'The collection is closed' });
}

function minimumRefusal(): HuvelaError {
  return new HuvelaError('domain_rule_violated', {
    i18nKey: 'huvela.questionnaire.errors.min_group_size',
    params: { floor: MIN_GROUP_SIZE_FLOOR },
    message: `The minimum group size is a whole number of at least ${MIN_GROUP_SIZE_FLOOR}`,
  });
}

/** The protocol an anonymous collection declares, or a refusal; `null` for the other modes. */
function protocolOf(identityMode: IdentityMode, protocol: Protocol | null | undefined): Protocol | null {
  if (identityMode !== 'anonymous') {
    if (protocol === undefined || protocol === null) return null;
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.questionnaire.errors.protocol_anonymous_only',
      message: 'Only an anonymous collection declares a protocol',
    });
  }
  if (protocol === undefined || protocol === null || !(PROTOCOLS as readonly string[]).includes(protocol)) {
    refuse(`An anonymous collection declares its protocol: ${PROTOCOLS.join(' or ')}`, ['protocol']);
  }
  return protocol;
}

/** The dimension codes of the input, checked: at most four distinct snake_case codes. */
function dimensionCodes(input: readonly DimensionInput[], protocol: Protocol | null): string[] {
  if (input.length > MAX_DIMENSIONS) refuse(`A collection has at most ${MAX_DIMENSIONS} dimensions`, ['dimensions']);
  const codes = input.map((entry, index) => {
    if (typeof entry === 'string') return entry;
    if (protocol !== 'survey' || entry === null || typeof entry !== 'object') refuse('A dimension is a snake_case code; only a survey gives it a minimum or a nesting', ['dimensions', index]);
    return entry.code;
  });
  codes.forEach((dimension, index) => {
    if (typeof dimension !== 'string' || !DIMENSION.test(dimension) || codes.indexOf(dimension) !== index) refuse('Dimensions are distinct snake_case codes', ['dimensions', index]);
  });
  return codes;
}

/**
 * Opens a collection of a published version. The identity mode can change only until the first
 * response; `dimensions` (at most four codes) are the group attributes `admitRespondent` takes and
 * results break down by. `dataClass` is the Data Class of its answers and of its participation
 * (`recruitment` for scorecards, `performance` for reviews): the engine's reads return them only
 * to a reader who holds it. `onBehalfCapability` (identified collections only) is the Host
 * Permission under which staff may record an answer for a Respondent (`submitOnBehalf`): a
 * scorecard entered for an outside interviewer, a training evaluation filled in on paper. Without
 * it nobody may. An anonymous collection of a version that asks for an attachment or a Person is
 * refused.
 *
 * An anonymous collection declares its `protocol`. A `survey` takes its Release Plan (`release`:
 * views, bands, composites, `detailMinimum`, `commentMinimum`, `expectedGroups`; its dimensions may
 * carry a minimum and a nesting) and refuses Item Conditions and the item types a Release cannot
 * carry. Its minimum group size is the larger of its family's Organization minimum now (surveys 5,
 * rater groups 3, unless the Organization raised them) and `minGroupSize`, which may only raise it;
 * below 3 is refused. An identified or confidential collection keeps `minGroupSize` (default 5).
 */
export const openCollection = defineCommand('questionnaire.openCollection', async (ctx, input: {
  versionId: Id;
  identityMode: IdentityMode;
  dataClass: DataClass;
  protocol?: Protocol | null;
  minGroupSize?: number;
  dimensions?: readonly DimensionInput[];
  release?: ReleasePlanInput;
  onBehalfCapability?: PermissionCode | null;
}): Promise<CollectionView> => {
  if (!isDataClass(input.dataClass)) refuse('A Data Class', ['dataClass']);
  const protocol = protocolOf(input.identityMode, input.protocol);
  if (input.release !== undefined && protocol !== 'survey') refuse('Only a survey takes a Release Plan', ['release']);
  const onBehalfCapability = input.onBehalfCapability ?? null;
  if (onBehalfCapability !== null) {
    if (typeof onBehalfCapability !== 'string' || !PERMISSION_CODE.test(onBehalfCapability)) refuse('A Host Permission code', ['onBehalfCapability']);
    if (input.identityMode !== 'identified') throw onBehalfIdentifiedOnly();
  }
  const version = await loadVersion(ctx, input.versionId);
  refuseIdentifyingItems(version.definition, input.identityMode);
  if (protocol === 'survey') refuseSurveyItems(version.definition);
  const requested = input.minGroupSize;
  if (requested !== undefined && (!Number.isInteger(requested) || requested < MIN_GROUP_SIZE_FLOOR)) throw minimumRefusal();
  const minGroupSize = protocol === null
    ? requested ?? DEFAULT_MIN_GROUP_SIZE
    : Math.max((await familyMinimum(ctx, protocol)).minGroupSize, requested ?? MIN_GROUP_SIZE_FLOOR);
  const dimensionInput = [...(input.dimensions ?? [])];
  const dimensions = dimensionCodes(dimensionInput, protocol);
  const releasePlan = protocol === 'survey' ? parseReleasePlan(version.definition, dimensionInput, input.release) : null;
  const [row] = await ctx.tx.insert(collection)
    .values({
      organizationId: ctx.organization.id,
      versionId: version.id,
      identityMode: input.identityMode,
      protocol,
      minGroupSize,
      dimensions,
      answerClass: input.dataClass,
      participationClass: input.dataClass,
      onBehalfCapability,
      releasePlan,
      state: 'open',
    })
    .returning();
  if (protocol === 'survey') await scheduleSurveyDisposal(ctx, row!);
  await recordAuditEvent(ctx, { action: 'questionnaire.collection.opened', subject: { kind: collectionKind, id: row!.id } });
  return collectionView(row!);
});

/**
 * Changes the identity mode of a collection nobody has answered yet. Once a response exists the
 * mode is fixed: refused here, and by the database's reference from every response. A collection
 * with an admission about a subject cannot become anonymous, and one that takes answers on behalf
 * stays identified. A collection that becomes anonymous names its `protocol`, `rater_group`: a
 * survey is opened as one, with its Release Plan, and its mode never changes.
 */
export const changeIdentityMode = defineCommand('questionnaire.changeIdentityMode', async (ctx, input: {
  collectionId: Id;
  identityMode: IdentityMode;
  protocol?: Protocol | null;
}): Promise<CollectionView> => {
  const current = await findCollection(ctx, input.collectionId, { lock: 'update' });
  ctx.expectVersion(current.version);
  if (current.state !== 'open') throw closedRefusal();
  if (current.protocol === 'survey' || input.protocol === 'survey') throw surveyModeFixed();
  const protocol = protocolOf(input.identityMode, input.protocol);
  const [answered] = await ctx.tx.select({ count: sql<number>`count(*)::int` }).from(response)
    .where(and(eq(response.organizationId, ctx.organization.id), eq(response.collectionId, current.id)));
  if (answered!.count > 0) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.questionnaire.errors.identity_mode_locked',
      message: 'The identity mode of a collection cannot change after its first response',
    });
  }
  if (input.identityMode === 'anonymous' && await hasAboutAdmissions(ctx, current.id)) throw anonymousAboutRefusal();
  if (input.identityMode !== 'identified' && current.onBehalfCapability !== null) throw onBehalfIdentifiedOnly();
  refuseIdentifyingItems((await loadVersion(ctx, current.versionId)).definition, input.identityMode);
  const minGroupSize = protocol === null ? current.minGroupSize : Math.max(current.minGroupSize, (await familyMinimum(ctx, protocol)).minGroupSize);
  const [row] = await ctx.tx.update(collection)
    .set({ identityMode: input.identityMode, protocol, minGroupSize, version: sql`${collection.version} + 1` })
    .where(eq(collection.id, current.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'questionnaire.collection.identity_mode_changed',
    subject: { kind: collectionKind, id: current.id },
    changes: [{ table: collection, id: current.id, fields: [{ column: collection.identityMode, from: current.identityMode, to: input.identityMode }] }],
  });
  return collectionView(row!);
});

function surveyModeFixed(): HuvelaError {
  return new HuvelaError('domain_rule_violated', {
    i18nKey: 'huvela.questionnaire.errors.survey_mode_fixed',
    message: 'A survey is opened as one, with its Release Plan, and stays one',
  });
}

/**
 * Closes a collection: no more answers, and its anonymous or confidential results are released.
 * A survey computes and stores its one Release in the same transaction and deletes its sealed
 * buffer (`release.ts`); the audit event names the Release and its outcome.
 */
export const closeCollection = defineCommand('questionnaire.closeCollection', async (ctx, input: { collectionId: Id }): Promise<CollectionView> => {
  const current = await findCollection(ctx, input.collectionId, { lock: 'update' });
  ctx.expectVersion(current.version);
  if (current.state !== 'open') throw closedRefusal();
  const release = current.protocol === 'survey' ? await releaseSurvey(ctx, current) : null;
  const [row] = await ctx.tx.update(collection)
    .set({ state: 'closed', closedAt: ctx.clock.now(), version: sql`${collection.version} + 1` })
    .where(eq(collection.id, current.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'questionnaire.collection.closed',
    subject: { kind: collectionKind, id: current.id },
    changes: [
      { table: collection, id: current.id, fields: [{ column: collection.state, from: 'open', to: 'closed' }] },
      ...(release ? [{ table: questionnaireRelease, id: release.id, fields: [{ column: questionnaireRelease.outcome, to: release.document.outcome }] }] : []),
    ],
  });
  return collectionView(row!);
});

function anonymousAboutRefusal(): HuvelaError {
  return new HuvelaError('domain_rule_violated', {
    i18nKey: 'huvela.questionnaire.errors.anonymous_about',
    message: 'An anonymous collection has no admission about a subject',
  });
}

async function hasAboutAdmissions(ctx: OperationContext, collectionId: Id): Promise<boolean> {
  const [found] = await ctx.tx.select({ id: participation.id }).from(participation)
    .where(and(eq(participation.organizationId, ctx.organization.id), eq(participation.collectionId, collectionId), isNotNull(participation.aboutId)))
    .limit(1);
  return found !== undefined;
}

/**
 * Admits a Respondent to an open collection, once per subject. `group` gives their value for each
 * of the collection's dimensions (ids or codes, never names); a missing one is "no value". `about`
 * names what the admission is about (a registered subject kind and an id): the same Respondent may
 * be admitted about several subjects, and once without one. Refused in an anonymous collection,
 * where a subject would split the answers it pools. In a survey whose plan lists expected groups,
 * each value must be one of theirs (the frozen vocabulary).
 */
export const admitRespondent = defineCommand('questionnaire.admit', async (ctx, input: {
  collectionId: Id;
  respondent: Respondent;
  group?: GroupValues;
  about?: About | null;
}): Promise<AdmissionView> => {
  const about = parseAbout(input.about);
  const target = await findCollection(ctx, input.collectionId, { lock: 'share' });
  if (target.state !== 'open') throw closedRefusal();
  if (about !== null && target.identityMode === 'anonymous') throw anonymousAboutRefusal();
  const group: Record<string, string | null> = {};
  for (const [dimension, value] of Object.entries(input.group ?? {})) {
    if (!target.dimensions.includes(dimension)) refuse(`${dimension} is not a dimension of this collection`, ['group', dimension]);
    if (value !== null && (typeof value !== 'string' || value.length === 0 || value.length > MAX_GROUP_VALUE_LENGTH)) {
      refuse('A group value is a short code or id', ['group', dimension]);
    }
    group[dimension] = value;
  }
  if (target.releasePlan !== null && !fitsVocabulary(target.releasePlan, group)) refuse('A value of the groups the survey expects', ['group']);
  const [row] = await ctx.tx.insert(participation)
    .values({
      organizationId: ctx.organization.id,
      collectionId: target.id,
      kind: 'person',
      personId: input.respondent.personId,
      hostUserId: input.respondent.userId ?? null,
      state: 'admitted',
      groupValues: group,
      ...aboutColumns(about),
    })
    .onConflictDoNothing()
    .returning();
  if (!row) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.questionnaire.errors.already_admitted',
      message: about ? 'This Person is already admitted to this collection about this subject' : 'This Person is already admitted to this collection',
    });
  }
  const personId = personOf(row);
  await recordAuditEvent(ctx, {
    action: 'questionnaire.admission.created',
    subject: { kind: admissionKind, id: row.id, personId },
  });
  return { id: row.id, collectionId: row.collectionId, personId, about: aboutOf(row), state: row.state };
});
