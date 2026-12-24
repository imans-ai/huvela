/**
 * Reading the DP calendar (ADR 0033). Items are computed on every read: the sources that answer
 * each family are asked for the window, the Organization items are expanded, marks are applied to
 * items of non-authoritative sources and of the Organization, the timing is computed in each Legal
 * Entity's zone, the responsible comes from the item or the matrix, and access is applied before
 * anything is counted.
 *
 * A source that throws is reported as `failed` and one that cannot answer the window as
 * `not_covered`, so the reader can tell "nothing due" from "a source did not answer". An empty
 * responsibility cell is a warning. The read covers at most thirteen months.
 */
import { linkedPersonOf, profileHolders } from '../access';
import { loggable } from '../errors';
import { type OperationContext, defineQuery } from '../http';
import type { Id } from '../ids';
import { type LegalEntityView, listLegalEntities } from '../structure';
import { LocalDate, TimeZone, today } from '../time';
import { type ItemVisibility, visibilityOf } from './access';
import {
  type Holder, type ResponsibleFilter, type Timing, TIMINGS, holderToken, listOrder, timingOf, weekOf, windowProblem,
} from './domain/agenda';
import { allFamilies } from './families';
import { AGENDA_MANAGE, AGENDA_VIEW, actorUserId, itemId, refuse, requirePermission } from './kinds';
import { type MarkView, markKey, marksOf } from './marks';
import { ORGANIZATION_SOURCE, organizationOccurrences } from './organization-items';
import type { AgendaFamily, AgendaItem, Completion, ItemEvidence, ItemExplanation, ItemKind, ItemParams, SourceAnswer } from './ports';
import { answeringNow, askSource, familiesAnswered, registeredSources } from './registry';
import { cellKey, holdersOn, personNames } from './responsibility';

/** How a source fared for the window. */
export interface SourceReport {
  readonly code: string;
  readonly area: string;
  readonly families: readonly string[];
  readonly authoritative: boolean;
  /** `superseded`: an authoritative source answers every family it declares. */
  readonly status: 'answered' | 'not_covered' | 'failed' | 'superseded';
  /** The last day it vouches for, when that is before the end of the window. */
  readonly coveredUntil: LocalDate | null;
  readonly reasonKey: string | null;
  readonly params: ItemParams;
}

/** One item as the kernel merged it, before access: what the digest and the read share. */
export interface GatheredItem {
  readonly item: AgendaItem;
  readonly sourceCode: string;
  readonly authoritative: boolean;
  readonly organizationItemId: Id | null;
  /** The completion after marks: the owner's for an authoritative source, else the mark's. */
  readonly completion: Completion;
  /** The mark in force on an item the agenda may mark. */
  readonly mark: MarkView | null;
  /** A mark left from before an authoritative source took the family over. */
  readonly history: MarkView | null;
  readonly timing: Timing;
  readonly holder: Holder | null;
}

export interface Gathered {
  readonly items: readonly GatheredItem[];
  readonly sources: readonly SourceReport[];
  readonly entities: readonly LegalEntityView[];
  /** Today in each Legal Entity's zone. */
  readonly todayOf: ReadonlyMap<Id, LocalDate>;
}

export interface GatherInput {
  readonly from: LocalDate;
  readonly to: LocalDate;
  /** `null`: every active Legal Entity. */
  readonly legalEntityIds: readonly Id[] | null;
  /** `null`: every family. */
  readonly families: readonly string[] | null;
}

const failedReport = (code: string, area: string, families: readonly string[], authoritative: boolean, reasonKey: string, params: ItemParams = {}): SourceReport =>
  ({ code, area, families, authoritative, status: 'failed', coveredUntil: null, reasonKey, params });

/**
 * Asks every answering source and expands the Organization items, then applies marks, timing and the
 * responsible. No access is applied here: the read does it before counting; the digest counts only.
 */
export async function gather(ctx: OperationContext, input: GatherInput): Promise<Gathered> {
  const problem = windowProblem(input.from, input.to);
  if (problem) throw refuse('invalid_input', problem, problem === 'window_reversed' ? 'to' : 'from');
  const wantedEntities = input.legalEntityIds ? new Set(input.legalEntityIds) : null;
  const entities = (await listLegalEntities(ctx, { includeInactive: false })).filter(entity => wantedEntities === null || wantedEntities.has(entity.id));
  const entityIds = entities.map(entity => entity.id);
  const wantedFamilies = input.families ? new Set(input.families) : null;
  const query = { from: input.from, to: input.to, legalEntityIds: entityIds };
  const answering = answeringNow();

  const raw: { item: AgendaItem; sourceCode: string; authoritative: boolean; organizationItemId: Id | null; ownHolder: Holder | null }[] = [];
  const sources: SourceReport[] = [];
  for (const source of registeredSources()) {
    const declared = source.families;
    const answered = familiesAnswered(source);
    if (answered.length === 0) {
      const by = answering.superseded.find(entry => entry.code === source.code)?.by ?? '';
      sources.push({ code: source.code, area: source.area, families: declared, authoritative: source.authoritative, status: 'superseded', coveredUntil: null, reasonKey: 'huvela.agenda.sources.superseded', params: { by } });
      continue;
    }
    const asked = answered.filter(family => wantedFamilies === null || wantedFamilies.has(family));
    if (asked.length === 0 || entityIds.length === 0) continue;
    let answer: SourceAnswer;
    try {
      answer = await askSource(ctx, () => source.items(ctx, query));
    }
    catch (error) {
      // A source that throws is reported, not hidden; its savepoint is rolled back, so a database
      // error inside it does not abort the reader's transaction.
      console.warn(`[huvela] the agenda source ${source.code} failed; the calendar is shown without it`, loggable(error));
      sources.push(failedReport(source.code, source.area, answered, source.authoritative, 'huvela.agenda.sources.failed'));
      continue;
    }
    if (answer.status === 'not_covered') {
      sources.push({ code: source.code, area: source.area, families: answered, authoritative: source.authoritative, status: 'not_covered', coveredUntil: null, reasonKey: answer.reasonKey, params: answer.params ?? {} });
      continue;
    }
    const coveredUntil = answer.coveredUntil && answer.coveredUntil < input.to ? answer.coveredUntil : null;
    sources.push({
      code: source.code,
      area: source.area,
      families: answered,
      authoritative: source.authoritative,
      status: 'answered',
      coveredUntil,
      reasonKey: coveredUntil ? 'huvela.agenda.sources.covered_until' : null,
      params: coveredUntil ? { until: coveredUntil } : {},
    });
    const seen = new Set<string>();
    for (const item of answer.items) {
      if (!asked.includes(item.family) || !entityIds.includes(item.legalEntityId)) continue;
      if (item.due < input.from || item.due > input.to) continue;
      const unique = markKey(item.family, item.key);
      if (seen.has(unique)) continue;
      seen.add(unique);
      raw.push({ item, sourceCode: source.code, authoritative: source.authoritative, organizationItemId: null, ownHolder: null });
    }
  }
  for (const found of await organizationOccurrences(ctx, query, input.families)) {
    raw.push({ item: found.item, sourceCode: ORGANIZATION_SOURCE, authoritative: false, organizationItemId: found.organizationItemId, ownHolder: found.responsible });
  }

  const marks = await marksOf(ctx, raw.map(entry => entry.item));
  const todayOf = new Map(entities.map(entity => [entity.id, today(ctx.clock, entity.timeZone)]));
  const anyToday = today(ctx.clock, entities[0]?.timeZone ?? TimeZone.utc);
  const holders = await holdersOn(ctx, anyToday);

  const items = raw.map((entry): GatheredItem => {
    const mark = marks.get(markKey(entry.item.family, entry.item.key)) ?? null;
    const applies = !entry.authoritative && mark !== null;
    const completion: Completion = applies ? mark.completion : entry.item.completion;
    const day = todayOf.get(entry.item.legalEntityId) ?? anyToday;
    return {
      item: entry.item,
      sourceCode: entry.sourceCode,
      authoritative: entry.authoritative,
      organizationItemId: entry.organizationItemId,
      completion,
      mark: applies ? mark : null,
      history: entry.authoritative ? mark : null,
      timing: timingOf({ due: entry.item.due, window: entry.item.window ?? null, kind: entry.item.kind, completion }, day),
      holder: entry.ownHolder ?? holders.get(cellKey(entry.item.legalEntityId, entry.item.family)) ?? null,
    };
  });
  return { items, sources, entities, todayOf };
}

// ---------------------------------------------------------------------------------------------
// The read

export interface AgendaQuery {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly legalEntityIds?: readonly Id[] | null;
  readonly families?: readonly string[] | null;
  readonly responsible?: ResponsibleFilter | null;
  readonly timing?: readonly Timing[] | null;
}

export interface ResponsibleView {
  /** The filter token (`profile:<key>`, `person:<id>`, `external`, `unassigned`). */
  readonly token: string;
  readonly holder: Holder | null;
  readonly personName: string | null;
  /** Nobody in Huvela will be told: no holder, nobody, or an external party. */
  readonly nobodyInHuvela: boolean;
}

export interface AgendaItemView {
  /** A stable id of the occurrence (its family and key). */
  readonly id: Id;
  readonly key: string;
  readonly family: string;
  readonly familyLabelKey: string;
  readonly kind: ItemKind;
  readonly sourceCode: string;
  readonly authoritative: boolean;
  /** The reader lacks the Data Class of the item's subject: only the date and the Legal Entity are shown. */
  readonly restricted: boolean;
  readonly titleKey: string;
  readonly params: ItemParams;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly establishmentId: Id | null;
  readonly due: LocalDate;
  /** The Monday of the due day's week, to group the list. */
  readonly week: LocalDate;
  readonly window: { readonly from: LocalDate; readonly to: LocalDate } | null;
  readonly explanation: ItemExplanation | null;
  readonly completion: Completion;
  readonly timing: Timing;
  readonly evidence: ItemEvidence | null;
  readonly mark: MarkView | null;
  readonly history: MarkView | null;
  readonly link: string | null;
  readonly count: number | null;
  readonly statutory: boolean;
  readonly responsible: ResponsibleView;
  readonly organizationItemId: Id | null;
  /** Whether the reader may mark it (a non-authoritative or Organization item, not restricted, with `huvela.agenda.manage`). */
  readonly markable: boolean;
}

export interface AgendaView {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly items: readonly AgendaItemView[];
  /** Counted after access and filters. */
  readonly counts: Readonly<Record<Timing, number>>;
  readonly sources: readonly SourceReport[];
  /** Cells of the matrix with no one in Huvela for a family that has items in the window. */
  readonly unassigned: readonly { readonly legalEntityId: Id; readonly legalEntityName: string; readonly family: string; readonly familyLabelKey: string }[];
  readonly families: readonly AgendaFamily[];
  readonly legalEntities: readonly { readonly id: Id; readonly name: string }[];
  readonly viewer: { readonly manage: boolean };
}

const RESTRICTED_TITLE = 'huvela.agenda.items.restricted';

/** Whether the viewer is among the people a holder reaches at a Legal Entity. */
function viewerMatcher(ctx: OperationContext) {
  const userId = actorUserId(ctx);
  const cache = new Map<string, Promise<boolean>>();
  let personId: Promise<Id | null> | null = null;
  return async (holder: Holder | null, legalEntityId: Id): Promise<boolean> => {
    if (holder === null) return false;
    if (holder.kind === 'person') {
      personId ??= linkedPersonOf(ctx);
      return (await personId) === holder.personId;
    }
    if (holder.kind !== 'profile') return false;
    const key = `${holder.profile}|${legalEntityId}`;
    let answer = cache.get(key);
    if (!answer) {
      answer = profileHolders(ctx, { profile: holder.profile, subjects: [{ legalEntityId }] }).then(found => found.some(entry => entry.userId === userId));
      cache.set(key, answer);
    }
    return answer;
  };
}

/**
 * The DP calendar for a window (at most thirteen months): every item the reader may see, overdue
 * first and then by due day, with the timing, the responsible and the evidence; how each source
 * fared; the empty responsibility cells; counts after access and filters. Needs `huvela.agenda.view`.
 */
export const agendaItems = defineQuery('agenda.items', async (ctx, input: AgendaQuery): Promise<AgendaView> => {
  requirePermission(ctx, AGENDA_VIEW);
  const gathered = await gather(ctx, { from: input.from, to: input.to, legalEntityIds: input.legalEntityIds ?? null, families: input.families ?? null });
  const families = allFamilies();
  const familyLabel = new Map<string, string>(families.map(family => [family.code, family.labelKey]));
  const entityName = new Map(gathered.entities.map(entity => [entity.id, entity.displayName]));
  const manage = ctx.can(AGENDA_MANAGE);

  const visibility: ItemVisibility[] = await visibilityOf(ctx, gathered.items.map(entry => entry.item));
  const visible = gathered.items
    .map((entry, index) => ({ entry, visibility: visibility[index] ?? 'omitted' }))
    .filter(({ visibility: seen }) => seen !== 'omitted');

  // Empty cells: a family with items at a Legal Entity and nobody in Huvela answering for it.
  const unassignedKeys = new Set<string>();
  const unassigned: AgendaView['unassigned'][number][] = [];
  for (const { entry } of visible) {
    const key = cellKey(entry.item.legalEntityId, entry.item.family);
    if (unassignedKeys.has(key) || (entry.holder !== null && entry.holder.kind !== 'nobody')) continue;
    unassignedKeys.add(key);
    unassigned.push({
      legalEntityId: entry.item.legalEntityId,
      legalEntityName: entityName.get(entry.item.legalEntityId) ?? '',
      family: entry.item.family,
      familyLabelKey: familyLabel.get(entry.item.family) ?? 'huvela.agenda.families.unknown',
    });
  }

  const isMine = viewerMatcher(ctx);
  const filtered: typeof visible = [];
  for (const candidate of visible) {
    const { entry } = candidate;
    if (input.timing && input.timing.length > 0 && !input.timing.includes(entry.timing)) continue;
    if (input.responsible) {
      if (input.responsible === 'me') {
        if (!(await isMine(entry.holder, entry.item.legalEntityId))) continue;
      }
      else if (holderToken(entry.holder) !== input.responsible) continue;
    }
    filtered.push(candidate);
  }

  const names = await personNames(ctx, filtered.flatMap(({ entry }) => (entry.holder?.kind === 'person' ? [entry.holder.personId] : [])));
  const items = filtered.map(({ entry, visibility: seen }): AgendaItemView => {
    const restricted = seen === 'restricted';
    const { item } = entry;
    const holder = entry.holder;
    return {
      id: itemId(item.family, item.key),
      key: item.key,
      family: item.family,
      familyLabelKey: familyLabel.get(item.family) ?? 'huvela.agenda.families.unknown',
      kind: item.kind,
      sourceCode: entry.sourceCode,
      authoritative: entry.authoritative,
      restricted,
      titleKey: restricted ? RESTRICTED_TITLE : item.titleKey,
      params: restricted ? {} : item.params ?? {},
      legalEntityId: item.legalEntityId,
      legalEntityName: entityName.get(item.legalEntityId) ?? '',
      establishmentId: item.establishmentId ?? null,
      due: item.due,
      week: weekOf(item.due),
      window: item.window ?? null,
      explanation: restricted ? null : item.explanation,
      completion: entry.completion,
      timing: entry.timing,
      evidence: restricted ? null : item.evidence ?? null,
      mark: entry.mark,
      history: restricted ? null : entry.history,
      link: restricted ? null : item.link,
      count: restricted ? null : item.count ?? null,
      statutory: item.statutory ?? false,
      responsible: {
        token: holderToken(holder),
        holder,
        personName: holder?.kind === 'person' ? names.get(holder.personId) ?? null : null,
        nobodyInHuvela: holder === null || holder.kind === 'nobody' || holder.kind === 'external',
      },
      organizationItemId: entry.organizationItemId,
      markable: manage && !restricted && !entry.authoritative,
    };
  }).sort(listOrder);

  const counts = Object.fromEntries(TIMINGS.map(timing => [timing, 0])) as Record<Timing, number>;
  for (const item of items) counts[item.timing] += 1;
  return {
    from: input.from,
    to: input.to,
    items,
    counts,
    sources: gathered.sources,
    unassigned,
    families,
    legalEntities: gathered.entities.map(entity => ({ id: entity.id, name: entity.displayName })),
    viewer: { manage },
  };
});

/** What the Home card shows: overdue items and items due this week the viewer may see, and how many are theirs. */
export async function dueThisWeek(ctx: OperationContext): Promise<{ overdue: number; dueSoon: number; mine: number }> {
  const day = today(ctx.clock, TimeZone.utc);
  const view = await agendaItems(ctx, { from: LocalDate.addMonths(day, -1), to: LocalDate.addDays(day, 7), timing: ['overdue', 'due_soon'] });
  const isMine = viewerMatcher(ctx);
  let mine = 0;
  for (const item of view.items) {
    if (await isMine(item.responsible.holder, item.legalEntityId)) mine += 1;
  }
  return { overdue: view.counts.overdue, dueSoon: view.counts.due_soon, mine };
}
