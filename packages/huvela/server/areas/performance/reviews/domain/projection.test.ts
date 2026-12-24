/**
 * The role × stage × template projection of a review (ADR 0104), as a
 * table of cases: which parts each reader sees. The privacy-critical table of the area.
 */
import { describe, expect, it } from 'vitest';
import type { ReviewState } from '../../cycles/schema';
import { type ProjectionFacts, type ReviewPart, type ReviewRole, projectReview } from './projection';

const facts = (role: ReviewRole, state: ReviewState, extra: Partial<ProjectionFacts> = {}): ProjectionFacts => ({
  role,
  state,
  developmentOnly: false,
  selfSubmitted: true,
  managerSubmitted: true,
  concluded: state === 'ready' || state === 'released',
  ...extra,
});

const parts = (input: ProjectionFacts) => [...projectReview(input)].sort();

/** [role, state, extra facts, parts seen]: every row of the access matrix. */
const CASES: readonly (readonly [ReviewRole, ReviewState, Partial<ProjectionFacts>, readonly ReviewPart[]])[] = [
  ['reviewee', 'collecting', {}, ['own_form', 'stage']],
  ['reviewee', 'concluding', {}, ['own_form', 'stage']],
  ['reviewee', 'ready', {}, ['own_form', 'stage']],
  ['reviewee', 'released', {}, ['acknowledgement', 'result_document', 'stage']],
  ['reviewing_manager', 'collecting', {}, ['manager_answers', 'raters', 'stage']],
  ['reviewing_manager', 'concluding', {}, ['computed', 'conclusion_form', 'manager_answers', 'raters', 'self_answers', 'stage']],
  ['reviewing_manager', 'concluding', { selfSubmitted: false }, ['computed', 'conclusion_form', 'manager_answers', 'raters', 'stage']],
  ['reviewing_manager', 'concluding', { concluded: true }, ['computed', 'conclusion', 'conclusion_form', 'manager_answers', 'raters', 'self_answers', 'stage']],
  ['reviewing_manager', 'ready', {}, ['computed', 'conclusion', 'manager_answers', 'raters', 'release', 'self_answers', 'stage']],
  ['reviewing_manager', 'released', {}, ['acknowledgement', 'computed', 'conclusion', 'manager_answers', 'raters', 'result_document', 'self_answers', 'stage']],
  ['reviewing_manager', 'concluding', { developmentOnly: true }, ['conclusion_form', 'manager_answers', 'raters', 'self_answers', 'stage']],
  ['line_manager', 'collecting', {}, ['stage']],
  ['line_manager', 'ready', {}, ['stage']],
  ['line_manager', 'released', {}, ['result_summary', 'stage']],
  ['upper_manager', 'collecting', {}, ['stage']],
  ['upper_manager', 'released', {}, ['stage']],
  ['hr', 'collecting', { selfSubmitted: false, managerSubmitted: false }, ['raters', 'stage']],
  ['hr', 'collecting', { managerSubmitted: false }, ['raters', 'self_answers', 'stage']],
  ['hr', 'concluding', {}, ['computed', 'manager_answers', 'raters', 'self_answers', 'stage']],
  ['hr', 'ready', {}, ['computed', 'conclusion', 'manager_answers', 'raters', 'release', 'self_answers', 'stage']],
  ['hr', 'released', {}, ['acknowledgement', 'computed', 'conclusion', 'manager_answers', 'raters', 'result_document', 'self_answers', 'stage']],
  ['hr', 'released', { developmentOnly: true }, ['acknowledgement', 'conclusion', 'manager_answers', 'raters', 'result_document', 'self_answers', 'stage']],
];

describe('projectReview', () => {
  it.each(CASES)('%s at %s %o sees %o', (role, state, extra, expected) => {
    expect(parts(facts(role, state, extra))).toEqual([...expected].sort());
  });

  it('never shows the reviewee the Computed Value, the raters or the manager\'s answers outside the document', () => {
    for (const state of ['collecting', 'concluding', 'calibrating', 'ready', 'released'] as const) {
      const seen = projectReview(facts('reviewee', state));
      for (const part of ['computed', 'raters', 'manager_answers', 'self_answers', 'conclusion'] as const) expect(seen.has(part)).toBe(false);
    }
  });

  it('never shows a line manager anything but the stage before release, and the summary after', () => {
    for (const state of ['collecting', 'concluding', 'ready'] as const) expect(parts(facts('line_manager', state))).toEqual(['stage']);
  });
});
