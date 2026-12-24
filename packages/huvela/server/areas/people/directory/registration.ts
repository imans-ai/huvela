/**
 * What the group contributes to other parts of the `people` area, registered at boot by its
 * composition file (the registries live in the persons group, which this group's files may not
 * import but by type):
 *
 * - The Visibility tab of the Person Record (`directory.visibility`), for holders of
 *   `huvela.visibility.restrict`, never on one's own record.
 * - A header badge when a restriction is in force, for the same viewers.
 * - The name veil: a restricted Person's name is left out of `personNames` for a viewer who neither
 *   is them nor reaches them under `huvela.people.view`.
 * - The People settings keys: directory scope and listed kinds.
 */
import type { Id } from '../../../kernel/ids';
import type { NameVeil, RecordBadgeSource, RecordTabRule } from '../identity/persons/ports';
import { directoryPhotoUrls, directoryScopeSetting, listedKindsSetting, restrictedPersons, veiledPersons } from './directory-at';
import { directoryToday } from './kinds';

/** The Visibility tab of the Person Record, client and server under the same id. */
export const VISIBILITY_TAB = 'directory.visibility';

const RESTRICT = 'huvela.visibility.restrict';

export const visibilityTab: RecordTabRule = {
  id: VISIBILITY_TAB,
  visible: (_ctx, viewer) => !viewer.self && viewer.can(RESTRICT),
};

export const restrictionBadges: RecordBadgeSource = {
  id: 'directory.restriction',
  async badges(ctx, viewer) {
    if (viewer.self || !viewer.can(RESTRICT)) return [];
    const restricted = await restrictedPersons(ctx, [viewer.personId], directoryToday(ctx));
    return restricted.has(viewer.personId) ? [{ labelKey: 'huvela.people.directory.restriction.badge', color: 'warning' }] : [];
  },
};

export const restrictionVeil: NameVeil = {
  id: 'directory.restriction',
  veiled: (ctx, personIds: readonly Id[]) => veiledPersons(ctx, personIds, directoryToday(ctx)),
};

/** The People settings keys this group declares. */
export { directoryScopeSetting, listedKindsSetting };

export const directoryPhotos = { id: 'people.directory', urls: directoryPhotoUrls };
