import { describe, expect, it } from 'vitest';
import { newId } from '../../../../kernel/ids';
import { evaluatePath } from './progress';
import { reasonsFor } from './suggestions';

describe('Learning Path rules', () => {
  it('waits for the first unmet required step only on ordered paths', () => {
    const steps = ['reading', 'optional', 'certificate'].map(key => ({ key, required: key !== 'optional',
      target: { id: newId(), kind: key === 'certificate' ? 'certification' as const : 'item' as const } }));
    const path = { title: 'Induction', relevantTo: [], steps };
    expect(evaluatePath({ ...path, order: 'ordered' }, () => false).steps.map(step => step.state)).toEqual(['available', 'optional', 'blocked']);
    expect(evaluatePath({ ...path, order: 'free' }, () => false).steps.map(step => step.state)).toEqual(['available', 'optional', 'available']);
    expect(evaluatePath({ ...path, order: 'ordered' }, step => step.key === 'reading').complete).toBe(false);
    expect(evaluatePath({ ...path, order: 'ordered' }, step => step.required).complete).toBe(true);
  });

  it('uses named gaps, relevant job levels and shared interests as distinct reasons', () => {
    const [competency, targetJob, level, unshared] = [newId(), newId(), newId(), newId()] as const;
    const gaps = new Map([[competency, { en: 'Planning' }]]);
    expect(reasonsFor([{ kind: 'competency', id: competency }, { kind: 'job_level', id: level }, { kind: 'job', id: unshared }, { kind: 'job', id: targetJob }],
      { gaps, jobs: new Set(), levels: new Set([level]), interests: new Set([targetJob]) })).toEqual([
      { kind: 'gap', name: { en: 'Planning' } }, { kind: 'level' }, { kind: 'interest' },
    ]);
  });
});
