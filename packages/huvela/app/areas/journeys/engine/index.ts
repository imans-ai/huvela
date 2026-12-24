/**
 * Operation group `engine` of the `journeys` area, client side: the reads and commands of the
 * engine routes, `JourneyBoard`, `JourneyView` with its forms, `TemplateEditor` with
 * `TemplatePreview`, `HoldingsList`, "My journeys" and "Team journeys", the Person Record tab
 * "Journeys" (registered in the people frame) and the Home cards "My plan", "Starting this week"
 * and "Leaving this week". Never imports `server/`.
 */
import { defineHomeCard } from '../../../kernel/screens';
import { registerRecordTab } from '../../people';
import JourneysTab from './JourneysTab.vue';
import LeavingSoonCard from './LeavingSoonCard.vue';
import MyPlanCard from './MyPlanCard.vue';
import StartingSoonCard from './StartingSoonCard.vue';

/** The tab's id, the same as the server's rule (`server/composition/journeys/engine.ts`). */
export const JOURNEYS_TAB = 'engine.journeys';

registerRecordTab({ id: JOURNEYS_TAB, labelKey: 'huvela.journeys.engine.tab.title', order: 70, component: JourneysTab });

export const homeCards = [
  defineHomeCard({ id: 'journeys.my-plan', component: MyPlanCard }),
  defineHomeCard({ id: 'journeys.starting-this-week', component: StartingSoonCard }),
  defineHomeCard({ id: 'journeys.leaving-this-week', component: LeavingSoonCard }),
];

export {
  useConditionOptions, useHoldings, useJourney, useJourneyBoard, useJourneyCommands, useJourneyTemplate, useJourneyTemplates, useJourneysOf, useMyJourneys,
  useResolution, useTeamJourneys,
} from './queries';
export { boardSections, emptyDefinition, itemsByLane, keyFrom, moveItem, newItem, offsetOf, phaseStates, removeItem, rulerOf } from './shapes';
export { JOURNEY_KINDS, JOURNEY_STATES, REFERENCE_DATES, WAIVER_CLASSES, WORKLISTS } from './types';
export type {
  Board, Completion, DateChangePreview, DueRule, HoldingsView, ItemOwner, JourneyCard, JourneyItem, JourneyKind, JourneyState, MyJourney, Phase, Predicate, Resolution, TemplateDefinition, TemplateDetail, TemplateItem, TemplateSummary, WaiverClass, Worklist,
} from './types';
export { default as JourneyBoard } from './JourneyBoard.vue';
export { default as JourneyView } from './JourneyView.vue';
export { default as TemplateEditor } from './TemplateEditor.vue';
export { default as TemplatePreview } from './TemplatePreview.vue';
export { default as HoldingsList } from './HoldingsList.vue';
export { default as MyJourneys } from './MyJourneys.vue';
export { default as TeamJourneys } from './TeamJourneys.vue';
export { JourneysTab };
