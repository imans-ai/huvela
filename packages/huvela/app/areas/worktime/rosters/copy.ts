/**
 * The words of a roster finding, as every screen of the group shows them: the code's copy with its
 * seconds as hours, a date for the day it refers to, and the limit or the kind of change in words.
 */
import { hoursOf } from '../arrangements';
import { findingParams } from './grid';
import type { RosterFinding } from './types';

const KEY = 'huvela.worktime.rosters';

export function useFindingText() {
  const { t, locale } = useI18n();
  return (finding: RosterFinding): string => {
    const params = findingParams(finding.params, hoursOf);
    if (typeof params.limit === 'string') params.limit = t(`${KEY}.limits.${params.limit}`);
    if (typeof params.change === 'string') params.change = t(`${KEY}.changes.${params.change}`);
    if (typeof params.other === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.other)) {
      params.other = new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${params.other}T00:00:00Z`));
    }
    return t(`${KEY}.findings.${finding.code}`, params);
  };
}
