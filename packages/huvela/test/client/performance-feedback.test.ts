/**
 * The Feedback screens' pure helpers on the client (`app/areas/performance/feedback/model.ts`): the
 * parts in the framework's order, the received list split into new, read and archived, the text as
 * sent, the composer's own check and who the composer says will read the item.
 */
import { describe, expect, it } from 'vitest';
import { audienceOf, bodyToSend, draftProblem, partsOf, splitReceived, textIn } from '../../app/areas/performance/feedback/model';
import type { FeedbackItem, RecipientView } from '../../app/areas/performance/feedback/types';

const item = (id: string, over: Partial<FeedbackItem> = {}): FeedbackItem => ({
  id,
  version: 1,
  reader: 'recipient',
  author: { personId: 'a', name: 'Ana' },
  recipient: { personId: 'b', name: 'Bruno', relationshipId: 'r1' },
  framework: 'none',
  body: { text: 'Obrigada' },
  visibility: 'recipient',
  state: 'sent',
  opened: true,
  editable: false,
  archived: false,
  competency: null,
  goalId: null,
  answersRequest: false,
  reportedByViewer: false,
  sentAt: '2026-11-10T12:00:00Z',
  editedAt: null,
  ...over,
});

const recipient = (relationships: RecipientView['relationships']): RecipientView => ({
  personId: 'b',
  name: 'Bruno',
  hasAccount: true,
  relationships,
  relationshipRequired: relationships.length > 1,
});

describe('the Feedback screens', () => {
  it('lists the filled parts in the framework\'s order', () => {
    expect(partsOf('sbi', { impact: 'Mudou', behaviour: 'Fez', situation: '' })).toEqual([{ part: 'behaviour', text: 'Fez' }, { part: 'impact', text: 'Mudou' }]);
    expect(partsOf('none', null)).toEqual([]);
  });

  it('splits what was received into new, read and archived', () => {
    const split = splitReceived([item('new', { opened: false, body: null }), item('read'), item('redacted', { opened: false, state: 'redacted', body: null }), item('old', { archived: true })]);
    expect(split.unread.map(entry => entry.id)).toEqual(['new']);
    expect(split.read.map(entry => entry.id)).toEqual(['read', 'redacted']);
    expect(split.archived.map(entry => entry.id)).toEqual(['old']);
  });

  it('sends only the framework\'s own parts, trimmed, and checks them as the server does', () => {
    expect(bodyToSend('start_stop_continue', { start: ' Revisar ', stop: '', text: 'fora' })).toEqual({ start: 'Revisar' });
    expect(draftProblem('sbi', { situation: 'Na reunião' })).toBe('body_required');
    expect(draftProblem('sbi', { behaviour: 'Explicou' })).toBeNull();
    expect(draftProblem('none', { text: 'x'.repeat(2001) })).toBe('part_too_long');
  });

  it('names the manager today of the chosen relationship, and asks for one when there are several', () => {
    const one = recipient([{ relationshipId: 'r1', legalEntityId: 'e1', manager: { personId: 'm', name: 'Marta' } }]);
    expect(audienceOf(one, 'recipient', null)).toEqual({ recipient: 'Bruno', manager: null, needsRelationship: false });
    expect(audienceOf(one, 'recipient_and_manager', null)).toEqual({ recipient: 'Bruno', manager: 'Marta', needsRelationship: false });
    const two = recipient([
      { relationshipId: 'r1', legalEntityId: 'e1', manager: { personId: 'm', name: 'Marta' } },
      { relationshipId: 'r2', legalEntityId: 'e2', manager: null },
    ]);
    expect(audienceOf(two, 'recipient_and_manager', null)).toMatchObject({ manager: null, needsRelationship: true });
    expect(audienceOf(two, 'recipient_and_manager', 'r2')).toEqual({ recipient: 'Bruno', manager: null, needsRelationship: false });
  });

  it('reads a text in the viewer\'s locale, else the default', () => {
    expect(textIn({ 'pt-br': 'Respeito', 'en': 'Respect' }, 'en')).toBe('Respect');
    expect(textIn({ 'pt-br': 'Respeito' }, 'es')).toBe('Respeito');
  });
});
