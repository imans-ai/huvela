import { type AssessedFinding, type OffboardingPlanQuestion, type OffboardingPort, type PlanDeadline, type PlanWarning, offboardingPort } from '../../../areas/journeys/ports';
import { implementPort } from '../../../kernel/country/ports';
import { LocalDate } from '../../../kernel/time';
import { br } from '../pack';

const copy = 'huvela.pack.br.journeys';

/** Lei 12.506/2011, art. 1: first completed service year adds three days, capped at 90 total. */
function proportionalDays(start: LocalDate, on: LocalDate): number {
  const years = Number(on.slice(0, 4)) - Number(start.slice(0, 4));
  const completed = LocalDate.compare(on, LocalDate.addYears(start, years)) < 0 ? years - 1 : years;
  return Math.min(20, Math.max(0, completed)) * 3;
}

const document = {
  notice: 'notice_letter', resignation: 'resignation_letter', mutual: 'mutual_agreement_instrument',
  receipt: 'termination_delivery_receipt', completion: 'completion_statement', assisted: 'assisted_resignation',
} as const;

const plan: OffboardingPort['plan'] = (input) => {
  const { modality, givenOn, notifyingParty, requestedLastDay } = input;
  const noticeApplies = modality === 'dismissal' || modality === 'resignation' || modality === 'mutual_agreement';
  const worksNotice = noticeApplies && input.regime === 'worked';
  // CLT art. 487 §2: employee non-service is not employer-paid notice with a projected end.
  const paidInLieu = noticeApplies && input.regime === 'in_lieu' && modality !== 'resignation';
  const serves = worksNotice || paidInLieu;
  const contractual = modality === 'resignation' && input.noticeDays !== null;
  const baseDays = serves ? (contractual ? input.noticeDays ?? 30 : 30) : 0;
  const additional = serves && notifyingParty === 'employer' && modality !== 'resignation' ? proportionalDays(input.start, givenOn) : 0;
  const total = baseDays + additional;
  const lastDayWorked = requestedLastDay ?? (worksNotice ? LocalDate.addDays(givenOn, total) : givenOn);
  // CLT art. 484-A halves pay in lieu; projection and rounding still await specialist review.
  // Keep the full provisional projection for the protection window so no protection is missed.
  const projectedEnd = paidInLieu ? LocalDate.addDays(lastDayWorked, total) : null;
  const warnings: PlanWarning[] = [];
  const elapsed = LocalDate.daysBetween(givenOn, lastDayWorked);
  if (elapsed < 0 && modality !== 'death') warnings.push({ code: 'last_day_before_notice' });
  if (worksNotice && elapsed >= 0 && elapsed < total) warnings.push({ code: 'worked_notice_short', params: { days: elapsed, noticeDays: total } });
  if (worksNotice && elapsed > 30 && notifyingParty === 'employer') warnings.push({ code: 'worked_notice_over_30' });
  if (paidInLieu) warnings.push({ code: 'in_lieu_dates_need_review' });
  if (input.regime === 'waived' && modality === 'dismissal') warnings.push({ code: 'waiver_needs_review' });
  if (!noticeApplies && input.regime !== 'none') warnings.push({ code: 'notice_not_applicable' });
  if (modality === 'early_term_break') warnings.push({ code: 'early_term_break_needs_review' });
  if (modality === 'resignation' && input.regime === 'in_lieu') warnings.push({ code: 'resignation_notice_needs_review' });
  if (modality === 'death' && requestedLastDay === null) warnings.push({ code: 'death_date_needs_review' });
  if (inBargainingWindow(input, projectedEnd ?? lastDayWorked)) warnings.push({ code: 'bargaining_window' });

  const deadlines: PlanDeadline[] = [];
  const requiredDocuments: string[] = [];
  const requiredAcceptances: string[] = [];
  if (modality !== 'engagement_end') {
    // CLT art. 477 §6 and NR-7 7.5.11. The statutory owners decide filing dates and exam exemptions.
    const due = LocalDate.addDays(lastDayWorked, 10);
    deadlines.push(
      { code: 'termination_settlement', owner: 'payroll', due, reference: 'termination_date', waivable: false },
      { code: 'document_delivery', owner: 'journeys', due, reference: 'termination_date', waivable: false },
    );
    if (modality !== 'death') deadlines.push({ code: 'termination_exam', owner: 'occupational-health', due, reference: 'termination_date', waivable: false });
    requiredDocuments.push(document.receipt);
  }
  if (modality === 'resignation') requiredDocuments.push(document.resignation);
  if (modality === 'dismissal' && noticeApplies) {
    requiredDocuments.push(document.notice);
    requiredAcceptances.push(document.notice);
  }
  if (modality === 'mutual_agreement') {
    requiredDocuments.push(document.mutual);
    requiredAcceptances.push(document.mutual);
  }
  return {
    notice: { baseDays, proportionalDays: additional, source: serves && contractual ? 'contract' : 'law' },
    lastDayWorked, terminationDate: lastDayWorked, projectedEnd, deadlines, warnings, requiredDocuments, requiredAcceptances,
  };
};

/** Lei 7.238/1984 art. 9: only the 30 days strictly before the bargaining base date. */
function inBargainingWindow(input: OffboardingPlanQuestion, end: LocalDate): boolean {
  if (input.modality !== 'dismissal' || !input.bargainingDate) return false;
  const days = LocalDate.daysBetween(end, input.bargainingDate);
  return days >= 1 && days <= 30;
}

const blocks = new Set(['pregnancy', 'committee', 'union_office', 'employee_representation']);

const assess: OffboardingPort['assess'] = (findings, modality, window) => {
  const classified: AssessedFinding[] = findings.map((finding) => {
    if (finding.outcome === 'clear' || finding.outcome === 'unknown') return finding;
    if ((finding.from && LocalDate.compare(finding.from, window.until) > 0)
      || (finding.until && LocalDate.compare(finding.until, window.from) < 0)) return { ...finding, outcome: 'clear' };
    const outcome = blocks.has(finding.code) ? 'block' : finding.code === 'work_accident' ? 'review' : finding.outcome;
    return { ...finding, outcome: modality === 'resignation' && outcome === 'block' ? 'review' : outcome };
  });
  if (modality === 'dismissal_for_cause') classified.push({ source: 'journeys.statutory_review', code: 'dismissal_for_cause', outcome: 'review' });
  if (modality === 'resignation' && classified.some(finding => finding.outcome === 'review')) {
    classified.push({ source: 'journeys.statutory_review', code: document.assisted, outcome: 'review' });
  }
  return classified;
};

export const brOffboarding = implementPort<OffboardingPort>(br, offboardingPort, { plan, assess }, {
  from: '2011-10-13', level: 'partial', notes: [`${copy}.coverage`],
});
