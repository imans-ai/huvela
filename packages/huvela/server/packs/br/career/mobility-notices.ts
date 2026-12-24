/**
 * The Brazil Country Pack's implementation of the `career.mobilityNotices` port.
 */
import { mobilityNoticesPort } from '../../../areas/career/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';

// CLT arts. 468–469. These are review
// prompts; no pay entitlement, consent or legal conclusion is computed from a Job's rank.
export const brMobilityNotices = implementPort(br, mobilityNoticesPort, {
  notices({ kind, rankChange, extended, changesDomicile }) {
    const keys: string[] = [];
    if ((kind === 'cover' || kind === 'stretch') && extended && rankChange === 'higher') keys.push('huvela.career_possibilities.notice.cover');
    if (rankChange === 'lower') keys.push('huvela.career_possibilities.notice.demotion');
    if (kind === 'rotation' && changesDomicile) keys.push('huvela.career_possibilities.notice.domicile');
    return keys;
  },
});
