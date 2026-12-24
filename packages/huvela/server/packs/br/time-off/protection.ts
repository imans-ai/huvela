/**
 * The `br` Country Pack's implementation of the `time-off.protection` port: the job protection
 * windows leave events propose, which HR confirms.
 *
 * - Pregnancy: from the confirmation to five months after the birth (ADCT art. 10, II, b); open
 *   while the birth is only expected.
 * - Work accident: twelve months after the accident benefit ends (Lei 8.213 art. 118); a benefit of
 *   15 days or less is raised for review (Súmula 378 admits exceptions).
 * - Paternity, from 2027-01-01 (Lei 15.371/2026): from the start of the leave to one month after
 *   its end.
 *
 * Union, safety committee, cooperative and pre-retirement protections are not leave facts. Not legal
 * advice.
 */
import { implementPort, readDataset } from '../../../kernel/country/ports';
import { LocalDate } from '../../../kernel/time';
import { type LeaveIssue, type ProposedProtection, type ProtectionPort, protectionPort } from '../../../areas/time-off/ports';
import { br } from '../pack';
import { brLeaveRules } from './datasets/leaves';

const KEYS = 'huvela.pack.br.time_off.protection';

const review = (code: string): LeaveIssue => ({ code, level: 'needs_review', messageKey: `${KEYS}.issues.${code}` });

const protection: ProtectionPort = {
  protectionFacts(event) {
    const on = event.kind === 'pregnancy_notice' ? event.confirmedOn : event.kind === 'accident_benefit_ceased' ? event.ceasedOn : event.startsOn;
    const rules = readDataset(brLeaveRules, on);
    if (rules.status !== 'found') return [];
    const { content, pin } = rules;
    if (event.kind === 'pregnancy_notice') {
      const birth = event.birthOn;
      const found: ProposedProtection = {
        basis: 'pregnancy',
        windowFrom: event.confirmedOn,
        windowTo: birth === null ? null : LocalDate.addMonths(birth, content.pregnancyProtectionMonthsAfterBirth),
        ruleKey: `${KEYS}.rules.pregnancy`,
        pins: [pin],
        issues: [],
      };
      return [found];
    }
    if (event.kind === 'accident_benefit_ceased') {
      return [{
        basis: 'work_accident',
        windowFrom: LocalDate.addDays(event.ceasedOn, 1),
        windowTo: LocalDate.addMonths(event.ceasedOn, content.accidentProtectionMonths),
        ruleKey: `${KEYS}.rules.work_accident`,
        pins: [pin],
        issues: event.benefitDays <= content.employerPaidDays ? [review('accident_without_benefit')] : [],
      }];
    }
    if (event.startsOn < LocalDate.parse(content.paternityProtectionFrom)) return [];
    return [{
      basis: 'paternity',
      windowFrom: event.startsOn,
      windowTo: LocalDate.addMonths(event.endsOn, content.paternityProtectionMonthsAfterEnd),
      ruleKey: `${KEYS}.rules.paternity`,
      pins: [pin],
      issues: [],
    }];
  },
};

/** Leave-derived protection windows for Brazil. */
export const brProtection = implementPort(br, protectionPort, protection);
