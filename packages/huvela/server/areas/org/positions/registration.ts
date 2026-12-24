/**
 * What the `positions` group registers at boot, called from its composition part: the subject kind
 * of a Position. The `org.usage` answer for Positions and the import sheet are registered by the
 * composition part itself.
 */
import { subjectKinds } from '../../../kernel/ids';
import { orgPositionKind } from './kinds';

export function registerOrgPositions(): void {
  subjectKinds.register(orgPositionKind, 'org');
}
