import { subjectKinds } from '../../../kernel/ids';
import { awardKind, budgetKind, overrideKind, planKind, runKind, versionKind } from './store';

export function registerVariableSubjects(): void {
  for (const kind of [awardKind, budgetKind, overrideKind, planKind, runKind, versionKind]) subjectKinds.register(kind, 'compensation');
}
