/**
 * The `br` Country Pack's implementation of the `time-off.reporting` port: the stretches of an
 * Absence the obligations area may have to report in eSocial S-2230, each with its motive code of
 * Tabela 18, the dataset pin and a fingerprint of what would be reported. Time off never builds or
 * sends a filing.
 *
 * - The leave itself is reported under its Absence Type's motive (`time-off.absence-types`, checked
 *   line by line against Tabela 18), or under its first stretch's own motive when that stretch is
 *   the leave under another motive (an adoption recorded under the maternity type is 20, the rest
 *   after a non-criminal abortion 19; `time-off.leave-motives`).
 * - A stretch inside a leave with a motive of its own (the Empresa Cidadã extension 18, the medical
 *   extension 35, the Zika extension 43) is its own occurrence.
 * - A type Tabela 18 lists no motive for is not reported (MOS S-2230 item 2.2): `not_required`.
 *
 * Whether a sickness of fifteen days or fewer must be reported, and the deadline of each motive,
 * are `needs_review` (needs-validation: br.time-off.s2230-deadlines). Not legal advice.
 */
import { contentHash, implementPort, readDataset } from '../../../kernel/country/ports';
import { LocalDate } from '../../../kernel/time';
import {
  type ReportableAbsenceFacts, type ReportableStretch, type ReportingPort, type ReportingStatus, reportingPort,
} from '../../../areas/time-off/ports';
import { br } from '../pack';
import { brAbsenceTypesDataset } from './datasets/absence-types';
import { brLeaveMotives } from './datasets/leaves';

const DEADLINE_UNVERIFIED = 'huvela.pack.br.time_off.reporting.deadline_unverified';

/** The employer's days of a sickness: a spell inside them is not reported as a leave, as the research read it. */
const EMPLOYER_PAID_DAYS = 15;

function totalDays(facts: ReportableAbsenceFacts): number | null {
  const last = facts.actualEnd ?? facts.expectedEnd;
  if (last === null) return null;
  return LocalDate.daysBetween(facts.startsOn, last) + 1;
}

/** Whether the leave is reported, once a motive is known for it. */
function statusOf(facts: ReportableAbsenceFacts, motiveCode: string | null): ReportingStatus {
  if (facts.category === 'sickness' || facts.category === 'work_accident') {
    const days = totalDays(facts);
    return days !== null && days > EMPLOYER_PAID_DAYS ? 'required' : 'needs_review';
  }
  if (motiveCode === null) return 'not_required';
  if (facts.category === 'vacation') return 'optional';
  return 'required';
}

const reporting: ReportingPort = {
  reportableLeaves(facts) {
    const types = readDataset(brAbsenceTypesDataset, facts.startsOn);
    const motives = readDataset(brLeaveMotives, facts.startsOn);
    const rows = motives.status === 'found' ? motives.content.rows : [];
    const typeCode = types.status === 'found' ? types.content.types.find(type => type.code === facts.typeCode)?.officialCode ?? null : null;
    const first = facts.stretches[0];
    const replacing = first ? rows.find(row => row.replacesType && row.stretchKinds.includes(first.kind)) ?? null : null;
    const motiveCode = replacing?.code ?? typeCode;
    const pin = replacing && motives.status === 'found' ? motives.pin : types.status === 'found' ? types.pin : null;
    const entry = (input: { status: ReportingStatus; motiveCode: string | null; start: ReportableStretch['start']; expectedEnd: ReportableStretch['expectedEnd']; actualEnd: ReportableStretch['actualEnd'] }, dataset: ReportableStretch['dataset']): ReportableStretch => ({
      ...input,
      dataset,
      deadlineRuleKey: input.status === 'not_required' ? null : DEADLINE_UNVERIFIED,
      fingerprint: contentHash({ absenceId: facts.absenceId, ...input }),
    });

    const stretches: ReportableStretch[] = [entry({
      status: statusOf(facts, motiveCode),
      motiveCode,
      start: facts.startsOn,
      expectedEnd: facts.expectedEnd,
      actualEnd: facts.actualEnd,
    }, pin)];
    for (const stretch of facts.stretches) {
      const motive = rows.find(row => !row.replacesType && row.stretchKinds.includes(stretch.kind));
      if (!motive || motives.status !== 'found') continue;
      const actualEnd = facts.actualEnd !== null && stretch.endsOn !== null && facts.actualEnd < stretch.endsOn ? facts.actualEnd : null;
      stretches.push(entry({ status: 'required', motiveCode: motive.code, start: stretch.startsOn, expectedEnd: stretch.endsOn, actualEnd }, motives.pin));
    }
    return stretches;
  },
};

/** Reportable leaves for Brazil; the stretch motives are a subset and deadlines are not given. */
export const brReporting = implementPort(br, reportingPort, reporting, {
  level: 'partial',
  notes: ['huvela.pack.br.time_off.reporting.notes.motives_subset', 'huvela.pack.br.time_off.reporting.notes.deadlines_unverified'],
});
