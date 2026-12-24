/**
 * Planned Positions from People Budget lines (O3; ADR 0164). With position management on, "create
 * planned Positions for the gap" is an explicit action: one `planned` Position per budget line
 * (unit, Job, Legal Entity, full-time equivalents, month), each keeping the budget version and line
 * it came from as opaque references, so that the Workforce Bridge can set planned against filled.
 * Never automatic, and refused while position management is off (ADR 0017).
 *
 * Hidden here:
 * - Idempotency per budget line: a line that already gave a Position returns that Position and
 *   writes nothing, whatever the call's other lines do; a line repeated in one call is refused.
 * - The Establishment: the line's own when it names one (of the line's Legal Entity), otherwise the
 *   Legal Entity's head office active on the line's month, otherwise its only active Establishment;
 *   more than one candidate without a head office is refused.
 * - The number (the backfill's `P-` series), the title (the Job's on the line's date) and every rule
 *   of a new Position (`createPosition`): a refusal names the line (`lines.<n>.<field>`).
 * - The whole call is one transaction: one refused line saves nothing.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { type EstablishmentView, listEstablishments } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { resolveStructure } from '../structure/resolve';
import { orgSetting } from '../structure/schema';
import { orgSettingKind } from '../structure/settings';
import { numberer } from './backfill';
import { capacityText } from './domain/capacity';
import { refusePosition } from './kinds';
import { createPosition, requirePositionManagement } from './positions';
import { orgPosition } from './schema';

/** The most lines one call accepts. */
export const PLANNED_POSITIONS_MAX_LINES = 500;
const REF_MAX = 200;

/** One People Budget line to plan a Position for. */
export interface PlannedPositionLine {
  /** The budget line's id, opaque to `org`; at most one Position per line. */
  readonly budgetLineRef: string;
  readonly unitId: Id;
  readonly jobId: Id;
  readonly legalEntityId: Id;
  /** The line's planned full-time equivalents: the Position's capacity (positive). */
  readonly fte: string | number;
  /** The first day of the line's month: the day the Position exists from. */
  readonly from: LocalDate;
  /** An Establishment of the Legal Entity; omitted: its head office, or its only one. */
  readonly establishmentId?: Id | null;
}

export interface PlannedPositionsInput {
  /** The approved People Budget version the lines belong to, opaque to `org`. */
  readonly budgetVersionRef: string;
  readonly lines: readonly PlannedPositionLine[];
}

export interface PlannedPositions {
  /** One per line, in the lines' order: the Position created, or the one the line already gave. */
  readonly positionIds: readonly Id[];
  /** How many of them this call created (0 on a repeated call). */
  readonly created: number;
}

const lineField = (index: number, field: string) => ['lines', String(index), field];

function reference(value: unknown, field: readonly string[]): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '' || text.length > REF_MAX) throw refusePosition('invalid_input', 'budget_ref_invalid', field);
  return text;
}

/** A refusal of `createPosition` re-addressed to the line it came from. */
function atLine(error: unknown, index: number, budgetLineRef: string): unknown {
  if (!HuvelaError.is(error)) return error;
  const details = error.details as { issues?: readonly { path: readonly (string | number)[]; code: string; message: string }[]; rule?: string } | undefined;
  const issues = details?.issues?.map(issue => ({ ...issue, path: ['lines', String(index), ...issue.path.map(String)] }));
  return new HuvelaError(error.code, {
    i18nKey: error.i18nKey,
    params: { ...error.params, line: budgetLineRef },
    message: error.message,
    details: issues ? { ...details, issues } : details,
    cause: error,
  });
}

/** The Establishment a line's Position is placed in, or a refusal naming the line. */
function establishmentFor(line: PlannedPositionLine, index: number, places: readonly EstablishmentView[]): Id {
  if (line.establishmentId) {
    const named = places.find(place => place.id === line.establishmentId);
    if (!named) throw refusePosition('domain_rule_violated', 'establishment_of_another_legal_entity', lineField(index, 'establishmentId'));
    return named.id;
  }
  const active = places.filter(place => place.active);
  const heads = active.filter(place => place.headOffice);
  const chosen = heads.length === 1 ? heads[0] : active.length === 1 ? active[0] : undefined;
  if (!chosen) {
    throw refusePosition('domain_rule_violated', 'establishment_unresolved', lineField(index, 'establishmentId'), { count: String(active.length) });
  }
  return chosen.id;
}

/**
 * Creates one `planned` Position per People Budget line, idempotent per line. Refused while position
 * management is off. Returns the Positions in the lines' order and how many it created.
 */
export const createPlannedPositions = defineCommand('org.createPlannedPositions', async (ctx: CommandContext, input: PlannedPositionsInput): Promise<PlannedPositions> => {
  await requirePositionManagement(ctx);
  const versionRef = reference(input.budgetVersionRef, ['budgetVersionRef']);
  const { lines } = input;
  if (lines.length === 0) throw refusePosition('invalid_input', 'budget_lines_empty', ['lines']);
  if (lines.length > PLANNED_POSITIONS_MAX_LINES) {
    throw refusePosition('invalid_input', 'budget_lines_too_many', ['lines'], { max: String(PLANNED_POSITIONS_MAX_LINES) });
  }
  const refs = lines.map((line, index) => reference(line.budgetLineRef, lineField(index, 'budgetLineRef')));
  const repeated = refs.findIndex((ref, index) => refs.indexOf(ref) !== index);
  if (repeated >= 0) throw refusePosition('invalid_input', 'budget_line_repeated', lineField(repeated, 'budgetLineRef'), { line: refs[repeated] ?? '' });

  const planned = await ctx.tx.select({ id: orgPosition.id, lineRef: orgPosition.budgetLineRef }).from(orgPosition)
    .where(and(eq(orgPosition.organizationId, ctx.organization.id), inArray(orgPosition.budgetLineRef, refs)));
  const existing = new Map(planned.flatMap(row => (row.lineRef === null ? [] : [[row.lineRef, row.id] as const])));

  const next = await numberer(ctx);
  const establishments = new Map<string, readonly EstablishmentView[]>();
  const positionIds: Id[] = [];
  const createdIds: { id: Id; lineRef: string }[] = [];
  for (const [index, line] of lines.entries()) {
    const lineRef = refs[index]!;
    const found = existing.get(lineRef);
    if (found) {
      positionIds.push(found);
      continue;
    }
    const capacity = capacityText(line.fte);
    if (capacity === null) throw refusePosition('invalid_input', 'capacity_invalid', lineField(index, 'fte'), { line: lineRef });
    const placesKey = `${line.legalEntityId}|${line.from}`;
    const places = establishments.get(placesKey) ?? await listEstablishments(ctx, { legalEntityId: line.legalEntityId, on: line.from, includeInactive: true });
    establishments.set(placesKey, places);
    const establishmentId = establishmentFor(line, index, places);
    const titles = await resolveStructure(ctx, { on: line.from, jobIds: [line.jobId] });
    const id = newId();
    try {
      await createPosition(ctx, id, {
        number: next(),
        title: titles.jobs[line.jobId]?.label ?? String(line.jobId),
        unitId: line.unitId,
        jobId: line.jobId,
        establishmentId,
        capacity,
        state: 'planned',
        validFrom: line.from,
      }, { versionRef, lineRef });
    }
    catch (error) {
      throw atLine(error, index, lineRef);
    }
    positionIds.push(id);
    createdIds.push({ id, lineRef });
  }

  const [setting] = await ctx.tx.select({ id: orgSetting.id }).from(orgSetting).where(eq(orgSetting.organizationId, ctx.organization.id));
  await recordAuditEvent(ctx, {
    action: 'org.positions.planned',
    subject: { kind: orgSettingKind, id: setting!.id },
    reason: `budget version ${versionRef}: created ${createdIds.length}, already planned ${lines.length - createdIds.length}`,
    changes: createdIds.map(item => ({
      table: orgPosition,
      id: item.id,
      fields: [{ column: orgPosition.budgetVersionRef, to: versionRef }, { column: orgPosition.budgetLineRef, to: item.lineRef }],
    })),
  });
  return { positionIds, created: createdIds.length };
});
