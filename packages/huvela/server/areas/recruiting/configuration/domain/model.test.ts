import { describe, expect, it } from 'vitest';
import { type StageLine, outcomeFitsClass, stageProblem } from './model';

const pipeline = (...kinds: StageLine['kind'][]): StageLine[] => kinds.map((kind, index) => ({ kind, name: `Etapa ${index + 1}` }));

describe('stageProblem', () => {
  it('accepts one application stage, one offer stage last and sourcing first', () => {
    expect(stageProblem(pipeline('sourcing', 'application', 'screening', 'interview', 'interview', 'decision', 'offer'))).toBeNull();
    expect(stageProblem(pipeline('application', 'offer'))).toBeNull();
  });

  it('refuses a pipeline of fewer than two or more than twenty stages', () => {
    expect(stageProblem(pipeline('application'))).toEqual({ rule: 'stages_too_few', index: null });
    expect(stageProblem(pipeline('application', ...Array<StageLine['kind']>(19).fill('interview'), 'offer'))).toEqual({ rule: 'stages_too_many', index: null });
  });

  it('needs exactly one application stage and one offer stage, the offer last', () => {
    expect(stageProblem(pipeline('screening', 'offer'))).toEqual({ rule: 'application_stage_count', index: null });
    expect(stageProblem(pipeline('application', 'application', 'offer'))).toEqual({ rule: 'application_stage_count', index: 1 });
    expect(stageProblem(pipeline('application', 'interview'))).toEqual({ rule: 'offer_stage_count', index: null });
    expect(stageProblem(pipeline('application', 'offer', 'offer'))).toEqual({ rule: 'offer_stage_count', index: 2 });
    expect(stageProblem(pipeline('application', 'offer', 'decision'))).toEqual({ rule: 'offer_not_last', index: 1 });
  });

  it('puts sourcing only first', () => {
    expect(stageProblem(pipeline('application', 'sourcing', 'offer'))).toEqual({ rule: 'sourcing_not_first', index: 1 });
  });

  it('needs a name on every stage, and no name twice', () => {
    expect(stageProblem([{ kind: 'application', name: '  ' }, { kind: 'offer', name: 'Proposta' }])).toEqual({ rule: 'stage_name_required', index: 0 });
    expect(stageProblem([{ kind: 'application', name: 'Triagem' }, { kind: 'interview', name: 'triagem ' }, { kind: 'offer', name: 'Proposta' }]))
      .toEqual({ rule: 'stage_name_repeated', index: 1 });
  });
});

describe('outcomeFitsClass', () => {
  it('rejects for the person, withdraws for the candidate, and lets a process reason close either way', () => {
    expect(outcomeFitsClass('rejected', 'person')).toBe(true);
    expect(outcomeFitsClass('withdrawn', 'person')).toBe(false);
    expect(outcomeFitsClass('withdrawn', 'candidate')).toBe(true);
    expect(outcomeFitsClass('rejected', 'candidate')).toBe(false);
    expect(outcomeFitsClass('hired', 'process')).toBe(true);
    expect(outcomeFitsClass('rejected', 'process')).toBe(true);
  });
});
