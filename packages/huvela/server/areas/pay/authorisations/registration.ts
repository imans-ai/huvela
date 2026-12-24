/**
 * What the group registers at boot, called from its composition file: the subject kinds of
 * Deduction Authorisations and Opposition Records.
 */
import { subjectKinds } from '../../../kernel/ids';
import { authorisationKind, oppositionKind } from './kinds';

export function registerPayAuthorisations(): void {
  subjectKinds.register(authorisationKind, 'pay');
  subjectKinds.register(oppositionKind, 'pay');
}
