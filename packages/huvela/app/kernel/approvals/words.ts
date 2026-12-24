/**
 * The words a route is put in on screen (`RouteWords` of `./route-flow`): the user's translation,
 * the names of Access Profiles and the names of a Request Type's facts.
 */
import { useI18n } from '#imports';
import { profileKeyLabel } from '../access';
import { factName } from './forms';
import type { RouteWords } from './route-flow';

export function useRouteWords(): RouteWords {
  const { t, te } = useI18n();
  return {
    t: (key, params = {}, plural) => (plural === undefined ? t(key, params) : t(key, params, plural)),
    profile: key => profileKeyLabel(key, t),
    fact: key => factName(key, t, te),
  };
}
