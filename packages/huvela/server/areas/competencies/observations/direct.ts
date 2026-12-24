/**
 * Direct assessments (ADR 0120 amending ADR 0103): the second source of `recordAssessments`, beside
 * the released review result.
 *
 * - Who: the current line manager of the relationship (an Acting Manager for the period), or a
 *   holder of `huvela.competencies.assess` whose Grant covers the relationship and the class
 *   `performance`. Never about oneself, under any rule. A manager further up the line is refused:
 *   the reporting-line rule reaches the whole line, so the direct manager is checked here.
 * - What: only competencies whose current version is of kind `knowledge` or `skill` (a competency
 *   with no kind cannot be assessed directly), on the competency's own scale, each with a note.
 * - When: on a date no later than today, while the relationship is in force, and never while a
 *   review of the relationship is being concluded (`registerReviewConclusionWatch`; absent:
 *   allowed).
 * - The person sees it at once (the class `performance` is released to them on the library's
 *   Permission), is notified, and may answer once (`respondToAssessment`). Each call is one source
 *   (`direct`, its own id, version 1); the latest assessment by date gives the level, whatever its
 *   source. It never enters a review's Computed Value, Result Document or Talent Matrix: those are
 *   `performance`'s and read only released review results.
 */
import { and, eq } from 'drizzle-orm';
import { REPORTING_LINE_RULE, accessContext, authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { type Instant, LocalDate } from '../../../kernel/time';
import { assessmentRecorded } from '../events';
import { actorLabel, competenciesToday, competencyAssessmentKind, notFound, refuse } from '../kinds';
import { competencyVersionsById, currentVersions } from '../library';
import { scaleVersionsById } from '../scales';
import { competenciesAssessment } from '../schema';
import { ASSESS_CAPABILITY, DIRECT_KINDS, NOTE_MAX, directAssessmentType } from './kinds';
import { ownPerson } from './observations';
import { reviewConclusionWatch } from './ports';

export interface DirectAssessmentInput {
  readonly source: { readonly kind: 'direct' };
  readonly relationshipId: Id;
  /** Default: today; never later. */
  readonly assessedOn?: LocalDate | null;
  /** One entry per competency, each with its note. */
  readonly levels: readonly { readonly competencyVersionId: Id; readonly level: number; readonly note: string }[];
}

export interface DirectAssessmentRecorded {
  readonly source: { readonly kind: 'direct'; readonly id: Id; readonly version: number };
  readonly relationshipId: Id;
  readonly assessmentIds: readonly Id[];
  readonly written: boolean;
}

const notLineManager = () => new HuvelaError('no_access', {
  i18nKey: 'huvela.competencies.errors.direct_not_line_manager',
  message: 'competencies: only the current line manager assesses directly through the reporting line',
  details: { rule: 'competencies.direct_not_line_manager' },
});

function requiredText(value: string | null | undefined, field: readonly (string | number)[], rule: string): string {
  const text = value?.trim() ?? '';
  if (text === '') throw refuse('invalid_input', rule, field);
  if (text.length > NOTE_MAX) throw refuse('invalid_input', 'note_too_long', field, { max: String(NOTE_MAX) });
  return text;
}

/** Records a direct assessment, as the module's comment says. Called by `recordAssessments`. */
export async function recordDirect(ctx: CommandContext, input: DirectAssessmentInput): Promise<DirectAssessmentRecorded> {
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw notFound('employment_relationship');
  const today = competenciesToday(ctx);
  if (LocalDate.isAfter(employment.start, today) || (employment.end !== null && !LocalDate.isAfter(employment.end, today))) {
    throw refuse('domain_rule_violated', 'relationship_not_in_force', ['relationshipId']);
  }
  const access = await accessContext(ctx);
  if (access.personId !== null && access.personId === employment.personId) throw refuse('domain_rule_violated', 'direct_about_oneself', ['relationshipId']);
  const decision = await authorize(ctx, {
    capability: ASSESS_CAPABILITY,
    subject: { personId: employment.personId, relationshipId: employment.relationshipId, legalEntityId: employment.legalEntityId },
    classes: ['performance'],
  });
  if ('rule' in decision.allowedBy && decision.allowedBy.rule === REPORTING_LINE_RULE) {
    const manager = await people(ctx).managerOf(ctx, { relationshipId: employment.relationshipId, on: today });
    const managing = [manager.relationshipId, manager.substantiveRelationshipId].filter((id): id is Id => id !== null);
    if (!managing.some(id => access.relationshipIds.includes(id))) throw notLineManager();
  }
  const watch = reviewConclusionWatch();
  if (watch && await watch.concluding(ctx, { relationshipId: employment.relationshipId })) {
    throw refuse('domain_rule_violated', 'review_being_concluded', ['relationshipId']);
  }

  const assessedOn = input.assessedOn ? LocalDate.parse(input.assessedOn) : today;
  if (LocalDate.isAfter(assessedOn, today)) throw refuse('invalid_input', 'date_in_future', ['assessedOn']);
  if (LocalDate.isBefore(assessedOn, employment.start)) throw refuse('invalid_input', 'date_before_relationship', ['assessedOn']);
  if (input.levels.length === 0) throw refuse('invalid_input', 'levels_required', ['levels']);

  const versions = await competencyVersionsById(ctx, input.levels.map(entry => entry.competencyVersionId));
  const current = await currentVersions(ctx, [...versions.values()].map(version => version.competencyId));
  const scales = await scaleVersionsById(ctx, [...versions.values()].map(version => version.scaleVersionId));
  const sourceId = newId();
  const now = ctx.clock.now();
  const seen = new Set<Id>();
  const values = input.levels.map((entry, index) => {
    const version = versions.get(entry.competencyVersionId);
    const found = version ? current.get(version.competencyId) : undefined;
    if (!version || !found) throw refuse('invalid_input', 'competency_version_unknown', ['levels', index, 'competencyVersionId']);
    if (found.competency.state !== 'active') throw refuse('domain_rule_violated', 'competency_retired', ['levels', index, 'competencyVersionId']);
    if (found.version.id !== version.id) throw refuse('domain_rule_violated', 'competency_version_outdated', ['levels', index, 'competencyVersionId']);
    if (version.kind === null) throw refuse('domain_rule_violated', 'direct_kind_missing', ['levels', index, 'competencyVersionId']);
    if (!DIRECT_KINDS.includes(version.kind)) throw refuse('domain_rule_violated', 'direct_kind_not_allowed', ['levels', index, 'competencyVersionId']);
    const scale = scales.get(version.scaleVersionId);
    if (!scale) throw refuse('invalid_input', 'scale_unknown', ['levels', index, 'competencyVersionId']);
    if (!Number.isInteger(entry.level) || entry.level < 1 || entry.level > scale.levels.length) {
      throw refuse('invalid_input', 'level_beyond_scale', ['levels', index, 'level'], { max: String(scale.levels.length) });
    }
    if (seen.has(version.competencyId)) throw refuse('invalid_input', 'duplicate_competency', ['levels', index, 'competencyVersionId']);
    seen.add(version.competencyId);
    return {
      id: newId(),
      organizationId: ctx.organization.id,
      personId: employment.personId,
      relationshipId: employment.relationshipId,
      legalEntityId: employment.legalEntityId,
      competencyId: version.competencyId,
      competencyVersionId: version.id,
      scaleVersionId: scale.id,
      level: entry.level,
      assessedOn,
      sourceKind: 'direct' as const,
      sourceId,
      sourceVersion: 1,
      recordedAt: now,
      recordedBy: actorLabel(ctx),
      note: requiredText(entry.note, ['levels', index, 'note'], 'note_required'),
      authorPersonId: access.personId,
    };
  });
  await ctx.tx.insert(competenciesAssessment).values(values);

  const first = values[0]!;
  const subject = { kind: competencyAssessmentKind, id: first.id, legalEntityId: employment.legalEntityId, personId: employment.personId, employmentRelationshipId: employment.relationshipId };
  await recordAuditEvent(ctx, { action: 'competencies.assessment.recorded', subject });
  await publish(ctx, assessmentRecorded, {
    subject: { kind: competencyAssessmentKind, id: first.id },
    legalEntityId: employment.legalEntityId,
    data: { relationshipId: employment.relationshipId, personId: employment.personId, legalEntityId: employment.legalEntityId, sourceKind: 'direct', sourceId, sourceVersion: 1, assessedOn },
  });
  await emit(ctx, {
    type: directAssessmentType,
    recipients: [{ personId: employment.personId }],
    subject: { kind: competencyAssessmentKind, id: first.id, personId: employment.personId, relationshipId: employment.relationshipId, legalEntityId: employment.legalEntityId },
    params: { assessedOn },
    key: `competencies.direct:${sourceId}`,
  });
  return { source: { kind: 'direct', id: sourceId, version: 1 }, relationshipId: employment.relationshipId, assessmentIds: values.map(row => row.id), written: true };
}

export interface AssessmentResponse {
  readonly assessmentId: Id;
  readonly response: string;
  readonly respondedAt: Instant;
}

/** The assessed person answers a direct assessment about them, once. */
export const respondToAssessment = defineCommand('competencies.respondToAssessment', async (ctx, input: { assessmentId: Id; response: string }): Promise<AssessmentResponse> => {
  const personId = await ownPerson(ctx, ['performance']);
  const [row] = await ctx.tx.select().from(competenciesAssessment)
    .where(and(eq(competenciesAssessment.organizationId, ctx.organization.id), eq(competenciesAssessment.id, input.assessmentId)))
    .for('update');
  if (!row || row.personId !== personId || row.withdrawnAt !== null) throw notFound('competency_assessment');
  if (row.sourceKind !== 'direct') throw refuse('domain_rule_violated', 'response_only_direct', ['assessmentId']);
  if (row.response !== null) throw refuse('domain_rule_violated', 'already_responded', ['response']);
  const response = requiredText(input.response, ['response'], 'response_required');
  const respondedAt = ctx.clock.now();
  await ctx.tx.update(competenciesAssessment).set({ response, respondedAt }).where(eq(competenciesAssessment.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'competencies.assessment.responded',
    subject: { kind: competencyAssessmentKind, id: row.id, legalEntityId: row.legalEntityId, personId: row.personId, employmentRelationshipId: row.relationshipId },
  });
  return { assessmentId: row.id, response, respondedAt };
});
