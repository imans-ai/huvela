/**
 * The Working-time Arrangement as a fact group of the Employment Relationship (ADR 0015 item 1),
 * registered with the people area's registry under the code `worktime.arrangement`, the name the
 * people Movement type table gives it on `hire`, `transfer` and `contract_change`. It is written
 * only by a Movement (or an Import Run); a change of Control Mode is a `contract_change`.
 *
 * Its value: the Work Schedule version, a Crew or an own anchor date, the Control Mode and its
 * basis, the regime basis, the Hour Bank Plan version and its basis, and an optional time zone.
 * Weekly hours stay in contract terms and are never copied here. A relationship whose traits do not
 * track time is not asked for one (`calledFor`).
 *
 * Validation, in order: the shape; the schedule (named, else the one in force, else the
 * Organization's standard schedule, which a hire falls back to and which is made on first use);
 * the Crew (active on the date, at the Establishment the same Movement places the person in); then
 * the Country Pack's `validateArrangement`, whose `block` findings refuse the Movement (12x36
 * without a regime basis, exception mode without a basis in Brazil). Warnings cannot travel with a
 * Movement (a group returns issues only): the Time tab shows them.
 */
import { and, eq } from 'drizzle-orm';
import type { DataClass } from '../../../db/schema/columns';
import { portFor } from '../../../kernel/country';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type Instant, LocalDate, TimeZone } from '../../../kernel/time';
import type { Origin, TimelineReading } from '../../../kernel/timeline';
import { ensureStandardSchedule, findScheduleVersion, templateContents } from './catalogue';
import { contractViewOf, resolveParameterValues } from './checks';
import { CONTROL_MODES, type ControlMode } from './domain/expected';
import { defaultAnchor, weeklySeconds } from './domain/schedules';
import { type ArrangementCheck, type ArrangementFinding, type ArrangementRules, arrangementsPort, registeredFunctionBonusSource } from './ports';
import { BASIS_KINDS, type Basis, worktimeCrew } from './schema';
import { arrangementTimeline } from './timelines';

/** The code of the fact group, as the people Movement type table names it. */
export const ARRANGEMENT_GROUP = 'worktime.arrangement';

const KEY = 'huvela.worktime.arrangements';

/**
 * The Arrangement as the group validates, stores and reads it. `scheduleVersionId` is `null` only
 * in a validated value that falls back to the standard schedule before it exists; applying makes
 * it, so a stored Arrangement always names a version.
 */
export interface ArrangementFact {
  readonly scheduleVersionId: Id | null;
  readonly crewId: Id | null;
  readonly anchorDate: LocalDate | null;
  readonly controlMode: ControlMode;
  readonly controlBasis: Basis | null;
  readonly regimeBasis: Basis | null;
  readonly hourBankPlanVersionId: Id | null;
  readonly hourBankBasis: Basis | null;
  readonly timeZone: TimeZone | null;
}

/** What a Movement form or an import proposes. Every field is optional on a change: what is left out stays. */
export interface ArrangementInput {
  /** A Work Schedule: its current version is pinned. */
  readonly scheduleId?: Id | null;
  /** A schedule version, for an import that names one exactly (and for a draft hire confirmed later). */
  readonly scheduleVersionId?: Id | null;
  readonly crewId?: Id | null;
  readonly anchorDate?: string | null;
  readonly controlMode?: ControlMode | null;
  readonly controlBasis?: Basis | null;
  readonly regimeBasis?: Basis | null;
  readonly hourBankPlanVersionId?: Id | null;
  readonly hourBankBasis?: Basis | null;
  readonly timeZone?: string | null;
}

/*
 * The shapes of the people area's fact-group registry this group fills (`FactGroup` in its
 * `ports.ts`), restated structurally: an area reaches another only through its entry point, and the
 * composition file registers the group with `registerFactGroup`, where the compiler checks them.
 */

interface FactIssue {
  readonly field: readonly string[];
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

type FactReading<V> = TimelineReading<V> | { readonly state: 'not_applicable' };

interface GroupContext {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly country: string;
  readonly kind: string;
  readonly traits: { readonly tracksTime: boolean };
  readonly movementType: string;
  readonly effectiveDate: LocalDate;
  readonly earlier?: Readonly<Record<string, unknown>>;
}

interface ArrangementGroup {
  readonly id: string;
  readonly dataClass: DataClass;
  readonly labelKey: string;
  readonly timeline: string;
  calledFor(traits: { readonly tracksTime: boolean }): boolean;
  validate(ctx: OperationContext, input: { readonly before: ArrangementFact | null; readonly proposed: unknown; readonly context: GroupContext }): Promise<{ readonly value: ArrangementFact; readonly issues: readonly FactIssue[] }>;
  apply(ctx: CommandContext, input: { readonly relationshipId: Id; readonly value: ArrangementFact; readonly effectiveDate: LocalDate; readonly origin: Origin; readonly reason?: string | null }): Promise<{ readonly rowId: Id }>;
  correct(ctx: CommandContext, input: { readonly relationshipId: Id; readonly value: ArrangementFact; readonly from: LocalDate; readonly reason: string; readonly movementId: Id }): Promise<{ readonly rowId: Id }>;
  cancel(ctx: CommandContext, input: { readonly relationshipId: Id; readonly effectiveDate: LocalDate; readonly reason: string }): Promise<void>;
  read(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly date: LocalDate; readonly asKnownAt?: Instant }): Promise<ReadonlyMap<Id, FactReading<ArrangementFact>>>;
  preview(before: ArrangementFact | null, after: ArrangementFact): readonly { readonly field: string; readonly before: unknown; readonly after: unknown }[];
  historyLabel(value: ArrangementFact): readonly { readonly key: string }[];
}

const issue = (field: readonly string[], rule: string): FactIssue => ({ field, labelKey: `${KEY}.errors.${rule}` });
const objectOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});
const idOf = (value: unknown): Id | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() as Id : null);
/** A given field (even `null`) wins over the value in force, which wins over the fallback. */
const pick = <T>(given: T | undefined, before: T | undefined, fallback: T): T => (given !== undefined ? given : before !== undefined ? before : fallback);

function basisOf(value: unknown, field: string, issues: FactIssue[]): Basis | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const basis = objectOf(value);
  const kind = basis.kind;
  if (typeof kind !== 'string' || !(BASIS_KINDS as readonly string[]).includes(kind) || idOf(basis.ref) === null) {
    issues.push(issue([field], 'basis_shape'));
    return null;
  }
  return {
    kind: kind as Basis['kind'],
    ref: idOf(basis.ref)!,
    reasonCode: typeof basis.reasonCode === 'string' && basis.reasonCode.trim() ? basis.reasonCode.trim().slice(0, 40) : null,
    note: typeof basis.note === 'string' && basis.note.trim() ? basis.note.trim().slice(0, 500) : null,
  };
}

/** The pack's findings about a value, or none when the pack cannot answer (an unsupported country). */
export async function packFindings(ctx: OperationContext, input: {
  country: string;
  date: LocalDate;
  value: Pick<ArrangementFact, 'controlMode' | 'controlBasis' | 'regimeBasis'>;
  scheduleVersionId: Id;
  contract: ArrangementCheck['contract'];
  /** `null`: resolve nothing (a hire's relationship is a draft); the pack uses its own values. */
  relationshipId: Id | null;
}): Promise<readonly ArrangementFinding[]> {
  const schedule = await findScheduleVersion(ctx, { versionId: input.scheduleVersionId });
  if (!schedule) return [];
  let rules: ArrangementRules;
  try {
    rules = portFor({ country: input.country }, arrangementsPort, input.date);
  }
  catch {
    return [];
  }
  const templates = await templateContents(ctx, schedule.content);
  const parameters = input.relationshipId === null
    ? { values: {}, unresolved: [] }
    : await resolveParameterValues(ctx, { relationshipId: input.relationshipId, date: input.date, keys: rules.parameters });
  const basis = (value: Basis | null) => (value ? { kind: value.kind, reasonCode: value.reasonCode } : null);
  const bonus = registeredFunctionBonusSource();
  const functionBonus = input.relationshipId === null || bonus === null ? null : await bonus(ctx, { relationshipId: input.relationshipId, date: input.date });
  return rules.validateArrangement({
    date: input.date,
    controlMode: input.value.controlMode,
    controlBasis: basis(input.value.controlBasis),
    regimeBasis: basis(input.value.regimeBasis),
    schedule: { content: schedule.content, weeklySeconds: weeklySeconds(schedule.content, templates) },
    templates,
    contract: input.contract,
    transition: null,
    functionBonus,
  }, parameters);
}

/** The value as stored, without the defaults of an old row. */
function stored(value: ArrangementFact): ArrangementFact {
  return {
    scheduleVersionId: value.scheduleVersionId,
    crewId: value.crewId,
    anchorDate: value.anchorDate,
    controlMode: value.controlMode,
    controlBasis: value.controlBasis ?? null,
    regimeBasis: value.regimeBasis ?? null,
    hourBankPlanVersionId: value.hourBankPlanVersionId,
    hourBankBasis: value.hourBankBasis ?? null,
    timeZone: value.timeZone,
  };
}

/** The value with its schedule version: the standard schedule's, made now if it does not exist yet. */
async function withSchedule(ctx: CommandContext, value: ArrangementFact): Promise<ArrangementFact & { scheduleVersionId: Id }> {
  if (value.scheduleVersionId !== null) return { ...stored(value), scheduleVersionId: value.scheduleVersionId };
  const standard = await ensureStandardSchedule(ctx);
  const anchorDate = value.crewId === null && value.anchorDate === null ? null : value.anchorDate;
  return { ...stored(value), anchorDate, scheduleVersionId: standard.versionId };
}

/** Whether a proposal names anything beyond what an empty step validates to. */
async function namesSomething(ctx: OperationContext, input: ArrangementInput): Promise<boolean> {
  if (input.scheduleId || input.crewId || (input.controlMode && input.controlMode !== 'punch')) return true;
  const versionId = idOf(input.scheduleVersionId);
  if (versionId === null) return false;
  const standard = await findScheduleVersion(ctx, { builtin: 'standard' });
  return standard === null || standard.versionId !== versionId;
}

export const arrangementGroup: ArrangementGroup = {
  id: ARRANGEMENT_GROUP,
  dataClass: 'employment',
  labelKey: `${KEY}.group`,
  timeline: arrangementTimeline.name,
  calledFor: traits => traits.tracksTime,
  async validate(ctx, { before, proposed, context }) {
    const issues: FactIssue[] = [];
    const input = objectOf(proposed) as ArrangementInput;
    // The hire form sends every registered step, an empty value included: only a proposal that
    // names something is refused for a relationship whose traits do not track time. What an empty
    // step validates to (the standard schedule, `punch`) is not named, so a draft hire's stored
    // value passes again when the hire is confirmed.
    if (!context.traits.tracksTime && await namesSomething(ctx, input)) issues.push(issue([], 'not_tracked'));

    const scheduleVersionId = idOf(input.scheduleVersionId);
    const scheduleId = idOf(input.scheduleId);
    const schedule = scheduleVersionId
      ? await findScheduleVersion(ctx, { versionId: scheduleVersionId })
      : scheduleId
        ? await findScheduleVersion(ctx, { scheduleId })
        : before?.scheduleVersionId
          ? await findScheduleVersion(ctx, { versionId: before.scheduleVersionId })
          : await findScheduleVersion(ctx, { builtin: 'standard' });
    const fallsBackToStandard = !scheduleVersionId && !scheduleId && !before?.scheduleVersionId;
    if (!schedule && !fallsBackToStandard) issues.push(issue(['scheduleId'], 'schedule_not_found'));
    else if (schedule && schedule.legalEntityId !== null && schedule.legalEntityId !== context.legalEntityId) {
      issues.push(issue(['scheduleId'], 'schedule_other_entity'));
    }
    else if (schedule && scheduleId && !schedule.active) issues.push(issue(['scheduleId'], 'schedule_inactive'));

    const crewId = pick(input.crewId === undefined ? undefined : idOf(input.crewId), before?.crewId, null);
    if (crewId) {
      const [crew] = await ctx.tx.select().from(worktimeCrew).where(and(eq(worktimeCrew.organizationId, ctx.organization.id), eq(worktimeCrew.id, crewId))).limit(1);
      const placed = idOf(objectOf(context.earlier?.work_setting).establishmentId);
      if (!crew) issues.push(issue(['crewId'], 'crew_not_found'));
      else if (LocalDate.isAfter(crew.activeFrom, context.effectiveDate) || (crew.activeUntil !== null && !LocalDate.isAfter(crew.activeUntil, context.effectiveDate))) {
        issues.push(issue(['crewId'], 'crew_inactive'));
      }
      else if (placed && crew.establishmentId !== placed) issues.push(issue(['crewId'], 'crew_other_establishment'));
    }

    // A cycle needs a day 0: the Crew's anchor, else the Arrangement's own (given, kept, or the default).
    const content = schedule?.content ?? null;
    let anchorDate: LocalDate | null = null;
    if (!crewId && (content === null || content.kind === 'pattern')) {
      const length = content?.kind === 'pattern' ? content.cycle.length : 7;
      let given: LocalDate | null | undefined;
      if (typeof input.anchorDate === 'string' && input.anchorDate !== '') {
        try {
          given = LocalDate.parse(input.anchorDate);
        }
        catch {
          issues.push(issue(['anchorDate'], 'anchor_date'));
        }
      }
      const kept = scheduleId || scheduleVersionId ? undefined : before?.anchorDate ?? undefined;
      anchorDate = given ?? kept ?? defaultAnchor(length, context.effectiveDate);
    }

    const mode = pick(input.controlMode ?? undefined, before?.controlMode, 'punch' as ControlMode);
    if (!(CONTROL_MODES as readonly string[]).includes(mode)) issues.push(issue(['controlMode'], 'control_mode'));
    const controlMode: ControlMode = (CONTROL_MODES as readonly string[]).includes(mode) ? mode : 'punch';
    const controlBasis = pick(basisOf(input.controlBasis, 'controlBasis', issues), before?.controlBasis ?? undefined, null);
    const regimeBasis = pick(basisOf(input.regimeBasis, 'regimeBasis', issues), before?.regimeBasis ?? undefined, null);
    const hourBankBasis = pick(basisOf(input.hourBankBasis, 'hourBankBasis', issues), before?.hourBankBasis ?? undefined, null);
    const hourBankPlanVersionId = pick(input.hourBankPlanVersionId === undefined ? undefined : idOf(input.hourBankPlanVersionId), before?.hourBankPlanVersionId, null);
    let timeZone: TimeZone | null = before?.timeZone ?? null;
    if (input.timeZone !== undefined) {
      try {
        timeZone = input.timeZone === null || input.timeZone === '' ? null : TimeZone.parse(input.timeZone);
      }
      catch {
        issues.push(issue(['timeZone'], 'time_zone'));
      }
    }

    const value: ArrangementFact = {
      scheduleVersionId: schedule?.versionId ?? null,
      crewId,
      anchorDate,
      controlMode,
      controlBasis: controlMode === 'punch' ? null : controlBasis,
      regimeBasis,
      hourBankPlanVersionId,
      hourBankBasis: hourBankPlanVersionId ? hourBankBasis : null,
      timeZone,
    };

    // The pack checks working time only where it is tracked: an empty step sent for an officer or a
    // director carries the standard schedule and nothing to control.
    if (schedule && issues.length === 0 && context.traits.tracksTime) {
      const contract = await contractViewOf(ctx, { relationshipId: context.relationshipId, date: context.effectiveDate, kind: context.kind, earlier: context.earlier });
      const findings = await packFindings(ctx, {
        country: context.country,
        date: context.effectiveDate,
        value,
        scheduleVersionId: schedule.versionId,
        contract,
        relationshipId: context.movementType === 'hire' ? null : context.relationshipId,
      });
      for (const finding of findings) {
        if (finding.severity !== 'block') continue;
        issues.push({ field: [...finding.field], labelKey: `${KEY}.findings.${finding.code}`, ...(finding.params ? { params: finding.params } : {}) });
      }
    }
    return { value, issues };
  },
  async apply(ctx, { relationshipId, value, effectiveDate, origin, reason }) {
    const row = await arrangementTimeline.change(ctx, { subjectId: relationshipId, from: effectiveDate, value: await withSchedule(ctx, value), origin, ...(reason ? { reason } : {}) });
    return { rowId: row.id };
  },
  async correct(ctx, { relationshipId, value, from, reason, movementId }) {
    const row = await arrangementTimeline.correct(ctx, { subjectId: relationshipId, from, value: await withSchedule(ctx, value), reason, origin: { movementId } });
    return { rowId: row.id };
  },
  async cancel(ctx, { relationshipId, effectiveDate, reason }) {
    await arrangementTimeline.cancelFuture(ctx, { subjectId: relationshipId, from: effectiveDate, reason });
  },
  async read(ctx, input) {
    if (input.relationshipIds.length === 0) return new Map();
    const readings = await arrangementTimeline.atMany(ctx, { subjectIds: input.relationshipIds, date: input.date, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
    const out = new Map<Id, FactReading<ArrangementFact>>();
    for (const [id, reading] of readings) out.set(id, reading.state === 'known' ? { ...reading, value: stored(reading.value) } : reading);
    return out;
  },
  // Values a person reads only: the Movement form and the career history print `after` as text, and
  // a schedule's, a Crew's or a plan's id is not something a person reads (as base pay does).
  historyLabel: value => [{ key: `huvela.worktime.arrangements.control_modes.${value.controlMode}` }],
  preview: (before, after) => (['controlMode', 'anchorDate', 'timeZone'] as const)
    .filter(field => before === null || before[field] !== after[field])
    .map<{ field: string; before: string | null; after: string | null }>(field => ({ field, before: before?.[field] ?? null, after: after[field] }))
    .concat(before === null || JSON.stringify(before.controlBasis) !== JSON.stringify(after.controlBasis)
      ? [{ field: 'controlBasis', before: before?.controlBasis?.reasonCode ?? null, after: after.controlBasis?.reasonCode ?? null }]
      : []),
};
