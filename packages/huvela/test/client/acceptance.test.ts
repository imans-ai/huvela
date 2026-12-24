/**
 * The acceptance screens' pure helpers (`app/kernel/documents/acceptance.ts`): badge colours, the
 * share of a member list that accepted, the statement locale from the UI locale, and the form states.
 */
import { describe, expect, it } from 'vitest';
import {
  type AcceptanceRequestView, FOLLOW_UP_LOOK, FOLLOW_UP_STATES, type MyAcceptances, type PolicyVersionFollowUp, acceptanceStateColor, acceptedShare,
  ceremonyCandidates, fieldPlaceholder, followUpLabelKey, followUpRows, followUpStateOf, memberStateColor, policySchema, policyState, readingTarget,
  requestById, requestForDocument, signerStateColor, statementLocaleOf, templateSchema, templateState,
} from '../../app/kernel/documents/acceptance';

const request = (id: string, over: Partial<AcceptanceRequestView>): AcceptanceRequestView => ({
  id, documentId: 'd', versionId: 'v', versionNumber: 1, title: null, type: 'other', level: 'acknowledgement', state: 'pending', agreedValue: null, policyId: null,
  contentHash: 'h', createdAt: '2026-01-01T00:00:00Z', closedAt: null, acceptance: null, version: 1, ...over,
});

const accepted = (id: string, documentId: string, at: string): AcceptanceRequestView => request(id, {
  documentId,
  state: 'accepted',
  acceptance: {
    id: `${id}-evidence`, acceptedAt: at, level: 'acknowledgement', contentHash: 'h', statement: 'I read it.', locale: 'en', evidenceSequence: 1,
    authenticationMethod: 'host_session', deviceId: null,
  },
});

describe('acceptance screens', () => {
  it('colours states and computes the share accepted', () => {
    expect(acceptanceStateColor('accepted')).toBe('success');
    expect(acceptanceStateColor('superseded')).toBe('neutral');
    expect(memberStateColor('pending')).toBe('warning');
    expect(acceptedShare({ members: 3, accepted: 2 })).toBe(67);
    expect(acceptedShare({ members: 0, accepted: 0 })).toBe(0);
  });

  it('asks the statement in the UI locale\'s language', () => {
    expect(statementLocaleOf('pt-BR')).toBe('pt-br');
    expect(statementLocaleOf('es')).toBe('es');
    expect(statementLocaleOf('en')).toBe('en');
    expect(statementLocaleOf('fr')).toBe('en');
  });

  it('starts the forms from what is being changed', () => {
    expect(policyState(null)).toEqual({ legalEntityId: '', title: '', level: 'acknowledgement', text: '', reason: '' });
    expect(policySchema.safeParse({ ...policyState(null), title: 'Code', text: 'Be kind.' }).success).toBe(true);
    expect(templateSchema.safeParse({ ...templateState(null), code: 'Bad code', name: 'N', title: 'T', body: 'B' }).success).toBe(false);
    expect(fieldPlaceholder('person.name')).toBe('{{ person.name }}');
  });

  it('offers a ceremony the pending texts Huvela records itself, and colours the signers', () => {
    const candidates = ceremonyCandidates([
      request('a', {}),
      request('b', { state: 'accepted' }),
      request('c', { level: 'qualified_signature' }),
      request('d', { level: 'simple_signature' }),
      request('e', { state: 'refused' }),
    ]);
    expect(candidates.map(item => item.id)).toEqual(['a', 'd']);
    expect(acceptanceStateColor('unable')).toBe('neutral');
    expect(signerStateColor('signed')).toBe('success');
    expect(signerStateColor('pending')).toBe('warning');
    expect(signerStateColor('refused')).toBe('error');
    expect(signerStateColor('superseded')).toBe('neutral');
  });
});

describe('the HR follow-up of a policy', () => {
  const version = (over: Partial<PolicyVersionFollowUp>): PolicyVersionFollowUp => ({
    versionId: 'v2',
    number: 2,
    issuedAt: '2026-01-01T00:00:00Z',
    current: true,
    counts: { accepted: 2, pending: 2, not_applicable: 1, no_sign_in: 1, kiosk_only: 0 },
    hidden: { accepted: 0, pending: 1, not_applicable: 0, no_sign_in: 0, kiosk_only: 0 },
    people: [
      { personId: 'a', name: 'Ana', state: 'accepted', acceptedAt: '2026-01-02T00:00:00Z' },
      { personId: 'b', name: 'Bruno', state: 'accepted', acceptedAt: '2026-01-03T00:00:00Z' },
      { personId: 'c', name: 'Carla', state: 'pending', acceptedAt: null },
      { personId: 'f', name: 'Fabio', state: 'no_sign_in', acceptedAt: null },
      { personId: 'g', name: 'Gil', state: 'not_applicable', acceptedAt: null },
    ],
    ...over,
  });

  it('lists the people of the chosen segment and says how many are outside the reader\'s access', () => {
    expect(followUpRows(version({}), 'pending')).toEqual({ people: [{ personId: 'c', name: 'Carla', state: 'pending', acceptedAt: null }], hidden: 1 });
    expect(followUpRows(version({}), 'accepted').people.map(person => person.name)).toEqual(['Ana', 'Bruno']);
    expect(followUpRows(version({}), 'kiosk_only')).toEqual({ people: [], hidden: 0 });
    expect(followUpRows(version({}), null)).toMatchObject({ hidden: 1 });
    expect(followUpRows(version({}), null).people).toHaveLength(5);
  });

  it('names "pending" as "not accepted" on a superseded version', () => {
    expect(followUpLabelKey('pending', true)).toBe('huvela.acceptance.follow_up.states.pending');
    expect(followUpLabelKey('pending', false)).toBe('huvela.acceptance.follow_up.states.not_accepted');
    expect(followUpLabelKey('no_sign_in', false)).toBe('huvela.acceptance.follow_up.states.no_sign_in');
  });

  it('reads a segment key back as a state, and never draws a state by colour alone next to another of the same tone', () => {
    expect(followUpStateOf('no_sign_in')).toBe('no_sign_in');
    expect(followUpStateOf('elsewhere')).toBeNull();
    expect(followUpStateOf(null)).toBeNull();
    const looks = FOLLOW_UP_STATES.map(state => `${FOLLOW_UP_LOOK[state].tone}/${FOLLOW_UP_LOOK[state].pattern ?? ''}`);
    expect(new Set(looks).size).toBe(FOLLOW_UP_STATES.length);
  });
});

describe('the reading mode', () => {
  const mine: MyAcceptances = {
    linked: true,
    pending: [request('p1', { documentId: 'd1' }), request('p2', { documentId: 'd2' })],
    accepted: [accepted('a1', 'd3', '2026-01-01T00:00:00Z'), accepted('a2', 'd3', '2026-02-01T00:00:00Z'), accepted('a3', 'd1', '2025-12-01T00:00:00Z')],
  };

  it('opens every pending text, one request, or nothing, from the page query', () => {
    expect(readingTarget('all')).toEqual({ kind: 'all' });
    expect(readingTarget('p1')).toEqual({ kind: 'one', requestId: 'p1' });
    expect(readingTarget(['p2', 'p1'])).toEqual({ kind: 'one', requestId: 'p2' });
    expect(readingTarget(undefined)).toBeNull();
    expect(readingTarget('')).toBeNull();
  });

  it('finds the request to read, the pending one first for a Document', () => {
    expect(requestById(mine, 'a2')?.id).toBe('a2');
    expect(requestById(mine, 'missing')).toBeNull();
    expect(requestForDocument(mine, 'd1')?.id).toBe('p1');
    expect(requestForDocument(mine, 'd3')?.id).toBe('a2');
    expect(requestForDocument(mine, 'd9')).toBeNull();
  });
});
