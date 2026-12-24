/**
 * The demonstration purpose: no real purpose of a Dependant Designation belongs to this group
 * (income tax, family allowance, health plan, childcare and death beneficiaries are registered by
 * their own areas), so a fictional one shows the shape working on demo
 * Organizations only. `demoOnly` keeps it out of every other Organization's lists and refuses a
 * Designation for it there.
 *
 * `people.demo_school_support`: a fictional school-support allowance for a Dependant under eighteen,
 * exclusive to one parent (a second claim warns), with a school-enrolment statement due within 30
 * days and renewed every six months, kept 24 months after it ends.
 */
import { LocalDate } from '../../../../kernel/time';
import { isMinor } from './domain/dependants';
import { defineDesignationPurpose } from './ports';

export const DEMO_PURPOSE = 'people.demo_school_support';

export const demoPurpose = defineDesignationPurpose({
  key: DEMO_PURPOSE,
  labelKey: 'huvela.people.identity_dependants.purposes.demo_school_support',
  owner: 'people',
  fields: [
    { code: 'school_year', labelKey: 'huvela.people.identity_dependants.purposes.fields.school_year', type: 'text', required: true },
  ],
  evidence: { required: true, dueDays: 30, periodicityMonths: 6, documentTypes: [] },
  retentionMonths: 24,
  // Any relation of the serving pack: the pack's codes differ (Tabela 07 in Brazil); the check asks for a minor.
  relations: [],
  exclusivity: 'warn',
  demoOnly: true,
  check(_ctx, input) {
    const issues: { field: string; rule: string }[] = [];
    if (!isMinor(input.birthDate, input.validFrom)) issues.push({ field: 'school_year', rule: 'purpose_minor_only' });
    const year = input.data.school_year?.trim() ?? '';
    if (year.length > 40) issues.push({ field: 'school_year', rule: 'purpose_field_too_long' });
    if (input.validTo !== null && LocalDate.isBefore(input.validTo, input.validFrom)) issues.push({ field: 'validTo', rule: 'validity_order' });
    return issues;
  },
});
