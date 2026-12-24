/**
 * Operation group `relationships/chains` of the `people` area, client side: ends and chains.
 * Re-exported by the area's client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - Contributions: the chain section of the Employment tab (the chain, the recognised service, the
 *   end and the actions: terminate, cancel a termination, reinstate, rehire or convert, transfer to
 *   another Legal Entity, correct); the people list's "leaving" worklist and succession filter; the
 *   manager's Home card "Leaving your team" (and the area's list of the relationships groups'
 *   Home cards, with the core group's).
 * - `FormerWorkerNotice` for the new-person and draft steps (rehire detection), and `useChain` for
 *   any screen that shows a Person's chain.
 */
import { defineHomeCard } from '../../../../kernel/screens';
import { headcountTrendCard } from '../core';
import { registerEmploymentSection, registerPeopleFilter, registerPeopleWorklist } from '../../frames';
import ChainSection from './ChainSection.vue';
import LeavingReportsCard from './LeavingReportsCard.vue';
import SuccessionFilter from './SuccessionFilter.vue';
import { CHAIN_SECTION, LEAVING_REPORTS_CARD, LEAVING_WORKLIST, SUCCESSION_FILTER } from './types';

const KEY = 'huvela.people.relationships_chains';

registerEmploymentSection({ id: CHAIN_SECTION, labelKey: `${KEY}.title`, order: 20, component: ChainSection });
registerPeopleWorklist({ id: LEAVING_WORKLIST, labelKey: `${KEY}.list.leaving`, order: 30 });
registerPeopleFilter({ id: SUCCESSION_FILTER, labelKey: `${KEY}.list.succession_filter`, order: 70, component: SuccessionFilter });

/**
 * The client halves of the relationships groups' Home cards: the manager's "Leaving your team" and
 * the core group's HR card of active relationships. The people area's client entry re-exports this
 * one list (an area entry has one `homeCards`).
 */
export const homeCards = [defineHomeCard({ id: LEAVING_REPORTS_CARD, component: LeavingReportsCard }), headcountTrendCard];

export { default as FormerWorkerNotice } from './FormerWorkerNotice.vue';
export { ChainSection };
export {
  useCancelTermination, useChain, useCorrectChain, useDraftSuccessor, useEndingOptions, useFormerWorkers, useLeavingReports, useRequestReinstatement,
  useRequestTermination, useResubmitEnding, useTransfer, useWithdrawEnding,
} from './queries';
export { SUCCESSION_KINDS, appliedTermination, openEnding } from './types';
export type { ChainChapter, ChainView, EndingEntry, FormerWorker, LeavingReport, SuccessionKind } from './types';
