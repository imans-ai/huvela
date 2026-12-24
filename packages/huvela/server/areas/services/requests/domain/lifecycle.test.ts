import { describe, expect, it } from 'vitest';
import { REQUEST_STATES, messageBody, may, myRequestsState, requesterState, stateAfter, waitsToTell } from './lifecycle';

describe('the life cycle of a Service Request', () => {
  it('lets agents and the requester post only while the request is active', () => {
    const active = REQUEST_STATES.filter(state => may('reply', state));
    expect(active).toEqual(['open', 'waiting_requester', 'on_hold']);
    expect(REQUEST_STATES.filter(state => may('requester_reply', state))).toEqual(active);
    // An Internal Note may still be added to a resolved request, never after it closed or was cancelled.
    expect(REQUEST_STATES.filter(state => may('note', state))).toEqual(['open', 'waiting_requester', 'on_hold', 'resolved']);
  });

  it('moves between states as the log says', () => {
    expect(stateAfter('ask', 'open')).toBe('waiting_requester');
    expect(stateAfter('requester_reply', 'waiting_requester')).toBe('open');
    // A requester's message while on hold keeps the hold.
    expect(stateAfter('requester_reply', 'on_hold')).toBe('on_hold');
    expect(stateAfter('reply', 'on_hold')).toBe('on_hold');
    expect(stateAfter('hold', 'open')).toBe('on_hold');
    expect(stateAfter('resume', 'on_hold')).toBe('open');
    expect(stateAfter('resolve', 'waiting_requester')).toBe('resolved');
    expect(stateAfter('cancel', 'open')).toBe('cancelled');
  });

  it('never resumes or resolves a request held for its approval by hand', () => {
    expect(may('resume', 'on_hold', 'third_party')).toBe(true);
    expect(may('resume', 'on_hold', 'approval')).toBe(false);
    expect(may('resolve', 'on_hold', 'approval')).toBe(false);
    expect(may('hold', 'on_hold')).toBe(false);
    expect(may('resolve', 'resolved')).toBe(false);
    expect(may('cancel', 'resolved')).toBe(false);
  });

  it('shows the requester plain words, never the hold reason', () => {
    expect(requesterState('open', false)).toBe('received');
    expect(requesterState('open', true)).toBe('being_handled');
    expect(requesterState('on_hold', false)).toBe('being_handled');
    expect(requesterState('waiting_requester', true)).toBe('waiting_for_you');
    expect(myRequestsState('waiting_requester')).toBe('waiting_for_you');
    expect(myRequestsState('on_hold')).toBe('in_progress');
    expect(myRequestsState('resolved')).toBe('done');
    expect(myRequestsState('cancelled')).toBe('cancelled');
  });

  it('keeps a Reply in To tell until it was delivered in the app, in person or by phone', () => {
    expect(waitsToTell([])).toBe(true);
    expect(waitsToTell([{ method: 'printed', outcome: 'delivered' }])).toBe(true);
    expect(waitsToTell([{ method: 'phone', outcome: 'attempted' }])).toBe(true);
    expect(waitsToTell([{ method: 'phone', outcome: 'attempted' }, { method: 'in_person', outcome: 'delivered' }])).toBe(false);
    expect(waitsToTell([{ method: 'in_app', outcome: 'delivered' }])).toBe(false);
  });

  it('takes plain text bodies of at most 5,000 characters', () => {
    expect(messageBody('  Obrigado.  ')).toEqual({ body: 'Obrigado.' });
    expect(messageBody(' ')).toEqual({ problem: 'body_required' });
    expect(messageBody('a'.repeat(5001))).toEqual({ problem: 'body_too_long' });
  });
});
