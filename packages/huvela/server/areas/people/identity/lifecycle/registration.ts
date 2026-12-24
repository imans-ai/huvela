/**
 * What the group registers at boot, called from its composition file: the merge's subject kind,
 * how the `people` area's own tables move on a merge, the handler of the due work at the end of
 * the operational window, the window's People setting, the Access tab's rule (HR, never the
 * person themself) and the header badge of a merged Person's tombstone.
 */
import { subjectKinds } from '../../../../kernel/ids';
import { registerMergeRepoint } from '../../../../kernel/people-port';
import { registerWorkHandler } from '../../../../kernel/scheduler';
import { findPerson } from '../persons/person-rows';
import { type RecordBadgeSource, type RecordTabRule, registerPeopleSetting, registerRecordBadges, registerRecordTabRule } from '../persons/ports';
import { personMergeKind } from './kinds';
import { peopleMergeRepoint } from './repoint';
import { onRestrictAfterEnd, operationalWindowSetting, restrictAfterEndWork } from './retention';

/** The Access tab of the Person Record: who can see this person, for HR. */
export const ACCESS_TAB = 'identity-lifecycle.access';

const accessTab: RecordTabRule = { id: ACCESS_TAB, visible: (_ctx, viewer) => !viewer.self && viewer.can('huvela.people.manage') };

/** A tombstone says so in the Person Record's header. */
const mergedBadge: RecordBadgeSource = {
  id: 'identity-lifecycle.merged',
  async badges(ctx, viewer) {
    const row = await findPerson(ctx, viewer.personId);
    return row.mergedIntoId ? [{ labelKey: 'huvela.people.identity_lifecycle.badges.merged', color: 'neutral' }] : [];
  },
};

export function registerLifecycle(): void {
  subjectKinds.register(personMergeKind, 'people');
  registerMergeRepoint(peopleMergeRepoint);
  registerWorkHandler(restrictAfterEndWork, onRestrictAfterEnd);
  registerPeopleSetting(operationalWindowSetting);
  registerRecordTabRule(accessTab);
  registerRecordBadges(mergedBadge);
}
