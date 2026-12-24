/**
 * `resolve(ctx, { templateVersionId? | templateId? | kind, relationshipId, date, referenceDates?
 * })`: the items a Journey of the kind would get for one relationship on a date, with an
 * explanation per template tried and per item. The preview of the editor and the start of a Journey
 * both call it, so what HR previews is what a Journey opens with.
 *
 * - With `kind`: the selection tries the Organization's published templates in order, the
 *   catch-all last; with none matching, the Pack Block alone (`needsTemplate`).
 * - With `templateVersionId` or `templateId` (the editor's preview of a draft): that template is
 *   used whatever its selection says; the explanation says whether it would have been selected.
 * - The Pack Block comes from the Country Pack serving the relationship's Legal Entity (the port
 *   `journeys.blocks`); a pack without one contributes nothing.
 * - Facts are read through the people port on `date`; a relationship with no facts on the date (a
 *   draft hire) reads every condition as unknown, so its conditional items come out unresolved.
 *
 * Reading it needs `huvela.journeys.view` or `huvela.journeys.configure`, and the viewer's Grant
 * must reach the relationship (it reads the relationship's employment facts); for anyone else the
 * relationship does not exist.
 */
import type { PermissionCode } from '@imans/app-kit';
import { authorize } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { capability, packFor, portFor } from '../../../kernel/country';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type EmploymentFacts, UNKNOWN, people, relationshipFacts } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { EMPTY_BLOCK, type JourneyKind, type PackBlock, primaryReference } from './domain/model';
import { type SelectionCandidate, type TemplateExplanation, composeItems, selectTemplate } from './resolve';
import { JOURNEYS_CONFIGURE, JOURNEYS_MANAGE, JOURNEYS_VIEW, noPermission, notFound, refuse } from './kinds';
import { journeyAction, journeyBlocksPort } from './ports';
import type { ChosenTemplate, JourneySnapshot } from './snapshot';
import { type ActiveTemplate, activeTemplates, previewableTemplate, versionWithTemplate } from './templates';

export interface ResolveInput {
  readonly templateVersionId?: Id | null;
  /** The editor's preview: the template's draft, else its version in force. */
  readonly templateId?: Id | null;
  readonly kind?: JourneyKind | null;
  readonly relationshipId: Id;
  /** The day the facts and conditions are read on (the primary Reference Date at a start). */
  readonly date: LocalDate;
  /** The Reference Dates the run would have; the primary one on `date` when left out. */
  readonly referenceDates?: Readonly<Record<string, LocalDate>> | null;
}

export interface Resolution {
  readonly employment: EmploymentFacts;
  readonly snapshot: JourneySnapshot;
  /** The chosen version opens a `proposed` Journey at once. */
  readonly autoOpen: boolean;
}

interface Forced {
  readonly candidate: SelectionCandidate;
  readonly chosen: ChosenTemplate;
  readonly definition: ActiveTemplate['version']['definition'];
  readonly autoOpen: boolean;
  readonly kind: JourneyKind;
}

async function forcedTemplate(ctx: OperationContext, input: ResolveInput): Promise<Forced | null> {
  if (input.templateVersionId) {
    const { row, version } = await versionWithTemplate(ctx, input.templateVersionId);
    return {
      candidate: { templateId: row.id, versionId: version.id, name: row.name, selection: version.selection, catchAll: row.catchAll },
      chosen: { templateId: row.id, versionId: version.id, number: version.number, name: row.name },
      definition: version.definition,
      autoOpen: version.autoOpen,
      kind: row.kind,
    };
  }
  if (input.templateId) {
    const found = await previewableTemplate(ctx, input.templateId);
    const versionId = found.versionId ?? found.row.id;
    return {
      candidate: { templateId: found.row.id, versionId, name: found.row.name, selection: found.selection, catchAll: found.row.catchAll },
      chosen: { templateId: found.row.id, versionId, number: found.number, name: found.row.name },
      definition: found.definition,
      autoOpen: false,
      kind: found.row.kind,
    };
  }
  return null;
}

function blockFor(entity: { country: string }, kind: JourneyKind, facts: Awaited<ReturnType<typeof relationshipFacts>>[number] | null, on: LocalDate): PackBlock {
  if (capability(entity, journeyBlocksPort, on).level === 'unsupported') return EMPTY_BLOCK;
  const workerCategory = facts && facts.workerCategory !== UNKNOWN ? facts.workerCategory : null;
  return portFor(entity, journeyBlocksPort, on).blockFor({ kind, relationshipKind: facts?.kind ?? null, workerCategory });
}

/** The resolution of a run, without access checks: the caller has made them. */
export async function resolveRun(ctx: OperationContext, input: ResolveInput): Promise<Resolution> {
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw notFound('employment_relationship');
  const forced = await forcedTemplate(ctx, input);
  const kind = forced?.kind ?? input.kind;
  if (!kind) throw refuse('invalid_input', 'kind_required', ['kind']);
  if (input.kind && forced && input.kind !== forced.kind) throw refuse('invalid_input', 'kind_mismatch', ['kind']);
  const on = input.date;
  const facts = (await relationshipFacts(ctx, { on, relationshipIds: [employment.relationshipId] }))[0] ?? null;
  const entity = await getLegalEntity(ctx, { id: employment.legalEntityId });
  const pack = packFor(entity);
  const block = blockFor(entity, kind, facts, on);
  let chosen: ChosenTemplate | null;
  let definition: Forced['definition'] | null;
  let autoOpen: boolean;
  let templateExplanations: readonly TemplateExplanation[];
  if (forced) {
    templateExplanations = selectTemplate([forced.candidate], facts, on).explanations;
    chosen = forced.chosen;
    definition = forced.definition;
    autoOpen = forced.autoOpen;
  }
  else {
    const active = await activeTemplates(ctx, kind);
    const selected = selectTemplate(active.map(({ row, version }): SelectionCandidate => ({
      templateId: row.id, versionId: version.id, name: row.name, selection: version.selection, catchAll: row.catchAll,
    })), facts, on);
    templateExplanations = selected.explanations;
    const found = selected.chosen ? active.find(({ version }) => version.id === selected.chosen!.versionId) ?? null : null;
    chosen = found ? { templateId: found.row.id, versionId: found.version.id, number: found.version.number, name: found.row.name } : null;
    definition = found?.version.definition ?? null;
    autoOpen = found?.version.autoOpen ?? false;
  }
  const references = Object.keys(input.referenceDates ?? { [primaryReference(kind)]: on });
  const composed = composeItems({ block, template: definition, facts, on, references, provided: action => journeyAction(action) !== undefined });
  return {
    employment,
    autoOpen,
    snapshot: {
      kind,
      on,
      template: chosen,
      needsTemplate: chosen === null,
      pack: { code: pack.code, release: pack.release },
      phases: composed.phases,
      items: composed.items,
      explanations: { templates: templateExplanations, items: composed.explanations },
    },
  };
}

/** Refuses a viewer whose Grant does not reach the relationship. */
export async function authorizeAbout(ctx: OperationContext, capabilityCode: PermissionCode, employment: EmploymentFacts): Promise<void> {
  await authorize(ctx, {
    capability: capabilityCode,
    subject: { personId: employment.personId, relationshipId: employment.relationshipId, legalEntityId: employment.legalEntityId },
    classes: ['employment'],
  });
}

/**
 * Refuses, as if it did not exist, a relationship the viewer's Grant does not reach: a read about
 * one subject (the preview, the Holdings) asks the access module as a write would, and a refusal
 * reads as `not_found`, so the read reveals nothing about people outside the population.
 */
export async function readableAbout(ctx: OperationContext, capabilityCode: PermissionCode, employment: EmploymentFacts): Promise<void> {
  try {
    await authorizeAbout(ctx, capabilityCode, employment);
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'no_access') throw notFound('employment_relationship');
    throw error;
  }
}

export const resolve = defineQuery('journeys.resolve', async (ctx, input: ResolveInput): Promise<JourneySnapshot> => {
  const configure = ctx.can(JOURNEYS_CONFIGURE);
  if (!configure && !ctx.can(JOURNEYS_VIEW) && !ctx.can(JOURNEYS_MANAGE)) throw noPermission(JOURNEYS_VIEW);
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw notFound('employment_relationship');
  await readableAbout(ctx, configure ? JOURNEYS_CONFIGURE : JOURNEYS_VIEW, employment);
  return (await resolveRun(ctx, input)).snapshot;
});
