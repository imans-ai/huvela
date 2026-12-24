/**
 * The frames of the `people` area: shared pages that operation groups and other areas fill through
 * a registry instead of editing the page. A contribution is registered from the contributing
 * group's own client file, when its entry is evaluated:
 *
 * ```ts
 * // app/areas/people/relationships/core/index.ts
 * registerRecordTab({ id: 'relationships-core.employment', labelKey: '…', order: 30, component: EmploymentTab });
 * ```
 *
 * Each frame page belongs to the module that owns its route and only reads its registry; the
 * component contract of a contribution (its props and events) is documented by that page.
 */
import type { Component } from 'vue';
import { type FrameContribution, createFrameRegistry } from './registry';

export type { FrameContribution } from './registry';
export { followsAsOf, readAsOf, withAsOf } from './as-of';

/**
 * A tab of the Person Record (`/huvela/people/[id]`). The record query lists the tab ids the
 * viewer may open; the frame shows a registered tab only when the query lists it.
 *
 * The record can be read as of another day (`?asOf=`). A tab with `followsAsOf: true` receives the
 * prop `asOf` (an ISO date, or `null` for today) and reads its effective-dated facts on that day,
 * showing only what the viewer may see today about it; above any other tab the frame says it is
 * shown as of today.
 */
export interface RecordTab extends FrameContribution {
  readonly component: Component;
  /** The tab reads its facts on the record's "as of" date (prop `asOf`). */
  readonly followsAsOf?: boolean;
}

/**
 * A worklist of the people list (`/huvela/people`): a named view the list asks its query for by
 * id (`worklist: <id>`); the contributing group answers it on the server.
 */
export type PeopleWorklist = FrameContribution;

/**
 * A filter of the people list: a control that edits one value of the list query's filters. It
 * appears in the list's filter slideover, so the component renders its own labelled field
 * (`UFormField` with `label`) around an `ImansMultiSelect`, `ImansTreeMultiSelect` or similar, and
 * may render nothing while there is nothing to choose. It receives `modelValue` (one value, or a
 * comma list of values any of which matches: `filterValues` and `filterValue` convert) and `label`,
 * and emits `update:modelValue` (`''` for any).
 */
export interface PeopleFilter extends FrameContribution {
  readonly component: Component;
}

/** The values a people-list filter holds: none for `''`, else its comma list. */
export function filterValues(value: string | null | undefined): string[] {
  return [...new Set((value ?? '').split(',').map(item => item.trim()).filter(item => item !== ''))];
}

/** The `modelValue` of a people-list filter for the values chosen: `''` for none (any). */
export function filterValue(values: readonly string[]): string {
  return filterValues(values.join(',')).join(',');
}

const RESERVED_PARAMS = new Set(['q', 'page', 'size', 'worklist', 'sort']);

/**
 * The URL names of the people list's filters, by contribution id: the part after the group
 * (`relationships-placement.unit` → `unit`), or the whole id when that name is taken.
 */
export function peopleFilterParams(ids: readonly string[]): Record<string, string> {
  const taken = new Set(RESERVED_PARAMS);
  const out: Record<string, string> = {};
  for (const id of ids) {
    const short = id.slice(id.indexOf('.') + 1);
    const param = taken.has(short) ? id : short;
    taken.add(param);
    out[id] = param;
  }
  return out;
}

/**
 * A step of the Movement form: the section that edits one fact group. `id` is `<group>.<fact group
 * code>`. The component receives `legalEntityId`, `effectiveDate` and `personId`, and edits the
 * group's proposed value through `v-model` (sent under the fact group's code). The hire's draft form
 * (the Employment tab) renders every registered step.
 */
export interface MovementStep extends FrameContribution {
  readonly component: Component;
}

/**
 * A section of the Employment tab of the Person Record, shown below the selected relationship's
 * facts. The component receives `personId` and `relationshipId`; the tab remounts it after a change.
 */
export interface EmploymentSection extends FrameContribution {
  readonly component: Component;
}

/**
 * A panel of the Movement form shown while the form's type is one of `appliesTo` (career's
 * readiness for a promotion), beside the consequence panel. It informs and never stops the
 * Movement. The component receives, read-only, `relationshipId`, `personId`, `legalEntityId`,
 * `type`, `effectiveDate`, `reasonCode` (or `null`) and `changes` (the values by fact-group code),
 * and renders nothing when it has nothing to say. Warnings computed on the server go through
 * `registerMovementWarningSource` and show in the consequence panel.
 */
export interface MovementPanel extends FrameContribution {
  /** The Movement types (`job_change`, `transfer`...) it is shown for. */
  readonly appliesTo: readonly string[];
  readonly component: Component;
}

/**
 * A block of "My team" (`/huvela/team`), below the team summary (such as services' "Team
 * services"). The component receives no props, reads what it shows through its own query, and
 * renders nothing when it has nothing to show; it shows only what the viewer may open about their
 * current reports. A count goes through the server's `registerTeamSummarySource` instead.
 */
export interface TeamBlock extends FrameContribution {
  readonly component: Component;
}

/** A section of People settings (`/huvela/settings/people`), with its own heading and form. */
export interface PeopleSettingsSection extends FrameContribution {
  readonly component: Component;
}

const recordTabRegistry = createFrameRegistry<RecordTab>('Person Record tabs');
const worklistRegistry = createFrameRegistry<PeopleWorklist>('people-list worklists');
const filterRegistry = createFrameRegistry<PeopleFilter>('people-list filters');
const movementStepRegistry = createFrameRegistry<MovementStep>('Movement form steps');
const settingsSectionRegistry = createFrameRegistry<PeopleSettingsSection>('People settings sections');
const employmentSectionRegistry = createFrameRegistry<EmploymentSection>('Employment tab sections');
const movementPanelRegistry = createFrameRegistry<MovementPanel>('Movement form panels');
const teamBlockRegistry = createFrameRegistry<TeamBlock>('My team blocks');

export const registerRecordTab = (tab: RecordTab): void => recordTabRegistry.register(tab);
export const recordTabs = (): readonly RecordTab[] => recordTabRegistry.list();

export const registerPeopleWorklist = (worklist: PeopleWorklist): void => worklistRegistry.register(worklist);
export const peopleWorklists = (): readonly PeopleWorklist[] => worklistRegistry.list();

export const registerPeopleFilter = (filter: PeopleFilter): void => filterRegistry.register(filter);
export const peopleFilters = (): readonly PeopleFilter[] => filterRegistry.list();

export const registerMovementStep = (step: MovementStep): void => movementStepRegistry.register(step);
export const movementSteps = (): readonly MovementStep[] => movementStepRegistry.list();

export const registerPeopleSettingsSection = (section: PeopleSettingsSection): void => settingsSectionRegistry.register(section);
export const peopleSettingsSections = (): readonly PeopleSettingsSection[] => settingsSectionRegistry.list();

export const registerEmploymentSection = (section: EmploymentSection): void => employmentSectionRegistry.register(section);
export const employmentSections = (): readonly EmploymentSection[] => employmentSectionRegistry.list();

export const registerMovementPanel = (panel: MovementPanel): void => {
  if (panel.appliesTo.length === 0) throw new Error(`Movement form panels: ${panel.id} must name the Movement types it is shown for`);
  movementPanelRegistry.register(panel);
};
export const movementPanels = (): readonly MovementPanel[] => movementPanelRegistry.list();
/** The panels shown for a Movement type, in order. */
export const movementPanelsFor = (type: string): readonly MovementPanel[] => movementPanelRegistry.list().filter(panel => panel.appliesTo.includes(type));

export const registerTeamBlock = (block: TeamBlock): void => teamBlockRegistry.register(block);
export const teamBlocks = (): readonly TeamBlock[] => teamBlockRegistry.list();
