/**
 * What the group registers at boot, called from its composition file: the subject kinds of Tax
 * Profiles and Pay Declarations. The packs' `pay.records` is registered by the composition file.
 */
import { subjectKinds } from '../../../kernel/ids';
import { declarationKind, taxProfileKind } from './kinds';

export function registerPayTax(): void {
  subjectKinds.register(taxProfileKind, 'pay');
  subjectKinds.register(declarationKind, 'pay');
}
