/**
 * What the group registers at boot, called from its composition file: the subject kinds of
 * Employer Pay Settings and Tax Allocations.
 */
import { subjectKinds } from '../../../kernel/ids';
import { employerScopeKind, taxAllocationKind } from './employer';

export function registerPayEmployer(): void {
  subjectKinds.register(employerScopeKind, 'pay');
  subjectKinds.register(taxAllocationKind, 'pay');
}
