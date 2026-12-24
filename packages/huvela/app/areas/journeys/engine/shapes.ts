/**
 * The pure part of the engine's screens: how the board groups its cards, how a Journey becomes a
 * phase track and lanes on a day ruler, and the editor's changes to a draft. No Nuxt or Vue
 * runtime import; tested under `test/client/journeys-engine.test.ts`.
 */
import type { Board, JourneyCard, JourneyItem, JourneyKind, JourneyView, Phase, TemplateDefinition, TemplateItem, Worklist } from './types';

/** One kind's cards on the board, in columns by the Phase each Journey is in (in the order Phases first appear). */
export interface BoardSection {
  readonly kind: JourneyKind;
  readonly columns: readonly { readonly phase: Phase | null; readonly cards: readonly JourneyCard[] }[];
}

/** The board's cards by kind and Phase, optionally narrowed to one worklist. */
export function boardSections(board: Board, worklist: Worklist | null): BoardSection[] {
  const allowed = worklist ? new Set(board.worklists[worklist]) : null;
  const cards = board.cards.filter(card => allowed === null || allowed.has(card.id));
  const kinds = [...new Set(cards.map(card => card.kind))];
  return kinds.map((kind) => {
    const columns: { phase: Phase | null; cards: JourneyCard[] }[] = [];
    for (const card of cards.filter(item => item.kind === kind)) {
      const key = card.phase?.key ?? null;
      let column = columns.find(item => (item.phase?.key ?? null) === key);
      if (!column) {
        column = { phase: card.phase, cards: [] };
        columns.push(column);
      }
      column.cards.push(card);
    }
    return { kind, columns };
  });
}

/** How far a Phase has come: every Task closed, the first with an open one, or not reached. */
export type PhaseState = 'done' | 'current' | 'waiting';

export function phaseStates(view: Pick<JourneyView, 'phases' | 'items'>): { readonly phase: Phase; readonly state: PhaseState; readonly open: number; readonly overdue: number }[] {
  let current = false;
  return view.phases.map((phase) => {
    const items = view.items.filter(item => item.phase === phase.key);
    const open = items.filter(item => item.taskState === 'open').length;
    const overdue = items.filter(item => item.overdue).length;
    let state: PhaseState = 'done';
    if (open > 0) {
      state = current ? 'waiting' : 'current';
      current = true;
    }
    return { phase, state, open, overdue };
  });
}

/** Adds whole days to a calendar date. */
export function plusDays(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** The day ruler of a Journey: ten days before its primary Reference Date to ninety after, widened to hold every due day. */
export function rulerOf(view: Pick<JourneyView, 'referenceDates' | 'primaryReference' | 'items'>): { readonly from: string; readonly to: string } {
  const anchor = view.referenceDates[view.primaryReference] ?? view.items.find(item => item.dueOn)?.dueOn ?? '2000-01-01';
  const days = view.items.flatMap(item => [item.dueOn, item.originalDueOn].filter((day): day is string => day !== null));
  const from = [plusDays(anchor, -10), ...days].sort()[0]!;
  const to = plusDays([plusDays(anchor, 90), ...days].sort().at(-1)!, 1);
  return { from, to };
}

/** Who a Task's lane is: its Journey Role, or the owners' names for an owner rule. */
export function laneOf(item: JourneyItem): string {
  if (item.ownerRole) return `role:${item.ownerRole}`;
  return `owners:${item.owners.map(owner => owner.personId ?? '').sort().join(',')}`;
}

/** The items by lane, in the order lanes first appear. */
export function itemsByLane(items: readonly JourneyItem[]): { readonly lane: string; readonly items: readonly JourneyItem[] }[] {
  const lanes: { lane: string; items: JourneyItem[] }[] = [];
  for (const item of items) {
    const lane = laneOf(item);
    let found = lanes.find(entry => entry.lane === lane);
    if (!found) {
      found = { lane, items: [] };
      lanes.push(found);
    }
    found.items.push(item);
  }
  return lanes;
}

/** A snake_case key not yet used, from a title. */
export function keyFrom(title: string, taken: readonly string[]): string {
  const base = title.normalize('NFD').replace(/[\u0300-\u036F]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(?=[0-9])/, 'item_').slice(0, 40) || 'item';
  const safe = base.startsWith('pack_') ? `own_${base}` : base;
  if (!taken.includes(safe)) return safe;
  for (let n = 2; ; n += 1) if (!taken.includes(`${safe}_${n}`)) return `${safe}_${n}`;
}

/** A new item at the end of a Phase. */
export function newItem(definition: TemplateDefinition, phase: string, title: string): TemplateItem {
  return {
    key: keyFrom(title, definition.items.map(item => item.key)),
    title,
    phase,
    class: 'operational',
    required: true,
    owner: { kind: 'line_manager', level: 1 },
    due: null,
    dependsOn: [],
    conditions: [],
    completion: { kind: 'confirmation' },
  };
}

/** Moves an item to a Phase, before the item at `index` of that Phase (at its end when `index` is past it). */
export function moveItem(definition: TemplateDefinition, key: string, phase: string, index: number): TemplateDefinition {
  const moving = definition.items.find(item => item.key === key);
  if (!moving) return definition;
  const rest = definition.items.filter(item => item.key !== key);
  const inPhase = rest.filter(item => item.phase === phase);
  const before = inPhase[index];
  const moved = { ...moving, phase };
  const at = before ? rest.indexOf(before) : (inPhase.length > 0 ? rest.indexOf(inPhase.at(-1)!) + 1 : rest.length);
  return { ...definition, items: [...rest.slice(0, at), moved, ...rest.slice(at)] };
}

/** Removes an item and every reference other items make to it. */
export function removeItem(definition: TemplateDefinition, key: string): TemplateDefinition {
  return {
    ...definition,
    items: definition.items.filter(item => item.key !== key).map(item => ({
      ...item,
      dependsOn: item.dependsOn.filter(dependency => dependency !== key),
      due: item.due?.kind === 'after_item' && item.due.item === key ? null : item.due,
    })),
  };
}

/** Where a due rule puts an item on the ruler, in days from the primary Reference Date, or `null`. */
export function offsetOf(item: TemplateItem, primary: string): number | null {
  const due = item.due;
  if (!due || due.kind !== 'reference' || due.reference !== primary) return null;
  return due.direction === 'before' ? -due.offset : due.offset;
}

/** The empty draft a new template starts from. */
export function emptyDefinition(phaseTitle: string): TemplateDefinition {
  return { phases: [{ key: 'phase_1', title: phaseTitle }], items: [] };
}
