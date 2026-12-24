/**
 * Composition registration of operation group `directory` of the `people` area: its subject kind,
 * its People settings keys (directory scope, listed kinds), the Person Record's Visibility tab and
 * restriction badge, and the name veil that gives other screens the restriction placeholder. Run at
 * boot by `server/composition/people.ts`, in the group order.
 */
import { subjectKinds } from '../../kernel/ids';
import { directoryPhotos, directoryScopeSetting, listedKindsSetting, restrictionBadges, restrictionVeil, visibilityRestrictionKind, visibilityTab } from '../../areas/people';
import { registerNameVeil, registerPeopleSetting, registerPersonPhotos, registerRecordBadges, registerRecordTabRule } from '../../areas/people/ports';

export function register(): void {
  registerPersonPhotos(directoryPhotos);
  subjectKinds.register(visibilityRestrictionKind, 'people');
  registerPeopleSetting(directoryScopeSetting);
  registerPeopleSetting(listedKindsSetting);
  registerRecordTabRule(visibilityTab);
  registerRecordBadges(restrictionBadges);
  registerNameVeil(restrictionVeil);
}
