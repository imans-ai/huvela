import { describe, expect, it } from 'vitest';
import { Instant } from '../../../../../kernel/time';
import { draftDeletable } from './drafts';

const at = (text: string) => Instant.parse(text);
const created = at('2026-03-01T12:00:00Z');

describe('deleting a draft never submitted', () => {
  it('is allowed for a draft whose Movements are all drafts, up to 30 days after its creation', () => {
    expect(draftDeletable({ recordState: 'draft', movementStates: ['draft'], createdAt: created, now: at('2026-03-01T12:05:00Z') })).toBe('deletable');
    expect(draftDeletable({ recordState: 'draft', movementStates: [], createdAt: created, now: at('2026-03-31T12:00:00Z') })).toBe('deletable');
  });

  it('is refused after 30 days', () => {
    expect(draftDeletable({ recordState: 'draft', movementStates: ['draft'], createdAt: created, now: at('2026-03-31T12:00:01Z') })).toBe('draft_too_old');
  });

  it('is refused once the hire was submitted, and for a record that is no longer a draft', () => {
    expect(draftDeletable({ recordState: 'draft', movementStates: ['pending'], createdAt: created, now: created })).toBe('draft_submitted');
    expect(draftDeletable({ recordState: 'confirmed', movementStates: ['applied'], createdAt: created, now: created })).toBe('not_a_draft');
    expect(draftDeletable({ recordState: 'cancelled', movementStates: ['withdrawn'], createdAt: created, now: created })).toBe('not_a_draft');
  });
});
