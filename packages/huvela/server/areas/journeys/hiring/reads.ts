/**
 * What hiring shows.
 *
 * - `hiringCases(ctx, { state?, legalEntityId?, cleared? })`: HR's list of Hiring Cases
 *   (`huvela.hiring.view`, through the access module), the soonest start first, with each case's
 *   progress and whether its relationship is Cleared to Start (`cleared: 'not_cleared'` is the
 *   "not cleared to start" worklist).
 * - `teamHiring(ctx)`: the line manager's incoming reports (`huvela.team.use`): only cases released
 *   at formalization, with the name, the first day and the clearance state, never a section or a
 *   reason.
 * - `hiringCase(ctx, { caseId })`: one case for HR: its sections with their states (the values
 *   sent only to a reader with `personal_identity`), the kit with its signers, the clearance, the
 *   document requests of the Person and what the reader may do.
 */
import { type SQL, and, eq, getTableColumns, inArray, isNotNull } from 'drizzle-orm';
import { linkedPersonOf, linkedUsersOf, readWithAccess } from '../../../kernel/access';
import { type RequestView, requestFacts } from '../../../kernel/documents';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type RelationshipKind, people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { relationshipsOf } from '../../people';
import { TEAM_USE, journeysToday } from '../engine/kinds';
import type { CollectionField } from '../engine/ports';
import { hrReaches, managesOn } from '../onboarding/standing';
import { type CaseRow, type SectionRow, currentOpenState, findCase, sectionsFor } from './cases';
import { type ClearanceView, clearance, clearanceFacts } from './clearance';
import {
  type CaseSource, type CaseState, type ClearanceState, type EntryKind, type KitState, type ParticipantState, type SectionState, type SigningMethod, isOpen,
  participantStateOf, sectionDone,
} from './domain/model';
import { HIRING_MANAGE, HIRING_VIEW, collectionSectionKind, hiringCaseKind, noPermission, notFound } from './kinds';
import { type KitRow, kitItemsFor, kitRowsOf, kitStateOf, liveKit, signersOf } from './kit';
import { journeysCollectionSection, journeysHiringCase } from './schema';

export interface SectionView {
  readonly key: string;
  readonly owner: string;
  readonly labelKey: string;
  readonly fields: readonly CollectionField[];
  readonly state: SectionState;
  /** What the hire reads. */
  readonly participantState: ParticipantState;
  readonly revision: number;
  readonly enteredBy: EntryKind | null;
  readonly submittedAt: string | null;
  readonly reviewedAt: string | null;
  readonly returnReason: string | null;
  /** The values waiting for review; `null` when nothing waits or the reader may not see them. */
  readonly values: Readonly<Record<string, string | null>> | null;
  /** The reader may not see the values (HR without `personal_identity`): shown as hidden, never as empty. */
  readonly valuesHidden: boolean;
  readonly version: number;
}

export interface SignerEntry {
  readonly id: Id;
  readonly role: string;
  readonly personId: Id | null;
  readonly state: string;
  readonly means: string | null;
  /** The Acceptance Request the hire answers in the app. */
  readonly requestId: Id | null;
}

export interface KitDocumentView {
  readonly id: Id;
  readonly itemKey: string;
  readonly labelKey: string;
  readonly documentType: string;
  readonly state: KitState;
  readonly documentId: Id | null;
  readonly versionId: Id | null;
  readonly method: SigningMethod | null;
  readonly signedOn: LocalDate | null;
  /** Empty for an item without a template: its signed copy is recorded as a whole. */
  readonly signers: readonly SignerEntry[];
  readonly version: number;
}

export interface CaseSummary {
  readonly id: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id | null;
  readonly kind: RelationshipKind | null;
  readonly source: CaseSource;
  readonly state: CaseState;
  readonly start: LocalDate | null;
  readonly originalStart: LocalDate | null;
  /** The sections asked and those accepted or on file. */
  readonly progress: { readonly asked: number; readonly done: number; readonly returned: number };
  /** `null` before the relationship is drafted or once the case is cancelled. */
  readonly cleared: ClearanceState | null;
  readonly formalizedAt: string | null;
  readonly cancelledAt: string | null;
  readonly version: number;
}

export interface RequestEntry {
  readonly id: Id;
  readonly type: string;
  readonly state: RequestView['state'];
  readonly dueOn: LocalDate;
  readonly overdue: boolean;
  readonly version: number;
}

export interface HiringCaseView extends CaseSummary {
  readonly sections: readonly SectionView[];
  readonly kit: readonly KitDocumentView[];
  /** Kit items registered for the kind that the kit does not hold yet. */
  readonly kitMissing: number;
  readonly clearance: ClearanceView | null;
  readonly requests: readonly RequestEntry[];
  readonly onboardingJourneyId: Id | null;
  readonly hiringManagerName: string | null;
  /** How the hire takes part: through their own linked login, or HR enters everything. */
  readonly participation: 'assisted' | 'linked_user';
  readonly cancelReason: string | null;
  readonly may: { readonly manage: boolean; readonly formalize: boolean };
}

export interface TeamHiringView {
  readonly id: Id;
  readonly personId: Id;
  readonly personName: string | null;
  readonly relationshipId: Id;
  readonly start: LocalDate;
  readonly cleared: ClearanceState;
}

export interface HiringCaseFilters {
  readonly state?: CaseState | null;
  readonly legalEntityId?: Id | null;
  /** `not_cleared`: the worklist of relationships not Cleared to Start (drafted cases only). */
  readonly cleared?: ClearanceState | null;
}

const anchors = {
  person: journeysHiringCase.personId, relationship: journeysHiringCase.relationshipId, legalEntity: journeysHiringCase.legalEntityId,
};

async function namesOf(ctx: OperationContext, ids: readonly (Id | null)[]): Promise<ReadonlyMap<Id, string>> {
  const unique = [...new Set(ids.filter((id): id is Id => id !== null))];
  return unique.length === 0 ? new Map() : people(ctx).displayNames(ctx, { personIds: unique, purpose: 'everyday' });
}

async function startsOf(ctx: OperationContext, rows: readonly Pick<CaseRow, 'personId' | 'relationshipId'>[]): Promise<ReadonlyMap<Id, LocalDate>> {
  const out = new Map<Id, LocalDate>();
  for (const personId of new Set(rows.map(row => row.personId))) {
    for (const relationship of await relationshipsOf(ctx, { personId })) out.set(relationship.id, relationship.start);
  }
  return out;
}

async function allSections(ctx: OperationContext, caseIds: readonly Id[]): Promise<SectionRow[]> {
  if (caseIds.length === 0) return [];
  return ctx.tx.select().from(journeysCollectionSection)
    .where(and(eq(journeysCollectionSection.organizationId, ctx.organization.id), inArray(journeysCollectionSection.caseId, [...caseIds])));
}

/** The summaries of rows read, with their state as it stands. */
async function summaries(ctx: OperationContext, rows: readonly CaseRow[]): Promise<CaseSummary[]> {
  const names = await namesOf(ctx, rows.map(row => row.personId));
  const starts = await startsOf(ctx, rows);
  const sections = await allSections(ctx, rows.map(row => row.id));
  const out: CaseSummary[] = [];
  for (const row of rows) {
    const own = sections.filter(item => item.caseId === row.id);
    const asked = sectionsFor(row.kind).map(section => own.find(item => item.sectionKey === section.key)?.state ?? 'needed');
    const start = row.relationshipId ? starts.get(row.relationshipId) ?? null : null;
    const facts = row.relationshipId && row.state !== 'cancelled' ? await clearanceFacts(ctx, { relationshipId: row.relationshipId, date: start ?? journeysToday(ctx) }) : null;
    out.push({
      id: row.id,
      personId: row.personId,
      personName: names.get(row.personId) ?? null,
      relationshipId: row.relationshipId,
      legalEntityId: row.legalEntityId,
      kind: row.kind,
      source: row.source,
      state: await currentOpenState(ctx, row, own),
      start,
      originalStart: row.originalStart,
      progress: { asked: asked.length, done: asked.filter(sectionDone).length, returned: asked.filter(state => state === 'returned').length },
      cleared: facts?.state ?? null,
      formalizedAt: row.formalizedAt,
      cancelledAt: row.cancelledAt,
      version: row.version,
    });
  }
  return out;
}

const byStart = (a: CaseSummary, b: CaseSummary) => {
  if (a.start === null || b.start === null) return a.start === b.start ? 0 : a.start === null ? 1 : -1;
  return LocalDate.compare(a.start, b.start);
};

export const hiringCases = defineQuery('journeys.hiringCases', async (ctx, input: HiringCaseFilters): Promise<CaseSummary[]> => {
  if (!ctx.can(HIRING_VIEW)) throw noPermission(HIRING_VIEW);
  const where: SQL[] = [];
  if (input.legalEntityId) where.push(eq(journeysHiringCase.legalEntityId, input.legalEntityId));
  const rows = await readWithAccess(ctx, {
    capability: HIRING_VIEW,
    subjectKind: hiringCaseKind,
    subject: anchors,
    tables: journeysHiringCase,
    query: ({ where: reach, select }) => ctx.tx.select({ ...getTableColumns(journeysHiringCase), ...select }).from(journeysHiringCase)
      .where(and(eq(journeysHiringCase.organizationId, ctx.organization.id), reach, ...where))
      .orderBy(journeysHiringCase.createdAt)
      .limit(300),
  });
  const visible = rows.filter(row => row.accessHidden.length === 0) as unknown as CaseRow[];
  const listed = await summaries(ctx, visible);
  return listed
    .filter(item => !input.state || item.state === input.state)
    .filter(item => !input.cleared || item.cleared === input.cleared)
    .sort(byStart);
});

/**
 * The line manager's incoming reports: cases released at formalization whose first day has not
 * passed, of relationships the viewer manages on today or on that day. The name, the first day and
 * whether the person is Cleared to Start; never a section, a document or a reason.
 */
export const teamHiring = defineQuery('journeys.teamHiring', async (ctx, _input: Record<string, never>): Promise<TeamHiringView[]> => {
  if (!ctx.can(TEAM_USE)) throw noPermission(TEAM_USE);
  const viewer = await linkedPersonOf(ctx);
  if (viewer === null) return [];
  const rows = await ctx.tx.select().from(journeysHiringCase)
    .where(and(eq(journeysHiringCase.organizationId, ctx.organization.id), eq(journeysHiringCase.state, 'formalized'), isNotNull(journeysHiringCase.releasedAt)))
    .limit(300);
  const today = journeysToday(ctx);
  const starts = await startsOf(ctx, rows);
  const mine: { row: CaseRow; start: LocalDate }[] = [];
  for (const row of rows) {
    const start = row.relationshipId ? starts.get(row.relationshipId) : undefined;
    if (!start || !row.relationshipId || row.personId === viewer || LocalDate.compare(start, today) < 0) continue;
    if (await managesOn(ctx, { personId: viewer, relationshipId: row.relationshipId, days: [today, start] })) mine.push({ row, start });
  }
  const names = await namesOf(ctx, mine.map(item => item.row.personId));
  const out: TeamHiringView[] = [];
  for (const { row, start } of mine) {
    const facts = await clearanceFacts(ctx, { relationshipId: row.relationshipId!, date: start });
    out.push({ id: row.id, personId: row.personId, personName: names.get(row.personId) ?? null, relationshipId: row.relationshipId!, start, cleared: facts?.state ?? 'not_cleared' });
  }
  return out.sort((a, b) => LocalDate.compare(a.start, b.start));
});

/** The sections of a case as a reader sees them; `values` only when `showValues`. */
export function sectionViews(row: CaseRow, rows: readonly (Partial<SectionRow> & { sectionKey?: string; accessHidden?: readonly string[] })[], showValues: boolean): SectionView[] {
  return sectionsFor(row.kind).map((section) => {
    const found = rows.find(item => item.sectionKey === section.key);
    const state = found?.state ?? 'needed';
    const hidden = (found?.accessHidden ?? []).includes('draft');
    return {
      key: section.key,
      owner: section.owner,
      labelKey: section.labelKey,
      fields: section.fields ?? [],
      state,
      participantState: participantStateOf(state),
      revision: found?.revision ?? 0,
      enteredBy: found?.enteredBy ?? null,
      submittedAt: found?.submittedAt ?? null,
      reviewedAt: found?.reviewedAt ?? null,
      returnReason: found?.returnReason ?? null,
      values: showValues && !hidden ? found?.draft ?? null : null,
      valuesHidden: !showValues || hidden,
      version: found?.version ?? 1,
    };
  });
}

/** The kit of a case with each document's signers. */
export async function kitViews(ctx: OperationContext, kit: readonly KitRow[], row: CaseRow): Promise<KitDocumentView[]> {
  const signers = await signersOf(ctx, kit);
  const labels = new Map((await kitItemsFor(ctx, row)).map(item => [item.key, item.labelKey]));
  return kit.map(item => ({
    id: item.id,
    itemKey: item.itemKey,
    labelKey: labels.get(item.itemKey) ?? `huvela.journeys.hiring.kit.items.${item.itemKey}`,
    documentType: item.documentType,
    state: kitStateOf(item, signers),
    documentId: item.documentId,
    versionId: item.versionId,
    method: item.method,
    signedOn: item.signedOn,
    signers: item.versionId
      ? (signers.get(item.versionId)?.signers ?? []).map(signer => ({ id: signer.id, role: signer.role, personId: signer.personId, state: signer.state, means: signer.means, requestId: signer.requestId }))
      : [],
    version: item.version,
  }));
}

/** The document requests of the case's Person for its relationship (or for the Person alone). */
export async function requestEntries(ctx: OperationContext, row: CaseRow): Promise<RequestEntry[]> {
  const requests = await requestFacts(ctx, { personIds: [row.personId] });
  return requests
    .filter(item => item.relationshipId === null || item.relationshipId === row.relationshipId)
    .filter(item => item.state !== 'cancelled')
    .map(item => ({ id: item.id, type: item.type, state: item.state, dueOn: item.dueOn, overdue: item.overdue, version: item.version }));
}

export const hiringCase = defineQuery('journeys.hiringCase', async (ctx, input: { caseId: Id }): Promise<HiringCaseView> => {
  if (!ctx.can(HIRING_VIEW)) throw noPermission(HIRING_VIEW);
  const row = await findCase(ctx, input.caseId);
  const subject = { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId };
  if (!(await hrReaches(ctx, { capability: HIRING_VIEW, subject, classes: ['employment'] }))) throw notFound('journeys_hiring_case');
  const sectionRows = await readWithAccess(ctx, {
    capability: HIRING_VIEW,
    subjectKind: collectionSectionKind,
    subject: { person: journeysCollectionSection.personId, relationship: journeysCollectionSection.relationshipId, legalEntity: journeysCollectionSection.legalEntityId },
    tables: journeysCollectionSection,
    query: ({ where: reach, select }) => ctx.tx.select({ ...getTableColumns(journeysCollectionSection), ...select }).from(journeysCollectionSection)
      .where(and(eq(journeysCollectionSection.organizationId, ctx.organization.id), eq(journeysCollectionSection.caseId, row.id), reach)),
  });
  const [summary] = await summaries(ctx, [row]);
  const kit = row.state === 'cancelled' ? await kitRowsOf(ctx, [row.id]) : liveKit(await kitRowsOf(ctx, [row.id]));
  const links = await linkedUsersOf(ctx, [row.personId]);
  const managerNames = await namesOf(ctx, [row.hiringManagerPersonId]);
  const manage = ctx.can(HIRING_MANAGE) && await hrReaches(ctx, { capability: HIRING_MANAGE, subject, classes: ['employment'] });
  const clearanceView = row.relationshipId && summary!.cleared !== null
    ? await clearance(ctx, { relationshipId: row.relationshipId, date: summary!.start ?? journeysToday(ctx) })
    : null;
  return {
    ...summary!,
    sections: sectionViews(row, sectionRows as unknown as (Partial<SectionRow> & { accessHidden: readonly string[] })[], true),
    kit: await kitViews(ctx, kit, row),
    kitMissing: row.state === 'cancelled' ? 0 : (await kitItemsFor(ctx, row)).filter(item => !kit.some(doc => doc.itemKey === item.key)).length,
    clearance: clearanceView,
    requests: row.relationshipId ? await requestEntries(ctx, row) : [],
    onboardingJourneyId: row.onboardingJourneyId,
    hiringManagerName: row.hiringManagerPersonId ? managerNames.get(row.hiringManagerPersonId) ?? null : null,
    participation: links.has(row.personId) ? 'linked_user' : 'assisted',
    cancelReason: row.cancelReason,
    may: { manage: manage && (isOpen(row.state) || row.state === 'drafting'), formalize: manage && summary!.state === 'ready' },
  };
});
