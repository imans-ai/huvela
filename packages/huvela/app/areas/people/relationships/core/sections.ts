/**
 * Draft entries of the Employment tab: an entry that drafts a relationship of other kinds with its
 * own form, beside the tab's own draft. The tab only reads this registry; a contributing group
 * registers from its own client entry. Sections below a relationship's facts go through the frame's
 * `registerEmploymentSection`.
 *
 * An entry's component is a slideover with `v-model:open`, `personId` and `today`, and emits
 * `saved`.
 */
import type { Component } from 'vue';
import { type FrameContribution, createFrameRegistry } from '../../frames/registry';

export interface DraftEntry extends FrameContribution {
  readonly icon: string;
  readonly component: Component;
}

const draftRegistry = createFrameRegistry<DraftEntry>('Employment tab draft entries');

export const registerDraftEntry = (entry: DraftEntry): void => draftRegistry.register(entry);
export const draftEntries = (): readonly DraftEntry[] => draftRegistry.list();
