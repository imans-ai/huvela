import { describe, expect, it } from 'vitest';
import { type Id, newId } from '../../../../kernel/ids';
import { type Instant, LocalDate } from '../../../../kernel/time';
import {
  type FeedbackReader, type FeedbackState, type FeedbackVisibility, answerVisibility, checkBody, editable, invitationStateOn, readerOf, requestStateOn,
  showsBody,
} from './visibility';

const author = newId();
const recipient = newId();
const manager = newId();
const colleague = newId();
const OPENED = '2026-11-10T09:00:00Z' as Instant;

function item(visibility: FeedbackVisibility, state: FeedbackState = 'sent') {
  return { state, visibility, authorPersonId: author, recipientPersonId: recipient };
}

describe('visibility as of the read', () => {
  const cases: readonly { viewer: Id | null; managesRecipient: boolean; visibility: FeedbackVisibility; state?: FeedbackState; reads: FeedbackReader | null }[] = [
    { viewer: recipient, managesRecipient: false, visibility: 'recipient', reads: 'recipient' },
    { viewer: author, managesRecipient: false, visibility: 'recipient', reads: 'author' },
    { viewer: manager, managesRecipient: true, visibility: 'recipient', reads: null },
    { viewer: manager, managesRecipient: true, visibility: 'recipient_and_manager', reads: 'manager' },
    // The manager of yesterday who no longer manages the relationship today reads nothing.
    { viewer: manager, managesRecipient: false, visibility: 'recipient_and_manager', reads: null },
    { viewer: colleague, managesRecipient: false, visibility: 'recipient_and_manager', reads: null },
    { viewer: null, managesRecipient: true, visibility: 'recipient_and_manager', reads: null },
    // A withdrawn item is hidden from everyone, its author and recipient included.
    { viewer: recipient, managesRecipient: false, visibility: 'recipient', state: 'withdrawn', reads: null },
    { viewer: author, managesRecipient: false, visibility: 'recipient', state: 'withdrawn', reads: null },
    { viewer: manager, managesRecipient: true, visibility: 'recipient_and_manager', state: 'withdrawn', reads: null },
    // A redacted item stays readable as a stub to those who read it.
    { viewer: recipient, managesRecipient: false, visibility: 'recipient', state: 'redacted', reads: 'recipient' },
    { viewer: manager, managesRecipient: true, visibility: 'recipient_and_manager', state: 'redacted', reads: 'manager' },
  ];
  it.each(cases)('$viewer as manager $managesRecipient, $visibility, $state: $reads', (entry) => {
    expect(readerOf(item(entry.visibility, entry.state), { personId: entry.viewer, managesRecipient: entry.managesRecipient })).toBe(entry.reads);
  });

  it('the recipient is the recipient even when they also manage the relationship', () => {
    expect(readerOf(item('recipient'), { personId: recipient, managesRecipient: true })).toBe('recipient');
  });
});

describe('the edit lock', () => {
  it('lets the author edit a sent item until its recipient first opens it', () => {
    expect(editable({ state: 'sent', firstOpenedAt: null })).toBe(true);
    expect(editable({ state: 'sent', firstOpenedAt: OPENED })).toBe(false);
  });

  it('never lets a withdrawn or redacted item be edited', () => {
    expect(editable({ state: 'withdrawn', firstOpenedAt: null })).toBe(false);
    expect(editable({ state: 'redacted', firstOpenedAt: null })).toBe(false);
  });

  it('shows the recipient the text only once they opened it, and nobody the text of a redacted item', () => {
    expect(showsBody('recipient', { state: 'sent', firstOpenedAt: null })).toBe(false);
    expect(showsBody('recipient', { state: 'sent', firstOpenedAt: OPENED })).toBe(true);
    expect(showsBody('author', { state: 'sent', firstOpenedAt: null })).toBe(true);
    expect(showsBody('manager', { state: 'sent', firstOpenedAt: null })).toBe(true);
    expect(showsBody('author', { state: 'redacted', firstOpenedAt: OPENED })).toBe(false);
  });
});

describe('the text of each framework', () => {
  it('keeps the filled parts, trimmed', () => {
    expect(checkBody('sbi', { situation: ' Na reunião ', behaviour: 'Explicou o plano', impact: '' })).toEqual({ body: { situation: 'Na reunião', behaviour: 'Explicou o plano' } });
    expect(checkBody('start_stop_continue', { continue: 'Revisar comigo' })).toEqual({ body: { continue: 'Revisar comigo' } });
  });

  it('requires the behaviour of an SBI and some text otherwise', () => {
    expect(checkBody('sbi', { situation: 'Na reunião' })).toEqual({ problem: { rule: 'body_required', field: ['body', 'behaviour'] } });
    expect(checkBody('none', { text: '   ' })).toEqual({ problem: { rule: 'body_required', field: ['body', 'text'] } });
  });

  it('refuses a part of another framework and a part too long', () => {
    expect(checkBody('none', { start: 'x' })).toEqual({ problem: { rule: 'unknown_part', field: ['body', 'start'] } });
    expect(checkBody('none', { text: 'x'.repeat(2001) })).toEqual({ problem: { rule: 'part_too_long', field: ['body', 'text'] } });
  });
});

describe('requests as of a day', () => {
  const due = LocalDate.parse('2026-11-20');

  it('reads a pending invitation as expired the day after its due date', () => {
    expect(invitationStateOn('pending', due, due)).toBe('pending');
    expect(invitationStateOn('pending', due, LocalDate.addDays(due, 1))).toBe('expired');
    expect(invitationStateOn('declined', due, LocalDate.addDays(due, 1))).toBe('declined');
  });

  it('keeps a request open while one invitation is pending', () => {
    expect(requestStateOn(['answered', 'pending'], due, due)).toBe('open');
    expect(requestStateOn(['answered', 'pending'], due, LocalDate.addDays(due, 1))).toBe('closed');
    expect(requestStateOn(['answered', 'declined'], due, due)).toBe('closed');
  });

  it('defaults an answer to the recipient alone when the subject asked, with the manager when the manager asked', () => {
    expect(answerVisibility('self')).toBe('recipient');
    expect(answerVisibility('manager')).toBe('recipient_and_manager');
  });
});
