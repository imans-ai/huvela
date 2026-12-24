import type { Id } from '../../../../kernel/ids';
import type { PathDefinition } from '../model';

export type SuggestionReason = { kind: 'gap'; name: Readonly<Record<string, string>> } | { kind: 'job' | 'level' | 'interest' };

export function reasonsFor(refs: readonly PathDefinition['relevantTo'][number][], signals: {
  gaps: ReadonlyMap<Id, Readonly<Record<string, string>>>; jobs: ReadonlySet<Id>; levels: ReadonlySet<Id>; interests: ReadonlySet<Id>;
}): SuggestionReason[] {
  const reasons: SuggestionReason[] = [];
  for (const ref of refs) {
    const name = ref.kind === 'competency' ? signals.gaps.get(ref.id) : undefined;
    if (name) reasons.push({ kind: 'gap', name });
    if (ref.kind === 'job' && signals.jobs.has(ref.id) && !reasons.some(item => item.kind === 'job')) reasons.push({ kind: 'job' });
    if (ref.kind === 'job_level' && signals.levels.has(ref.id) && !reasons.some(item => item.kind === 'level')) reasons.push({ kind: 'level' });
    if (ref.kind === 'job' && signals.interests.has(ref.id) && !reasons.some(item => item.kind === 'interest')) reasons.push({ kind: 'interest' });
  }
  return reasons;
}
