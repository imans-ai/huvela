import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../kernel/time';
import { consentMayCover, consentProofProblem, consentState, normalizedContact, purposeRegistrationProblem } from './consent';
import { closeRefusal, communicationRefusal, incidentDuties } from './incidents';
import { closeRefusal as requestCloseRefusal, daysBetween, earliestDue, moveRequest, requestStanding } from './requests';

const day = LocalDate.parse;

describe('data-subject requests', () => {
  it('stand against their deadline: on time, due soon (three days or fewer), overdue, without one, closed', () => {
    const today = day('2026-11-14');
    expect(requestStanding({ state: 'open', dueOn: day('2026-11-29') }, today)).toBe('on_time');
    expect(requestStanding({ state: 'in_progress', dueOn: day('2026-11-17') }, today)).toBe('due_soon');
    expect(requestStanding({ state: 'open', dueOn: today }, today)).toBe('due_soon');
    expect(requestStanding({ state: 'open', dueOn: day('2026-11-13') }, today)).toBe('overdue');
    expect(requestStanding({ state: 'open', dueOn: null }, today)).toBe('no_deadline');
    expect(requestStanding({ state: 'closed', dueOn: day('2026-11-01') }, today)).toBe('closed');
  });

  it('move from open to in progress on export and to closed on close, and never move once closed', () => {
    expect(moveRequest('open', 'export')).toEqual({ state: 'in_progress' });
    expect(moveRequest('in_progress', 'export')).toEqual({ state: 'in_progress' });
    expect(moveRequest('open', 'close')).toEqual({ state: 'closed' });
    expect(moveRequest('in_progress', 'close')).toEqual({ state: 'closed' });
    expect(moveRequest('closed', 'export')).toEqual({ refused: 'request_closed' });
    expect(moveRequest('closed', 'close')).toEqual({ refused: 'request_closed' });
  });

  it('take the earliest deadline of the Legal Entities they span, and none when none has one', () => {
    expect(earliestDue([day('2026-12-01'), null, day('2026-11-30')])).toBe('2026-11-30');
    expect(earliestDue([null, null])).toBeNull();
    expect(earliestDue([])).toBeNull();
  });

  it('close an access or portability request with data only once it was exported', () => {
    expect(requestCloseRefusal({ state: 'open', right: 'access', exported: false }, 'fulfilled')).toBe('export_required');
    expect(requestCloseRefusal({ state: 'open', right: 'portability', exported: false }, 'partially_fulfilled')).toBe('export_required');
    expect(requestCloseRefusal({ state: 'open', right: 'access', exported: false }, 'refused')).toBeNull();
    expect(requestCloseRefusal({ state: 'in_progress', right: 'access', exported: true }, 'fulfilled')).toBeNull();
    expect(requestCloseRefusal({ state: 'open', right: 'erasure', exported: false }, 'fulfilled')).toBeNull();
    expect(requestCloseRefusal({ state: 'closed', right: 'erasure', exported: false }, 'fulfilled')).toBe('request_closed');
  });

  it('count whole days across a month end', () => {
    expect(daysBetween(day('2026-11-28'), day('2026-12-03'))).toBe(5);
    expect(daysBetween(day('2026-12-03'), day('2026-11-28'))).toBe(-5);
  });
});

describe('incident records', () => {
  const deadlines = { authority: day('2026-11-18'), subjects: day('2026-11-18') };
  const open = { state: 'open' as const, relevantRisk: null, authorityNotifiedOn: null, subjectsNotifiedOn: null };

  it('show the deadlines running before the assessment, and overdue once past', () => {
    expect(incidentDuties(open, deadlines, day('2026-11-16')).map(item => item.standing)).toEqual(['awaiting_assessment', 'awaiting_assessment']);
    expect(incidentDuties(open, deadlines, day('2026-11-19')).map(item => item.standing)).toEqual(['overdue', 'overdue']);
  });

  it('owe both communications when the risk is relevant, and none when it is not', () => {
    const relevant = { ...open, state: 'assessed' as const, relevantRisk: true, authorityNotifiedOn: day('2026-11-17') };
    expect(incidentDuties(relevant, deadlines, day('2026-11-17'))).toEqual([
      { duty: 'authority', dueOn: '2026-11-18', standing: 'done' },
      { duty: 'subjects', dueOn: '2026-11-18', standing: 'due' },
    ]);
    expect(incidentDuties({ ...open, state: 'assessed', relevantRisk: false }, deadlines, day('2026-12-01'))).toEqual([]);
  });

  it('close only once assessed and, with relevant risk, once both communications were made', () => {
    expect(closeRefusal(open)).toBe('assessment_required');
    expect(closeRefusal({ ...open, state: 'assessed', relevantRisk: true, authorityNotifiedOn: day('2026-11-17') })).toBe('communications_pending');
    expect(closeRefusal({ ...open, state: 'assessed', relevantRisk: true, authorityNotifiedOn: day('2026-11-17'), subjectsNotifiedOn: day('2026-11-17') })).toBeNull();
    expect(closeRefusal({ ...open, state: 'assessed', relevantRisk: false })).toBeNull();
    expect(closeRefusal({ ...open, state: 'closed', relevantRisk: false })).toBe('incident_closed');
  });

  it('note a communication only when one is owed', () => {
    expect(communicationRefusal(open)).toBe('assessment_required');
    expect(communicationRefusal({ ...open, state: 'assessed', relevantRisk: false })).toBe('no_communication_owed');
    expect(communicationRefusal({ ...open, state: 'assessed', relevantRisk: true })).toBeNull();
  });
});

describe('consent records', () => {
  it('cover optional purposes only: never processing the registry declares on another basis', () => {
    expect(consentMayCover(null)).toBe(true);
    expect(consentMayCover('consent')).toBe(true);
    expect(consentMayCover('legal_obligation')).toBe(false);
    expect(consentMayCover('contract')).toBe(false);
  });

  it('are given until withdrawn or until their expiry day, whether or not the expiry was recorded yet', () => {
    const today = day('2026-11-14');
    expect(consentState({ withdrawnAt: null }, today)).toBe('given');
    expect(consentState({ withdrawnAt: '2026-11-14T12:00:00Z' }, today)).toBe('withdrawn');
    expect(consentState({ withdrawnAt: null, expiresOn: day('2026-11-15') }, today)).toBe('given');
    expect(consentState({ withdrawnAt: null, expiresOn: day('2026-11-14') }, today)).toBe('expired');
    expect(consentState({ withdrawnAt: null, expiredAt: '2026-11-10T00:00:00Z', expiresOn: day('2026-11-10') }, today)).toBe('expired');
    expect(consentState({ withdrawnAt: '2026-11-01T12:00:00Z', expiresOn: day('2026-11-10') }, today)).toBe('withdrawn');
  });

  it('are proved by an Acceptance of the subject, or by evidence and the text version; never by a ticked box', () => {
    const today = day('2026-11-14');
    const staff = { means: 'recorded_by_staff', hasAcceptance: false, hasEvidence: true, hasTextVersion: true, givenBy: 'subject', guardianNamed: false, expiresOn: null } as const;
    expect(consentProofProblem(staff, today)).toBeNull();
    expect(consentProofProblem({ ...staff, hasEvidence: false }, today)).toMatchObject({ rule: 'evidence_required', field: 'evidenceDocumentId' });
    expect(consentProofProblem({ ...staff, hasTextVersion: false }, today)).toMatchObject({ rule: 'text_version_required' });
    expect(consentProofProblem({ ...staff, givenBy: 'guardian' }, today)).toMatchObject({ rule: 'guardian_required' });
    expect(consentProofProblem({ ...staff, givenBy: 'guardian', guardianNamed: true }, today)).toBeNull();
    expect(consentProofProblem({ ...staff, expiresOn: today }, today)).toMatchObject({ rule: 'expiry_not_in_future' });
    expect(consentProofProblem({ ...staff, means: 'guest_link' }, today)).toMatchObject({ rule: 'means_not_available', code: 'domain_rule_violated' });
    expect(consentProofProblem({ ...staff, means: 'acceptance' }, today)).toMatchObject({ rule: 'acceptance_required' });
    expect(consentProofProblem({ ...staff, means: 'acceptance', hasAcceptance: true, givenBy: 'guardian', guardianNamed: true }, today)).toMatchObject({ rule: 'acceptance_given_by_subject' });
  });

  it('take purposes an area owns only under its own folder and a Host Permission', () => {
    expect(purposeRegistrationProblem({ code: 'recruiting.talent_pool', owner: 'recruiting', capability: 'huvela.recruiting.manage' })).toBeNull();
    expect(purposeRegistrationProblem({ code: 'recruiting.talent_pool', owner: 'learning', capability: 'huvela.learning.manage' })).toMatch(/not under its owner/);
    expect(purposeRegistrationProblem({ code: 'talent_pool', owner: 'recruiting', capability: 'huvela.recruiting.manage' })).toMatch(/not <module folder>/);
    expect(purposeRegistrationProblem({ code: 'recruiting.talentPool', owner: 'recruiting', capability: 'huvela.recruiting.manage' })).toMatch(/not <module folder>/);
    expect(purposeRegistrationProblem({ code: 'recruiting.talent_pool', owner: 'recruiting', capability: 'recruiting' })).toMatch(/capability/);
  });

  it('compare contacts in one normal form', () => {
    expect(normalizedContact({ email: '  Juliana.Ribeiro@Pessoal.Example ', phone: '+55 (00) 98000-0101' })).toEqual({ email: 'juliana.ribeiro@pessoal.example', phone: '5500980000101' });
    expect(normalizedContact({ email: ' ', phone: '123' })).toEqual({ email: null, phone: null });
  });
});
