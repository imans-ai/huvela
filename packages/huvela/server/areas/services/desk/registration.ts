/**
 * What the `desk` group registers at boot, called from its composition file: the subject kind of a
 * Desk.
 */
import { subjectKinds } from '../../../kernel/ids';
import { contactPreferenceKind } from './contact';
import { deskKind } from './kinds';

export function registerDesk(): void {
  subjectKinds.register(deskKind, 'services');
  subjectKinds.register(contactPreferenceKind, 'services');
}
