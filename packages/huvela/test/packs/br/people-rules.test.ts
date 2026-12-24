/**
 * Golden cases of the Brazil pack's people rules: the review of Movements, the term and chain
 * rules, the Registration Number veto and the statutory document set, through the
 * `people.relationship` and `people.requirements` implementations. Each case cites the law and
 * article it comes from and names the needs-validation entry of the reading it relies on. Not legal
 * advice.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ChainLink, MovementProposal, PlaceOfWork, ReviewContext } from '../../../server/areas/people/ports';
import { contentHash, readDataset } from '../../../server/kernel/country/ports';
import type { Id } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { BR_NEEDS_VALIDATION } from '../../../server/packs/br';
import { brPeopleRelationship, brPeopleRequirements, brRelationshipDatasets, personalDataFiling } from '../../../server/packs/br/people';
import { brMovementRules } from '../../../server/packs/br/people/datasets/movement-rules';
import { checkTerm, filingDeadline, municipalityChange } from '../../../server/packs/br/people/movement-rules';

const day = (text: string) => LocalDate.parse(text);
const id = (text: string) => text as Id;
const relationship = brPeopleRelationship.implementation;
const requirements = brPeopleRequirements.implementation;
const rules = brMovementRules.dataset.versions[0]!.content;
const TODAY = day('2026-11-14');
const context = (over: Partial<ReviewContext> = {}): ReviewContext => ({
  legalEntityId: id('entity'), country: 'BR', relationshipId: id('relationship'), personId: id('person'), start: day('2026-02-01'), today: TODAY, ...over,
});

/** A Movement of an employee of category 101, with what changes and what was in force. */
function movement(over: Partial<MovementProposal>): MovementProposal {
  return { proposal: 'movement', type: 'contract_change', kind: 'employee', category: '101', effectiveDate: day('2026-12-01'), changes: {}, before: {}, reasonClass: null, ...over };
}

const review = (proposal: MovementProposal, over: Partial<ReviewContext> = {}) => relationship.reviewMovement(proposal, context(over), proposal.effectiveDate);
const codes = (findings: readonly { code: string }[]) => findings.map(item => item.code);
const trial = (plannedEnd: string, extensions = 0) => ({ contractType: 'fixed_term', contractSubtype: 'trial', plannedEnd: day(plannedEnd), extensions: Array.from({ length: extensions }, () => ({})) });
const place = (establishmentId: string, city: string | null, municipalityCode: string | null = null, subdivision: string | null = null): PlaceOfWork => ({ establishmentId: id(establishmentId), city, municipalityCode, subdivision });
const link = (over: Partial<ChainLink>): ChainLink => ({ kind: 'employee', category: '101', legalEntityId: id('entity'), start: day('2025-01-01'), end: day('2026-01-31'), contractType: 'fixed_term', contractSubtype: null, externalPartyId: null, ...over });

describe('the dataset people.movement-rules', () => {
  it('validates, matches its hash, holds from the labour reform and is pinned by every review', () => {
    const version = brMovementRules.dataset.versions[0]!;
    expect(version).toMatchObject({ version: '2026.1', validFrom: '2017-11-11', coverageUntil: '2027-12-31' });
    expect(version.hash).toBe(contentHash(version.content));
    expect(brRelationshipDatasets.map(item => item.dataset.key)).toContain('people.movement-rules');
    const reviewed = review(movement({ changes: { contract_terms: { contractType: 'indefinite', weeklyHours: '40' } } }));
    expect(reviewed.used.map(pin => pin.key)).toEqual(['people.worker-categories', 'people.movement-rules']);
    expect(reviewed.statutory).toBe('partial');
    expect(readDataset(brMovementRules, day('2017-11-10'))).toMatchObject({ status: 'unsupported' });
    expect(review(movement({ effectiveDate: day('2017-01-02') })).warnings).toEqual([expect.objectContaining({ code: 'br.rules_not_in_force' })]);
  });
});

describe('contract-term rules', () => {
  // CLT art. 445 sole paragraph; needs-validation: br.people.term-extensions.
  it('accepts a trial of 90 days and refuses 91', () => {
    expect(checkTerm(rules, { subtype: 'trial', start: day('2026-02-01'), plannedEnd: day('2026-05-01'), extensions: 0 })).toEqual([]);
    expect(codes(checkTerm(rules, { subtype: 'trial', start: day('2026-02-01'), plannedEnd: day('2026-05-02'), extensions: 0 }))).toEqual(['br.term_too_long']);
  });

  // CLT art. 451: a second extension makes the contract indefinite.
  it('accepts one extension of a trial inside the 90 days and refuses a second', () => {
    const extended = review(movement({ changes: { contract_terms: trial('2026-05-01', 1) }, before: { contract_terms: trial('2026-03-02') }, effectiveDate: day('2026-03-01') }));
    expect(extended.errors).toEqual([]);
    const beyond = review(movement({ changes: { contract_terms: trial('2026-05-02', 1) }, before: { contract_terms: trial('2026-03-02') }, effectiveDate: day('2026-03-01') }));
    expect(codes(beyond.errors)).toEqual(['br.term_too_long']);
    const second = review(movement({ changes: { contract_terms: trial('2026-05-01', 2) }, before: { contract_terms: trial('2026-04-01', 1) }, effectiveDate: day('2026-03-20') }));
    expect(codes(second.errors)).toEqual(['br.too_many_extensions']);
  });

  // CLT arts. 443 § 2 and 445: two years at most.
  it('accepts a fixed term of two years and refuses one beyond', () => {
    expect(checkTerm(rules, { subtype: null, start: day('2026-01-01'), plannedEnd: day('2027-12-31'), extensions: 0 })).toEqual([]);
    expect(codes(checkTerm(rules, { subtype: null, start: day('2026-01-01'), plannedEnd: day('2028-01-01'), extensions: 0 }))).toEqual(['br.term_too_long']);
  });

  // CLT art. 428 § 3 (no extension of an apprenticeship); Lei 11.788/2008 art. 11 (two years of internship).
  it('refuses any extension of an apprenticeship and an internship beyond two years', () => {
    expect(codes(checkTerm(rules, { subtype: 'apprenticeship', start: day('2026-01-01'), plannedEnd: day('2027-06-30'), extensions: 1 }))).toEqual(['br.extension_not_allowed']);
    expect(checkTerm(rules, { subtype: 'internship', start: day('2026-01-01'), plannedEnd: day('2027-12-31'), extensions: 3 })).toEqual([]);
    expect(codes(checkTerm(rules, { subtype: 'internship', start: day('2026-01-01'), plannedEnd: day('2028-01-01'), extensions: 0 }))).toEqual(['br.term_too_long']);
  });

  // Lei 6.019/1974 art. 10 §§ 1 and 2: 180 days, and up to 90 more by one extension.
  it('limits the first term of temporary work to 180 days and the whole to 270', () => {
    expect(checkTerm(rules, { subtype: 'temporary', start: day('2026-01-01'), plannedEnd: day('2026-06-29'), extensions: 0 })).toEqual([]);
    expect(codes(checkTerm(rules, { subtype: 'temporary', start: day('2026-01-01'), plannedEnd: day('2026-06-30'), extensions: 0 }))).toEqual(['br.first_term_too_long']);
    expect(checkTerm(rules, { subtype: 'temporary', start: day('2026-01-01'), plannedEnd: day('2026-09-27'), extensions: 1 })).toEqual([]);
    expect(codes(checkTerm(rules, { subtype: 'temporary', start: day('2026-01-01'), plannedEnd: day('2026-09-28'), extensions: 1 }))).toEqual(['br.term_too_long']);
  });

  it('leaves the longest term of a hire to the relationship core, and refuses a first temporary term too long', () => {
    const hire = (terms: Record<string, unknown>) => review(movement({ type: 'hire', effectiveDate: day('2026-02-01'), changes: { contract_terms: terms } }));
    expect(hire(trial('2026-05-10')).errors).toEqual([]);
    expect(codes(hire({ contractType: 'fixed_term', contractSubtype: 'temporary', plannedEnd: day('2026-09-01'), extensions: [] }).errors)).toEqual(['br.first_term_too_long']);
  });
});

describe('the review of a Movement', () => {
  // CLT art. 468; needs-validation: br.people.written-agreement, br.people.signature-block.
  it('asks for the Acceptance of the amendment of a contract change, blocking until the effective date arrives', () => {
    const ahead = review(movement({ changes: { contract_terms: { contractType: 'indefinite', weeklyHours: '30' } } }));
    expect(ahead.acceptances).toEqual([{ code: 'contract_amendment', labelKey: 'huvela.pack.br.people.rules.acceptances.amendment', blocking: true }]);
    expect(ahead.warnings).toEqual([]);
    const arrived = review(movement({ effectiveDate: day('2026-11-01'), changes: { contract_terms: { contractType: 'indefinite', weeklyHours: '30' } } }));
    expect(arrived.acceptances).toEqual([expect.objectContaining({ blocking: false })]);
    expect(codes(arrived.warnings)).toEqual(['br.signature_after_start']);
    expect(review(movement({ type: 'reporting_change', changes: { reporting_line: { mode: 'explicit' } } })).acceptances).toEqual([]);
  });

  // CLT art. 469; needs-validation: br.people.domicile-change.
  it('asks for consent to a transfer to an Establishment in another municipality, and not inside the same one', () => {
    const transfer = (before: PlaceOfWork, after: PlaceOfWork) => review(movement({ type: 'transfer', changes: { work_setting: { establishmentId: after.establishmentId } }, before: { work_setting: { establishmentId: before.establishmentId } }, placeOfWork: { before, after } }));
    const away = transfer(place('sao-paulo', 'São Paulo', '3550308'), place('manaus', 'Manaus', '1302603'));
    expect(away.acceptances).toEqual([{ code: 'contract_amendment', labelKey: 'huvela.pack.br.people.rules.acceptances.transfer_consent', blocking: true }]);
    const near = transfer(place('sao-paulo', 'São Paulo', '3550308'), place('sao-paulo-2', 'São Paulo', '3550308'));
    expect(near.acceptances).toEqual([]);
    expect(transfer(place('a', 'Sao Paulo'), place('b', 'São Paulo')).acceptances).toEqual([]);
    const unknown = transfer(place('a', null), place('b', null));
    expect(unknown.acceptances).toHaveLength(1);
    expect(codes(unknown.warnings)).toEqual(['br.domicile_unknown']);
    expect(municipalityChange({ before: place('a', 'Curitiba', null, 'PR'), after: place('b', 'Curitiba', null, 'PR') })).toBe('same');
  });

  // CLT art. 469 § 1: a Function of trust may be transferred without consent when the service needs it.
  it('asks a holder of a Function of trust for consent without waiting for it', () => {
    const reviewed = review(movement({
      type: 'transfer',
      changes: { work_setting: { establishmentId: 'manaus' } },
      before: { work_setting: { establishmentId: 'sao-paulo' }, assignment: { jobId: 'job', functionJobId: 'leader' } },
      placeOfWork: { before: place('sao-paulo', 'São Paulo'), after: place('manaus', 'Manaus') },
    }));
    expect(reviewed.acceptances).toEqual([expect.objectContaining({ blocking: false })]);
    expect(codes(reviewed.warnings)).toContain('br.transfer_exception_trust');
  });

  // CLT art. 62, II and sole paragraph; needs-validation: br.people.position-of-trust.
  it('warns about the 40% differential of a Function of trust, unchecked without pay and short with too little', () => {
    const toFunction = (pay?: { before: string; after: string }) => review(movement({
      type: 'job_change',
      changes: { assignment: { jobId: 'job', functionJobId: 'leader' }, ...(pay ? { base_pay: { amount: pay.after } } : {}) },
      before: { assignment: { jobId: 'job', functionJobId: null }, ...(pay ? { base_pay: { amount: pay.before } } : {}) },
    }));
    expect(toFunction().warnings).toEqual([expect.objectContaining({ code: 'br.trust_differential_unchecked', params: { percent: 40 } })]);
    expect(codes(toFunction({ before: '5000.00', after: '6500.00' }).warnings)).toEqual(['br.trust_differential_short']);
    expect(toFunction({ before: '5000.00', after: '7000.00' }).warnings).toEqual([]);
  });

  // CLT art. 468 (demotion); Constituição art. 7, VI (pay reduction).
  it('warns about a demotion and a pay reduction, and asks for the amendment of each', () => {
    const demotion = review(movement({ type: 'job_change', reasonClass: 'demotion', changes: { assignment: { jobId: 'junior' } }, before: { assignment: { jobId: 'senior' } } }));
    expect(codes(demotion.warnings)).toEqual(['br.demotion']);
    expect(demotion.acceptances).toHaveLength(1);
    const reduced = review(movement({ type: 'pay_change', changes: { base_pay: { amount: '4500.00' } }, before: { base_pay: { amount: '5000.00' } } }));
    expect(codes(reduced.warnings)).toEqual(['br.pay_reduction']);
  });

  // eSocial S-2206, due by the 15th of the following month; needs-validation: br.people.filing-deadlines,
  // br.people.establishment-change-filing.
  it('returns the S-2206 deadline of a change of the contract, and none for a change of manager only', () => {
    const changed = review(movement({ effectiveDate: day('2026-10-20'), changes: { contract_terms: { contractType: 'indefinite', weeklyHours: '36' } } }));
    expect(changed.deadlines).toEqual([{ code: 'br.esocial.s2206', labelKey: 'huvela.pack.br.people.rules.deadlines.s2206', due: day('2026-11-15') }]);
    expect(filingDeadline(rules, day('2026-12-05'))).toBe(day('2027-01-15'));
    expect(review(movement({ type: 'reporting_change', changes: { reporting_line: { mode: 'explicit' } } })).deadlines).toEqual([]);
    expect(review(movement({ type: 'transfer', changes: { work_setting: { establishmentId: 'b' } }, before: { work_setting: { establishmentId: 'a' } }, placeOfWork: { before: place('a', 'Manaus'), after: place('b', 'Manaus') } })).deadlines).toHaveLength(1);
    expect(personalDataFiling(rules, day('2026-01-31'))).toEqual({ code: 'br.esocial.s2205', labelKey: 'huvela.pack.br.people.rules.deadlines.s2205', due: day('2026-02-15') });
  });

  // TST Súmula 159; CLT art. 450; needs-validation: br.people.substitution-pay.
  it('warns about substitution pay on an acting appointment of an employee', () => {
    const acting = relationship.reviewMovement({ proposal: 'acting_appointment', kind: 'employee', category: '101', from: day('2026-11-01'), to: day('2026-12-31') }, context(), day('2026-11-01'));
    expect(acting.warnings).toEqual([expect.objectContaining({ code: 'br.substitution_pay', labelKey: 'huvela.pack.br.people.rules.findings.substitution_pay' })]);
    expect(acting.used.map(pin => pin.key)).toContain('people.movement-rules');
    expect(relationship.reviewMovement({ proposal: 'acting_appointment', kind: 'officer', category: '722', from: day('2026-11-01'), to: null }, context(), day('2026-11-01')).warnings).toEqual([]);
  });
});

describe('the chain rules', () => {
  // CLT art. 452; needs-validation: br.people.fixed-term-succession.
  it('warns on a fixed term within six months of another fixed term, and not after six months', () => {
    expect(relationship.validateChain(link({}), link({ start: day('2026-07-31'), end: null }), day('2026-07-31'))).toMatchObject({ verdict: 'warn', findings: [{ code: 'br.fixed_term_succession' }], used: [{ key: 'people.movement-rules' }] });
    expect(relationship.validateChain(link({}), link({ start: day('2026-08-01'), end: null }), day('2026-08-01'))).toMatchObject({ verdict: 'ok', findings: [] });
    expect(relationship.validateChain(link({ legalEntityId: id('other') }), link({ start: day('2026-03-01'), end: null }), day('2026-03-01')).verdict).toBe('ok');
    expect(relationship.validateChain(link({ contractType: 'indefinite' }), link({ start: day('2026-03-01'), end: null }), day('2026-03-01')).verdict).toBe('ok');
  });

  // Lei 6.019/1974 art. 10 § 5; needs-validation: br.people.temporary-interval.
  it('blocks a temporary worker returning to the same client inside 90 days, and not after', () => {
    const temporary = (over: Partial<ChainLink>) => link({ category: '106', contractSubtype: 'temporary', externalPartyId: id('client'), end: day('2026-09-27'), ...over });
    expect(relationship.validateChain(temporary({}), temporary({ start: day('2026-12-26'), end: null }), day('2026-12-26'))).toMatchObject({ verdict: 'block', findings: [{ code: 'br.temporary_return' }] });
    expect(relationship.validateChain(temporary({}), temporary({ start: day('2026-12-27'), end: null }), day('2026-12-27')).verdict).toBe('ok');
    expect(relationship.validateChain(temporary({}), temporary({ start: day('2026-11-01'), end: null, externalPartyId: id('another-client') }), day('2026-11-01')).verdict).toBe('ok');
    expect(relationship.validateChain(temporary({}), temporary({ start: day('2026-11-01'), end: null, externalPartyId: null }), day('2026-11-01'))).toMatchObject({ verdict: 'warn', findings: [{ code: 'br.temporary_client_unknown' }] });
  });

  // Lei 6.019/1974 art. 5-D; needs-validation: br.people.rehire-quarantine.
  it('warns when a former employee comes back through a contractor inside 18 months', () => {
    const before = link({ contractType: 'indefinite' });
    expect(relationship.validateChain(before, link({ kind: 'external_worker', category: '410', contractType: null, start: day('2027-03-01'), end: null }), day('2027-03-01'))).toMatchObject({ verdict: 'warn', findings: [{ code: 'br.outsourcing_quarantine' }] });
    expect(relationship.validateChain(before, link({ kind: 'external_worker', category: '410', contractType: null, start: day('2027-08-01'), end: null }), day('2027-08-01')).verdict).toBe('ok');
  });
});

describe('the Registration Number', () => {
  // eSocial S-2200/S-2190 due by the day before the start; needs-validation: br.people.number-correction.
  it('may be corrected before the start and is vetoed from the start', () => {
    const subject = { kind: 'employee' as const, start: day('2026-12-01'), registrationNumber: '000123' };
    expect(relationship.vetoNumberCorrection(subject, day('2026-11-30'))).toMatchObject({ veto: false, labelKey: null });
    expect(relationship.vetoNumberCorrection(subject, day('2026-12-01'))).toMatchObject({ veto: true, labelKey: 'huvela.pack.br.people.rules.findings.number_transmitted', used: [{ key: 'people.movement-rules' }] });
  });
});

describe('the statutory document set', () => {
  // Lei 9.029/1995 art. 2, I; needs-validation: br.people.restricted-documents.
  it('forbids pregnancy and sterilisation certificates and asks a justification for a criminal-record certificate', () => {
    expect(requirements.forbiddenTypes.map(item => item.type)).toEqual(['pregnancy_certificate', 'sterilisation_certificate']);
    expect(requirements.forbiddenTypes.every(item => item.source.includes('9.029') && item.awaitingValidation)).toBe(true);
    expect(requirements.justificationTypes.map(item => item.type)).toEqual(['criminal_record_certificate']);
    expect(requirements.documentTypes.find(item => item.type === 'criminal_record_certificate')).toMatchObject({ readBy: ['hr'] });
    const typed = new Set(requirements.documentTypes.map(item => item.type));
    expect(requirements.forbiddenTypes.some(item => typed.has(item.type))).toBe(false);
    for (const requirement of requirements.requirements) expect(typed.has(requirement.type), requirement.key).toBe(true);
  });

  it('keeps the generic requirement keys and declares completeness for confirmation per kind', () => {
    expect(requirements.requirements.map(item => item.key)).toEqual(['identity_document', 'proof_of_address', 'work_permit', 'employment_contract', 'internship_agreement', 'service_contract']);
    expect(requirements.requirements.find(item => item.key === 'employment_contract')!.predicates).toEqual([{ kind: 'relationship_kind', values: ['employee'] }]);
    const confirmation = requirements.completeness.filter(item => item.purpose === 'confirmation');
    expect(confirmation.filter(item => item.severity === 'block').map(item => item.field)).toEqual(['legal_name', 'start_date']);
    expect(confirmation.find(item => item.field === 'work_setting')).toMatchObject({ kinds: ['employee'], severity: 'warn' });
  });
});

describe('the needs-validation list', () => {
  it('has an entry for every point a specialist must confirm about these rules', () => {
    const ids = new Set(BR_NEEDS_VALIDATION.map(entry => entry.id));
    for (const point of [
      'br.people.written-agreement',
      'br.people.domicile-change',
      'br.people.signature-block',
      'br.people.position-of-trust',
      'br.people.substitution-pay',
      'br.people.fixed-term-succession',
      'br.people.rehire-quarantine',
      'br.people.temporary-interval',
      'br.people.term-extensions',
      'br.people.term-limits',
      'br.people.establishment-change-filing',
      'br.people.restricted-documents',
      'br.people.number-correction',
      'br.people.filing-deadlines',
    ]) expect(ids.has(point), point).toBe(true);
  });
});

describe('the copy of the rules', () => {
  const source = readFileSync(fileURLToPath(new URL('../../../server/packs/br/people/movement-rules.ts', import.meta.url)), 'utf8');
  const keys = [
    ...[...source.matchAll(/finding\('([a-z_]+)'/g)].map(match => `huvela.pack.br.people.rules.findings.${match[1]}`),
    'huvela.pack.br.people.rules.findings.rules_not_in_force',
    'huvela.pack.br.people.rules.findings.number_transmitted',
    'huvela.pack.br.people.rules.acceptances.amendment',
    'huvela.pack.br.people.rules.acceptances.transfer_consent',
    'huvela.pack.br.people.rules.deadlines.s2206',
    'huvela.pack.br.people.rules.deadlines.s2205',
    brMovementRules.labelKey,
    ...brPeopleRelationship.coverage.notes,
    ...brPeopleRequirements.coverage.notes,
    ...requirements.documentTypes.map(item => item.labelKey),
    ...requirements.forbiddenTypes.map(item => item.labelKey),
    ...requirements.justificationTypes.map(item => item.labelKey),
    ...requirements.completeness.map(item => item.labelKey),
  ];

  it.each(['pt-br', 'en', 'es'])('has text for every key in %s', (locale) => {
    const read = (file: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../i18n/locales/${locale}/${file}.json`, import.meta.url)), 'utf8')) as Record<string, unknown>;
    const trees = [read('pack-br-people-rules'), read('pack-br-people-relationships')];
    const lookup = (tree: Record<string, unknown>, key: string): unknown => key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), tree);
    expect(keys.length).toBeGreaterThan(30);
    expect(keys.filter(key => !trees.some(tree => typeof lookup(tree, key) === 'string'))).toEqual([]);
  });
});
