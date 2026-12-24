/**
 * The fact group `pay_placement`, registered with the `people` area's fact-group registry from the
 * group's composition file: `hire`, `job_change`, `pay_change` and `transfer` may carry it (the
 * Movement type table lists it under `may`), and it is called for when the relationship is on
 * payroll. Its value is `{ stepCode, gradeOverride }`; empty means "derive from the Job".
 *
 * - `validate`: the shape (`domain/placement.ts`); an exceptional grade must exist and be active on
 *   the effective date; a Step must be one of the range that the Movement's own values make apply
 *   (its Job, place and hours laid over what is in force). Whether the pay matches the Step is the
 *   review's warning, never an error here.
 * - `apply`, `correct`, `cancel`: the Timeline `compensation.pay_placement` with the Movement (or
 *   the Import Run) as origin.
 * - `read`: the placements of many relationships on a date. `preview`: before and after.
 *
 * The registry's types are the `people` area's ports; this group writes them structurally and the
 * composition file checks the fit, as the `pay` area's `base_pay` does.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type Instant, LocalDate } from '../../../kernel/time';
import type { Origin, TimelineReading } from '../../../kernel/timeline';
import { type PayPlacementFact, shapePlacement } from './domain/placement';
import { allGrades } from './grades';
import { activeOn } from './kinds';
import { ensurePlacementSubject, placementTimeline, readPlacements, rowOf } from './placement-store';
import { answerFor } from './ranges';
import { proposedSubject } from './subjects';

export const PAY_PLACEMENT_GROUP = 'pay_placement';

/** What the registry tells the group about the relationship (a structural subset of the people area's context). */
export interface PlacementContext {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly kind: string;
  readonly effectiveDate: LocalDate;
  readonly earlier?: Readonly<Record<string, unknown>>;
}

interface FactIssue {
  readonly field: readonly string[];
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

const issue = (field: readonly string[], rule: string, params?: Readonly<Record<string, string>>): FactIssue => ({
  field,
  labelKey: `huvela.compensation.structures.errors.${rule}`,
  ...(params ? { params } : {}),
});

/** Validates and shapes a proposed Pay Placement for a relationship on a date. */
export async function validatePlacement(ctx: OperationContext, input: { proposed: unknown; context: PlacementContext }): Promise<{ value: PayPlacementFact; issues: FactIssue[] }> {
  const { context } = input;
  const shaped = shapePlacement(input.proposed);
  const issues = shaped.issues.map(item => issue(item.field, item.rule));
  const value = shaped.value;
  const date = LocalDate.parse(context.effectiveDate);
  if (value.gradeOverride) {
    const grade = (await allGrades(ctx)).find(row => row.id === value.gradeOverride!.gradeId);
    if (!grade) issues.push(issue(['gradeOverride', 'gradeId'], 'grade_unknown'));
    else if (!activeOn(grade, date)) issues.push(issue(['gradeOverride', 'gradeId'], 'grade_inactive'));
  }
  if (value.stepCode !== null && issues.length === 0) {
    const subject = await proposedSubject(ctx, {
      relationshipId: context.relationshipId,
      legalEntityId: context.legalEntityId,
      kind: context.kind,
      date,
      changes: context.earlier ?? {},
      payPlacement: value,
    });
    const range = (await answerFor(ctx, [subject], date)).get(subject.key);
    if (!range || range.status === 'none') issues.push(issue(['stepCode'], 'step_without_range'));
    else if (!range.steps.some(step => step.code === value.stepCode)) issues.push(issue(['stepCode'], 'step_unknown', { step: value.stepCode, grade: range.grade.code }));
  }
  return { value, issues };
}

async function writePlacement(
  ctx: CommandContext,
  input: { relationshipId: Id; value: PayPlacementFact; from: LocalDate; origin: Origin; kind?: 'change' | 'correction'; reason?: string | null },
): Promise<{ readonly rowId: Id }> {
  const from = LocalDate.parse(input.from);
  await ensurePlacementSubject(ctx, input.relationshipId, from);
  const value = rowOf(input.value);
  const written = input.kind === 'correction'
    ? await placementTimeline.correct(ctx, { subjectId: input.relationshipId, from, value, reason: input.reason ?? '', origin: input.origin })
    : await placementTimeline.change(ctx, { subjectId: input.relationshipId, from, value, origin: input.origin, ...(input.reason ? { reason: input.reason } : {}) });
  return { rowId: written.id };
}

/** The placements of many relationships on a date. */
export async function readPlacement(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly date: LocalDate; readonly asKnownAt?: Instant }): Promise<ReadonlyMap<Id, TimelineReading<PayPlacementFact>>> {
  return readPlacements(ctx, { relationshipIds: input.relationshipIds, date: LocalDate.parse(input.date), ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
}

/** What the Movement form and the career history show: the Step, and the exceptional grade's reason. */
function previewOf(before: PayPlacementFact | null, after: PayPlacementFact): readonly { readonly field: string; readonly before: unknown; readonly after: unknown }[] {
  const entries = [
    { field: 'stepCode', before: before?.stepCode ?? null, after: after.stepCode },
    { field: 'gradeOverride', before: before?.gradeOverride?.reason ?? null, after: after.gradeOverride?.reason ?? null },
  ];
  return entries.filter(entry => before === null || entry.before !== entry.after);
}

/** The fact group as the registry takes it; called for when the relationship is on payroll. */
export const payPlacementGroup = {
  id: PAY_PLACEMENT_GROUP,
  dataClass: 'compensation' as const,
  labelKey: 'huvela.compensation.structures.placement.group',
  timeline: placementTimeline.name,
  calledFor: (traits: { readonly onPayroll: boolean }): boolean => traits.onPayroll,
  validate: (ctx: OperationContext, input: { readonly before: PayPlacementFact | null; readonly proposed: unknown; readonly context: PlacementContext }) =>
    validatePlacement(ctx, { proposed: input.proposed, context: input.context }),
  apply: (ctx: CommandContext, input: { readonly relationshipId: Id; readonly value: PayPlacementFact; readonly effectiveDate: LocalDate; readonly origin: Origin; readonly reason?: string | null }) =>
    writePlacement(ctx, { relationshipId: input.relationshipId, value: input.value, from: input.effectiveDate, origin: input.origin, reason: input.reason ?? null }),
  correct: (ctx: CommandContext, input: { readonly relationshipId: Id; readonly value: PayPlacementFact; readonly from: LocalDate; readonly reason: string; readonly movementId: Id }) =>
    writePlacement(ctx, { relationshipId: input.relationshipId, value: input.value, from: input.from, origin: { movementId: input.movementId }, kind: 'correction', reason: input.reason }),
  cancel: (ctx: CommandContext, input: { readonly relationshipId: Id; readonly effectiveDate: LocalDate; readonly reason: string }) =>
    placementTimeline.cancelFuture(ctx, { subjectId: input.relationshipId, from: LocalDate.parse(input.effectiveDate), reason: input.reason }).then(() => undefined),
  read: readPlacement,
  preview: previewOf,
};
