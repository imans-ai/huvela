import type { PathDefinition } from '../model';

export function evaluatePath(definition: PathDefinition, isSatisfied: (step: PathDefinition['steps'][number]) => boolean) {
  let blocked = false;
  const steps = definition.steps.map((step) => {
    if (isSatisfied(step)) return { ...step, state: 'satisfied' as const };
    if (!step.required) return { ...step, state: 'optional' as const };
    const state = blocked ? 'blocked' as const : 'available' as const;
    blocked = definition.order === 'ordered';
    return { ...step, state };
  });
  return {
    complete: steps.every(step => !step.required || step.state === 'satisfied'),
    started: steps.some(step => step.state === 'satisfied'),
    steps,
  };
}
