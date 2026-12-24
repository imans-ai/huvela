/**
 * The unit page's panel registry: how another area adds a section to a unit's detail without `org`
 * importing it (ADR 0016: `people` builds on `org`, never the reverse). The people area registers
 * the unit's head and members from its client entry:
 *
 * ```ts
 * registerUnitPanel({ id: 'management.head', labelKey: 'huvela.people.unit_panel.head', order: 10, component: UnitHeadPanel });
 * ```
 *
 * The component receives `unitId` and `on` (the date the page reads). Registering an id again
 * replaces the earlier entry in place; panels show by `order`, then registration order.
 */
import type { Component, MaybeRefOrGetter } from 'vue';
import type { HuvelaQuery } from '../../../kernel/screens';
import type { UnitSummary } from './graph';

export interface UnitPanel {
  /** `<group>.<name>`, such as `management.head`. */
  readonly id: string;
  /** Copy key of the panel's heading. */
  readonly labelKey: string;
  readonly order?: number;
  /** Receives the props `unitId: string` and `on: string`. */
  readonly component: Component;
}

const panels: UnitPanel[] = [];

export function registerUnitPanel(panel: UnitPanel): void {
  const index = panels.findIndex(item => item.id === panel.id);
  if (index === -1) panels.push(panel);
  else panels[index] = panel;
}

/** The registered panels, by `order`, then registration order. */
export function unitPanels(): readonly UnitPanel[] {
  return panels
    .map((panel, index) => ({ panel, index }))
    .sort((a, b) => (a.panel.order ?? 0) - (b.panel.order ?? 0) || a.index - b.index)
    .map(item => item.panel);
}

// ---------------------------------------------------------------------------------------------
// the unit summaries: what the chart's boxes say about a unit's people

/**
 * How another area tells the units chart about a unit's people (the head, an Acting Manager,
 * headcount, open positions) without `org` importing it (ADR 0016). The people area registers one
 * from its client entry:
 *
 * ```ts
 * registerUnitSummary({ id: 'directory.heads', read: useUnitSummaries });
 * ```
 *
 * `read(on)` is called once in the screen's setup, with the date the screen reads, and answers a
 * read of the summaries by unit id. A read that fails (the viewer may not read it) leaves the boxes
 * without a head line and says so; it is never an error of the page.
 */
export interface UnitSummarySource {
  /** `<group>.<name>`, such as `directory.heads`. */
  readonly id: string;
  readonly read: (on: MaybeRefOrGetter<string>) => HuvelaQuery<Readonly<Record<string, UnitSummary>>>;
}

const summarySources: UnitSummarySource[] = [];

export function registerUnitSummary(source: UnitSummarySource): void {
  const index = summarySources.findIndex(item => item.id === source.id);
  if (index === -1) summarySources.push(source);
  else summarySources[index] = source;
}

/** The registered sources, in registration order. */
export function unitSummarySources(): readonly UnitSummarySource[] {
  return summarySources;
}
