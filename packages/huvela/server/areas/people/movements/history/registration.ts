/**
 * What the group registers at boot, from its composition file: the History tab of the Person
 * Record, shown to a viewer who reads `employment` about the Person.
 */
import { type RecordTabRule, registerRecordTabRule } from '../../identity/persons/ports';

/** The History tab of the Person Record. */
export const HISTORY_TAB = 'movements-history.history';

const historyTab: RecordTabRule = {
  id: HISTORY_TAB,
  visible: (_ctx, viewer) => viewer.classes.includes('employment'),
};

export function registerMovementsHistory(): void {
  registerRecordTabRule(historyTab);
}
