/**
 * Computing Day Results and weekly Period Results for many relationships at once (ADR 0042).
 * Set-based: one load of Expected Days for every relationship over the range, one read of punches,
 * one call to each registered source (treatment, destinations, findings), one batched read of
 * contract terms, one Country Pack lookup per Legal Entity; then pure stages per relationship and
 * day. Rule Parameters are resolved once per relationship and date.
 *
 * The range is computed with a look-back of a week (consecutive days, rest between shifts) and a day
 * ahead (attribution of a night shift); only the asked range is returned. Nothing here writes:
 * storing is `store.ts`, and a read of a dirty day calls this and returns the result in memory.
 *
 * A whole expected day without marks raises `no_marks_expected_day` once the day is settled, and
 * the finding goes away only when something covers the day: an Absence time off settled (a
 * provisional one does not), Declared Time or an applied Treatment (which bring worked time or
 * marks). `worktime` never turns the day into an absence itself; "no absence" is a Finding
 * Acknowledgement (`lenses.ts`).
 */
import { createHash } from 'node:crypto';
import { packFor, portFor } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { ruleParameterReader } from '../../../kernel/rules';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant, LocalDate } from '../../../kernel/time';
import { type ContractTermsFact, factsMany } from '../../people';
import { weeklySecondsOf } from '../arrangements/checks';
import type { ExpectedDay } from '../arrangements/domain/expected';
import { type ArrangementFact, loadExpectedDays } from '../arrangements';
import type { ContractView } from '../arrangements/ports';
import { classifyOperationalDay, workedIntervals } from './domain/day';
import { type PunchMark, attribute, datesBetween, dayWindow, effectiveMarks, merge } from './domain/stages';
import type { Completeness, DayContent, Destination, Finding, Manifest, PartitionKind, Quantities, TimeInterval } from './domain/types';
import { punchesOf } from './punches';
import {
  type ClassificationPort, type DaySummary, NO_TREATMENT, type TreatmentEffects, classificationPort, findingContributorList, overtimeDestinationList,
  treatmentSourceList,
} from './ports';
import { AUTHORISATION_PARAMETER, approvedAuthorisations } from './overtime';
import { ParameterBook } from './resolution';
import { acquisitionReviewDeadline, raiseSeverity, readResultSettings } from './settings';

/** How long after a day ends it stays provisional while acquisition may still be incomplete. */
export const ACQUISITION_GRACE_SECONDS = 48 * 3600;
const LOOK_BACK_DAYS = 7;
/** The IANA time-zone data the runtime carries, pinned in every result. */
const TIME_ZONE_DATA = `tzdata:${process.versions.tz ?? 'unknown'}`;
/** The reason class of an unjustified Absence in what time off answers through `worktime.absences`. */
export const UNJUSTIFIED_REASON_CLASS = 'unjustified';
const OVERTIME_KINDS = ['overtime_band_1', 'overtime_band_2', 'overtime_rest_day', 'overtime_holiday'] as const;

export interface ComputedDay {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly date: LocalDate;
  readonly expected: ExpectedDay;
  readonly content: DayContent;
  readonly manifest: Manifest;
  readonly inputsHash: string;
  readonly blocking: number;
  readonly attention: number;
}

export interface ComputedWeek {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly quantities: Readonly<Record<string, number>>;
  readonly findings: readonly Finding[];
  readonly manifest: Manifest;
  readonly inputsHash: string;
  readonly blocking: number;
  readonly attention: number;
}

export interface ComputeResult {
  readonly days: readonly ComputedDay[];
  readonly weeks: readonly ComputedWeek[];
}

const ms = (instant: Instant) => Instant.toEpochMilliseconds(instant);

function hashOf(value: unknown): string {
  return `sha256:${createHash('sha256').update(JSON.stringify(value)).digest('hex')}`;
}

/** How many findings block closing, and how many someone should look at (every severity but `info`): what the worklists index. */
export function countFindings(findings: readonly Finding[]): { blocking: number; attention: number } {
  return {
    blocking: findings.filter(item => item.severity === 'blocks_closing').length,
    attention: findings.filter(item => item.severity !== 'info').length,
  };
}

/** Merges what every registered treatment source says about the relationships. */
async function treatmentOf(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }): Promise<Map<Id, TreatmentEffects>> {
  const out = new Map<Id, TreatmentEffects>();
  for (const source of treatmentSourceList()) {
    for (const [id, effects] of await source.effects(ctx, input)) {
      const before = out.get(id) ?? NO_TREATMENT;
      out.set(id, {
        disregarded: new Set([...before.disregarded, ...effects.disregarded]),
        included: [...before.included, ...effects.included],
        hints: [...before.hints, ...effects.hints],
        declared: [...before.declared, ...effects.declared],
        justified: [...before.justified, ...effects.justified],
        pending: [...before.pending, ...effects.pending],
      });
    }
  }
  return out;
}

/** The first day of the legal week a date is in. */
export function weekStart(date: LocalDate, weekStartsOn: number): LocalDate {
  return LocalDate.addDays(date, -((LocalDate.dayOfWeek(date) - weekStartsOn + 7) % 7));
}

/** The pack's port for each Legal Entity, looked up once per country and month. */
class PortBook {
  private readonly countries = new Map<Id, string>();
  private readonly ports = new Map<string, ClassificationPort | null>();

  constructor(private readonly ctx: OperationContext) {}

  async of(legalEntityId: Id, date: LocalDate): Promise<{ port: ClassificationPort | null; pack: { code: string; release: string } }> {
    let country = this.countries.get(legalEntityId);
    if (country === undefined) {
      country = (await getLegalEntity(this.ctx, { id: legalEntityId })).country;
      this.countries.set(legalEntityId, country);
    }
    const key = `${country}:${date.slice(0, 7)}`;
    if (!this.ports.has(key)) {
      try {
        this.ports.set(key, portFor({ country }, classificationPort, date));
      }
      catch {
        this.ports.set(key, null);
      }
    }
    const pack = packFor({ country });
    return { port: this.ports.get(key) ?? null, pack: { code: pack.code, release: pack.release } };
  }
}

/**
 * Computes Day Results for every relationship and date of the range, and the weekly Period Results
 * of every legal week the range covers entirely. With `onlyDays`, other days only supply neighbour
 * facts and no weekly results are emitted: the caller already has the other Day Results.
 */
export async function computeResults(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate; onlyDays?: ReadonlyMap<Id, ReadonlySet<LocalDate>> }): Promise<ComputeResult> {
  const ids = [...new Set(input.relationshipIds)];
  if (ids.length === 0 || LocalDate.compare(input.from, input.to) > 0) return { days: [], weeks: [] };
  const lookFrom = LocalDate.addDays(input.from, -LOOK_BACK_DAYS);
  const lookTo = LocalDate.addDays(input.to, 1);
  const load = await loadExpectedDays(ctx, { relationshipIds: ids, from: lookFrom, to: lookTo });
  const punches = await punchesOf(ctx, { relationshipIds: ids, from: LocalDate.addDays(lookFrom, -1), to: LocalDate.addDays(lookTo, 1) });
  const treatment = await treatmentOf(ctx, { relationshipIds: ids, from: lookFrom, to: lookTo });
  const destinationFns = await Promise.all(overtimeDestinationList().map(source => source.destinations(ctx, { relationshipIds: ids, from: input.from, to: input.to })));
  const contributed: { relationshipId: Id; date: LocalDate; finding: Finding }[] = [];
  for (const source of findingContributorList()) contributed.push(...await source.findings(ctx, { relationshipIds: ids, from: input.from, to: input.to }));
  const terms = await factsMany(ctx, { relationshipIds: ids, date: input.to, groups: ['contract_terms'] });
  const authorisations = await approvedAuthorisations(ctx, { relationshipIds: ids, from: input.from, to: input.to });
  const ports = new PortBook(ctx);
  const readParameter = ruleParameterReader(ctx);

  const now = ctx.clock.now();
  const settings = await readResultSettings(ctx);
  const days: ComputedDay[] = [];
  const weeks: ComputedWeek[] = [];

  for (const id of ids) {
    const anchors = load.anchors.get(id);
    const expectedByDate = load.days.get(id);
    const firstDay = expectedByDate?.values().next().value;
    if (!anchors || !expectedByDate || !firstDay) continue;
    const effects = treatment.get(id) ?? NO_TREATMENT;
    const view = terms.get(id);
    const reading = view?.groups.contract_terms;
    const contractTerms = reading?.state === 'known' ? reading.value as Partial<ContractTermsFact> : null;
    const contract: ContractView = {
      kind: view?.kind ?? 'employee',
      category: contractTerms?.workerCategory ?? null,
      subtype: contractTerms?.contractSubtype ?? null,
      weeklySeconds: weeklySecondsOf(contractTerms?.weeklyHours),
    };
    const { port, pack } = await ports.of(anchors.legalEntityId, input.to);
    const parameters = new ParameterBook(ctx, port ? [...new Set([...port.parameters, AUTHORISATION_PARAMETER])] : [], readParameter);
    const raw: PunchMark[] = punches.get(id) ?? [];
    const effective = effectiveMarks(raw, effects);
    const marks = port ? [...port.normalise(effective)] : effective;
    const byDay = attribute(marks, expectedByDate);
    // Every mark of the day, disregarded ones included: what an acknowledgement is tied to.
    const everyMark = attribute(effectiveMarks(raw, { ...NO_TREATMENT, included: effects.included }), expectedByDate);
    const declaredByDay = new Map<LocalDate, TimeInterval[]>();
    for (const item of effects.declared) {
      const date = Instant.inZone(item.from, firstDay.zone).date;
      declaredByDay.set(date, [...(declaredByDay.get(date) ?? []), { from: item.from, to: item.to }]);
    }
    const destinationOf = destinationFns.map(fns => fns.get(id)).filter((fn): fn is (date: LocalDate, kind: PartitionKind) => Destination => fn !== undefined);

    let previousWorkEnd: Instant | null = null;
    let consecutive = 0;
    const summaries: DaySummary[] = [];
    const lastWorkByDate = new Map<LocalDate, Instant>();
    const arrangementOn = (date: LocalDate): ArrangementFact | null => load.arrangements.get(id)?.get(date) ?? null;

    for (const date of datesBetween(lookFrom, input.to)) {
      const expected = expectedByDate.get(date);
      if (!expected) continue;
      const declared = declaredByDay.get(date) ?? [];
      if (date < input.from || (input.onlyDays && !input.onlyDays.get(id)?.has(date))) {
        // Look-back and clean stored days: only what the next days need.
        const worked = workedIntervals(expected, byDay.get(date) ?? [], declared);
        const lastWork = worked.at(-1)?.to ?? null;
        if (lastWork) {
          previousWorkEnd = lastWork;
          lastWorkByDate.set(date, lastWork);
        }
        consecutive = worked.length > 0 ? consecutive + 1 : 0;
        continue;
      }

      const resolved = await parameters.of(id, date);
      const arrangement = arrangementOn(date);
      const endsAt = ms(Instant.startOfDay(LocalDate.addDays(date, 1), expected.zone));
      const naturalGrace = endsAt + settings.graceHours * 3_600_000;
      const reviewDeadline = ms(now) < naturalGrace ? await acquisitionReviewDeadline(ctx, id, date) : null;
      const acquisitionEndsAt = reviewDeadline ? Math.min(naturalGrace, ms(reviewDeadline)) : naturalGrace;
      const settled = ms(now) >= acquisitionEndsAt;
      const completeness: Completeness = settled ? 'settled' : 'provisional';
      const pending = effects.pending.filter(entry => entry.date === date).map(entry => entry.treatmentId);
      const dayContributed = contributed.filter(entry => entry.relationshipId === id && entry.date === date).map(entry => entry.finding);
      const outcome = classifyOperationalDay({
        relationshipId: id,
        date,
        expected,
        marks: byDay.get(date) ?? [],
        declared,
        contract,
        basis: { control: Boolean(arrangement?.controlBasis), regime: Boolean(arrangement?.regimeBasis) },
        neighbours: { previousWorkEnd, consecutiveWorkedDaysBefore: consecutive },
        settled,
        port,
        parameters: resolved.values,
        justified: new Set(effects.justified.filter(item => item.date === date).map(item => item.deviation)),
        pending,
        contributed: dayContributed,
        marksSeen: (everyMark.get(date) ?? []).map(mark => mark.id).sort().join(','),
      });
      const { quantities, slices } = outcome;
      const findings = [...outcome.findings, ...unauthorisedOvertime(date, quantities, resolved.values.values[AUTHORISATION_PARAMETER] === true, authorisations.get(id) ?? [])]
        .map(finding => raiseSeverity(finding, settings.severities, finding.pack ? null : port?.severityOf?.(finding.kind)));
      const dayMarks = outcome.marks;
      const firstWork = outcome.worked[0]?.from ?? null;
      const lastWork = outcome.worked.at(-1)?.to ?? null;
      if (lastWork) lastWorkByDate.set(date, lastWork);

      const destinations: Partial<Record<PartitionKind, Destination>> = {};
      for (const kind of OVERTIME_KINDS) {
        if (!quantities[kind]) continue;
        destinations[kind] = destinationOf.map(fn => fn(date, kind)).find(value => value === 'bank') ?? 'pay';
      }

      const content: DayContent = {
        scheduledSeconds: expected.state === 'known' ? expected.contractualSeconds : null,
        statutoryRest: {
          weeklyRest: expected.kind === 'rest',
          unjustified: expected.excused.some(item => item.wholeDay && !item.provisional && item.reasonClass === UNJUSTIFIED_REASON_CLASS),
          holidayRest: expected.excused.some(item => item.wholeDay && !item.provisional && item.reasonClass === 'compensatory_holiday_rest'),
        },
        zone: expected.zone,
        window: dayWindow(expected, [...dayMarks, ...outcome.derivedMarks].map(mark => mark.at).concat(slices.flatMap(slice => [slice.from, slice.to]))),
        marks: dayMarks,
        derivedMarks: outcome.derivedMarks,
        pairs: outcome.pairs,
        orphans: outcome.orphans,
        slices,
        quantities,
        destinations,
        findings,
        completeness,
        acquisitionEndsAt,
        state: outcome.state,
      };
      const manifest: Manifest = {
        arrangementRowId: expected.pins.arrangementRowId,
        scheduleVersionId: expected.pins.scheduleVersionId,
        templateVersionId: expected.pins.templateVersionId,
        rosterVersionId: expected.pins.rosterVersionId,
        absenceRefs: expected.pins.absenceRefs,
        parameters: resolved.pins,
        calendarVersions: expected.pins.calendarVersions,
        punchPolicyVersions: [],
        markIds: dayMarks.map(mark => mark.id),
        treatmentIds: [...new Set([
          ...effects.included.filter(item => dayMarks.some(mark => mark.id === item.id)).map(item => item.treatmentId),
          ...effects.hints.filter(item => dayMarks.some(mark => mark.journalId === item.journalId)).map(item => item.treatmentId),
          ...effects.justified.filter(item => item.date === date).map(item => item.treatmentId),
        ])],
        pack,
        algorithm: port?.algorithm ?? 'none',
        timeZoneData: TIME_ZONE_DATA,
        resultSettingsVersion: settings.version,
      };
      const inputsHash = hashOf({
        scheduledSeconds: content.scheduledSeconds,
        marks: dayMarks.map(mark => [mark.id, mark.at, mark.direction]),
        declared,
        expected,
        manifest,
        previousWorkEnd,
        consecutive,
        contract,
        completeness,
        pending,
        contributed: dayContributed,
        findings: findings.filter(item => item.kind === 'unauthorised_overtime'),
      });
      days.push({ relationshipId: id, personId: anchors.personId, legalEntityId: anchors.legalEntityId, date, expected, content, manifest, inputsHash, ...countFindings(findings) });

      summaries.push({
        date,
        dayKind: expected.kind === 'rest' ? 'rest' : expected.kind === 'holiday' ? 'holiday' : 'normal',
        expectedKind: expected.kind,
        expectedState: expected.state,
        contractualSeconds: expected.contractualSeconds,
        excusedSeconds: expected.excusedSeconds,
        quantities,
        firstWork,
        lastWork,
        unjustifiedAbsence: expected.excused.some(item => item.reasonClass === UNJUSTIFIED_REASON_CLASS && !item.provisional),
      });
      if (lastWork) previousWorkEnd = lastWork;
      consecutive = outcome.worked.length > 0 ? consecutive + 1 : 0;
    }

    // Weekly Period Results for every legal week the range covers entirely.
    if (!port || input.onlyDays) continue;
    const flexible = [...expectedByDate.values()].some(day => day.flexible);
    for (let start = weekStart(input.from, port.weekStartsOn); LocalDate.compare(start, input.to) <= 0; start = LocalDate.addDays(start, 7)) {
      const end = LocalDate.addDays(start, 6);
      if (LocalDate.compare(start, input.from) < 0 || LocalDate.compare(end, input.to) > 0) continue;
      const weekDays = summaries.filter(day => LocalDate.compare(day.date, start) >= 0 && LocalDate.compare(day.date, end) <= 0);
      if (weekDays.length === 0) continue;
      const before = [...lastWorkByDate.entries()].filter(([date]) => LocalDate.compare(date, start) < 0).sort(([a], [b]) => LocalDate.compare(a, b)).at(-1)?.[1] ?? null;
      const resolved = await parameters.of(id, end);
      const period = port.classifyPeriod({ relationshipId: id, from: start, to: end, days: weekDays, previousWorkEnd: before, contract, flexible }, resolved.values);
      const findings = period.findings.map(finding => raiseSeverity(finding, settings.severities, finding.pack ? null : port.severityOf?.(finding.kind)));
      const manifest: Manifest = {
        arrangementRowId: null,
        scheduleVersionId: null,
        templateVersionId: null,
        rosterVersionId: null,
        absenceRefs: [],
        parameters: resolved.pins,
        calendarVersions: [],
        punchPolicyVersions: [],
        markIds: [],
        treatmentIds: [],
        pack,
        algorithm: port.algorithm,
        timeZoneData: TIME_ZONE_DATA,
        resultSettingsVersion: settings.version,
      };
      const inputsHash = hashOf({ weekDays, manifest, before });
      weeks.push({
        relationshipId: id,
        personId: anchors.personId,
        legalEntityId: anchors.legalEntityId,
        from: start,
        to: end,
        quantities: period.quantities,
        findings,
        manifest,
        inputsHash,
        ...countFindings(findings),
      });
    }
  }
  return { days, weeks };
}

/**
 * `unauthorised_overtime`: where the Rule Parameter requires an authorisation, a day's overtime
 * beyond what an approved Overtime Authorisation covers. A warning a manager acknowledges; the
 * quantity is never held back. Its fingerprint names the overtime and the authorisation, so a later
 * approval or more overtime asks for a new acknowledgement.
 */
export function unauthorisedOvertime(date: LocalDate, quantities: Quantities, required: boolean, authorisations: readonly { id: Id; from: LocalDate; to: LocalDate; maxSeconds: number }[]): Finding[] {
  if (!required) return [];
  const overtime = OVERTIME_KINDS.reduce((sum, kind) => sum + (quantities[kind] ?? 0), 0);
  if (overtime <= 0) return [];
  const covering = authorisations.filter(item => LocalDate.compare(item.from, date) <= 0 && LocalDate.compare(date, item.to) <= 0);
  const authorised = covering.reduce((max, item) => Math.max(max, item.maxSeconds), 0);
  if (overtime <= authorised) return [];
  return [{
    kind: 'unauthorised_overtime',
    severity: 'warning',
    anchor: 'day',
    fingerprint: [`overtime:${overtime}`, ...covering.map(item => `authorisation:${item.id}`)].sort().join(','),
    params: { overtimeSeconds: overtime, authorisedSeconds: authorised },
    pack: false,
  }];
}

/** The worked intervals of a computed day, for neighbours and presence. */
export function workedOf(day: Pick<DayContent, 'slices'>): TimeInterval[] {
  return merge(day.slices.filter(slice => slice.kind === 'worked' || slice.kind === 'declared').map(slice => ({ from: slice.from, to: slice.to })));
}
