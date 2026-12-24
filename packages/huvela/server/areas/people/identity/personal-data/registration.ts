/**
 * What the group registers at boot, called from its composition file: its subject kinds, the
 * Personal Data Change Request type, the two Notification types, the preferred names and contact
 * signals `identity/persons` asked for, the Contact and profile tab of the Person Record, the
 * immigration worklist of the people list and its due work, the field-group policies key of the
 * People settings, and how far the derived rules reach:
 *
 * - `huvela.people.manage` is reached by no derived rule: a line manager neither reads nor decides
 *   a Personal Data Change Request, and nobody changes their own data through it.
 *
 * A person changes or asks to change their own data under `huvela.self.use`, which the access
 * module registers (written under the self rule, reached by no reporting line).
 */
import { registerCapability } from '../../../../kernel/access';
import { registerRequestType } from '../../../../kernel/approvals';
import { registerSubjectAuthorizer } from '../../../../kernel/documents';
import { subjectKinds } from '../../../../kernel/ids';
import { registerNotificationType } from '../../../../kernel/notifications';
import { registerWorkHandler } from '../../../../kernel/scheduler';
import { registerPublishedProfiles } from '../../directory';
import { type RecordTabRule, registerContactSignals, registerPeopleListWorklist, registerPeopleSetting, registerPreferredNames, registerRecordTabRule } from '../persons/ports';
import { addressSlotKind, changeRequestKind, emergencyContactKind, immigrationKind, profileKind, profilePhotoKind } from './kinds';
import { changeRequestDecidedType, personalDataChangedType } from './notices';
import { authorizeProfilePhoto, publishedProfilePhotos } from './photos';
import { policiesSetting } from './policies';
import { STAFF_REQUESTS } from './request-views';
import { changeRequestType } from './request-type';
import { contactSignals, preferredNames } from './signals';
import { immigrationExpiring, immigrationExpiringWork, onImmigrationExpiring } from './work';

/** The Contact and profile tab of the Person Record (addresses, contacts, emergency contacts, immigration, profile, changes). */
export const PERSONAL_DATA_TAB = 'identity-personal-data.personal-data';

const personalDataTab: RecordTabRule = {
  id: PERSONAL_DATA_TAB,
  visible: (_ctx, viewer) => !viewer.self && (viewer.classes.includes('personal_identity') || viewer.classes.includes('directory')),
};

export function registerPersonalData(): void {
  subjectKinds.register(changeRequestKind, 'people');
  subjectKinds.register(addressSlotKind, 'people');
  subjectKinds.register(emergencyContactKind, 'people');
  subjectKinds.register(immigrationKind, 'people');
  subjectKinds.register(profileKind, 'people');
  subjectKinds.register(profilePhotoKind, 'people');
  registerSubjectAuthorizer(profilePhotoKind, authorizeProfilePhoto, { perDocument: true });
  registerPublishedProfiles(publishedProfilePhotos);
  registerCapability(STAFF_REQUESTS, { owner: 'people', self: 'none', manager: 'none' });
  registerRequestType(changeRequestType);
  registerNotificationType(personalDataChangedType);
  registerNotificationType(changeRequestDecidedType);
  registerPreferredNames(preferredNames);
  registerContactSignals(contactSignals);
  registerRecordTabRule(personalDataTab);
  registerPeopleListWorklist(immigrationExpiring);
  registerPeopleSetting(policiesSetting);
  registerWorkHandler(immigrationExpiringWork, onImmigrationExpiring);
}
