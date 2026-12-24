import { describe, expect, it } from 'vitest';
import { Instant } from '../../../../kernel/time';
import { type PublicationFacts, type SpaceFacts, type Viewer, type Visibility, decideVisibility, officialArchiveEnd, spaceOpen } from './visibility';

const NOW = Instant.parse('2026-11-14T12:00:00Z');
const at = (text: string) => Instant.parse(text);

const worker: Viewer = { stage: 'worker', kinds: ['employee'] };
const company: SpaceFacts = { kind: 'company', member: false };
const plant: SpaceFacts = { kind: 'rule_bound', member: true };
const published: PublicationFacts = { lifecycle: 'published', moderation: 'clear', publishedAt: at('2026-11-01T09:00:00Z'), expiresAt: null, addressed: true };

interface Case {
  readonly name: string;
  readonly viewer?: Viewer;
  readonly space?: SpaceFacts;
  readonly publication?: Partial<PublicationFacts>;
  readonly official?: boolean;
  readonly authorOrModerator?: boolean;
  readonly expected: Visibility;
}

const visible = (archived = false, flagged = false): Visibility => ({ visible: true, archived, flagged });
const hidden = (reason: Extract<Visibility, { visible: false }>['reason']): Visibility => ({ visible: false, reason });

/** The visibility rule as a table: one row per step, each changing one fact of a visible case. */
const cases: readonly Case[] = [
  { name: 'a worker reads a published announcement of the Company Space', expected: visible() },
  { name: 'an intern and an officer are admitted to the Company Space', viewer: { stage: 'worker', kinds: ['intern', 'officer'] }, expected: visible() },
  { name: 'an external worker is not admitted to the Company Space', viewer: { stage: 'worker', kinds: ['external_worker'] }, expected: hidden('relationship_kind') },
  { name: 'a contractor with a second, employee relationship is admitted', viewer: { stage: 'worker', kinds: ['contractor', 'employee'] }, expected: visible() },
  { name: 'a pre-hire sees nothing outside the Welcome Space', viewer: { stage: 'pre_hire', kinds: [] }, expected: hidden('stage') },
  { name: 'a pre-hire is admitted to the Welcome Space', viewer: { stage: 'pre_hire', kinds: [] }, space: { kind: 'welcome', member: true }, expected: visible() },
  { name: 'an eligible worker is shown Welcome content', space: { kind: 'welcome', member: true }, expected: visible() },
  { name: 'a former worker sees nothing', viewer: { stage: 'former', kinds: [] }, expected: hidden('stage') },
  { name: 'a Host User linked to no Person sees nothing', viewer: { stage: 'unlinked', kinds: [] }, expected: hidden('stage') },
  { name: 'a member of a Rule-bound Space reads it', space: plant, expected: visible() },
  { name: 'a non-member of a Rule-bound Space does not', space: { kind: 'rule_bound', member: false }, expected: hidden('space') },
  { name: 'an external worker the plant Audience matches reads the plant Space', viewer: { stage: 'worker', kinds: ['external_worker'] }, space: plant, expected: visible() },
  { name: 'a draft is not read', publication: { lifecycle: 'draft', publishedAt: null }, expected: hidden('lifecycle') },
  { name: 'an item in review is not read', publication: { lifecycle: 'in_review', publishedAt: null }, expected: hidden('lifecycle') },
  { name: 'a scheduled item is not read before its time', publication: { lifecycle: 'scheduled', publishedAt: null }, expected: hidden('lifecycle') },
  { name: 'a withdrawn item is not read', publication: { lifecycle: 'archived' }, expected: hidden('lifecycle') },
  { name: 'an item published in the future is not read yet', publication: { publishedAt: at('2026-11-15T09:00:00Z') }, expected: hidden('lifecycle') },
  { name: 'an expired item leaves the feed', publication: { expiresAt: at('2026-11-10T00:00:00Z') }, expected: hidden('expired') },
  { name: 'an item expiring at this instant has expired', publication: { expiresAt: NOW }, expected: hidden('expired') },
  { name: 'an expired item stays on the Official list, archived', publication: { expiresAt: at('2026-11-10T00:00:00Z') }, official: true, expected: visible(true) },
  { name: 'an item expired 24 months ago leaves the Official list', publication: { expiresAt: at('2024-11-14T12:00:00Z') }, official: true, expected: hidden('expired') },
  { name: 'an item not yet expired is read', publication: { expiresAt: at('2026-12-01T00:00:00Z') }, expected: visible() },
  { name: 'a hidden item is not read by others', publication: { moderation: 'hidden_under_review' }, expected: hidden('moderation') },
  { name: 'a removed item is read by its author, flagged', publication: { moderation: 'removed' }, authorOrModerator: true, expected: visible(false, true) },
  { name: 'an item whose Audience does not match is not read', publication: { addressed: false }, expected: hidden('audience') },
  { name: 'a held Read Confirmation Request keeps the version readable', publication: { addressed: false, confirmationHeld: true }, expected: visible() },
  { name: 'the Space decides before the Audience', space: { kind: 'rule_bound', member: false }, publication: { addressed: true }, expected: hidden('space') },
  { name: 'the Actor Stage decides before the Audience', viewer: { stage: 'former', kinds: [] }, publication: { addressed: true, confirmationHeld: true }, expected: hidden('stage') },
];

describe('the visibility rule', () => {
  for (const item of cases) {
    it(item.name, () => {
      expect(decideVisibility({
        viewer: item.viewer ?? worker,
        space: item.space ?? company,
        publication: { ...published, ...item.publication },
        official: item.official ?? false,
        authorOrModerator: item.authorOrModerator ?? false,
        now: NOW,
      })).toEqual(item.expected);
    });
  }

  it('decides the Space part alone for the SQL form', () => {
    expect(spaceOpen(worker, company)).toBeNull();
    expect(spaceOpen({ stage: 'worker', kinds: ['contractor'] }, company)).toBe('relationship_kind');
    expect(spaceOpen(worker, { kind: 'rule_bound', member: false })).toBe('space');
  });

  it('keeps the Official archive for 24 months after expiry, to the instant', () => {
    expect(officialArchiveEnd(at('2026-02-28T15:30:00Z'))).toBe('2028-02-28T15:30:00.000Z');
    expect(officialArchiveEnd(at('2024-02-29T00:00:00Z'))).toBe('2026-02-28T00:00:00.000Z');
  });
});
