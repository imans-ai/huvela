/**
 * The org chart as a pure function of the unit tree and the Directory's listing on a date (ADR
 * 0016): a window of units around a root, each with its head, the Acting Manager labelled beside a
 * vacant or absent substantive holder, and its members; a placeholder wherever a Visibility
 * Restriction hides a person, so the tree stays intact; Dotted-line Managers as edges only when
 * asked.
 *
 * Loading is lazy and has no depth limit: the client asks for a root and a depth and expands a unit
 * by asking again with that unit as the root. On a phone it asks for depth 1 and shows the path up.
 */
import type { Id } from '../../../../kernel/ids';
import { BADGED_KINDS, type DirectoryKind } from './listing';

/** A unit of the tree, as the structure module returns it (depth first). */
export interface ChartUnitInput {
  readonly id: Id;
  readonly parentId: Id | null;
  readonly name: string;
}

/** Who manages a unit on the chart's date (ADR 0016), as relationship ids, from the management group. */
export interface UnitManagement {
  /** The substantive Unit Head; `null`: vacant. */
  readonly head: Id | null;
  /** The Acting Manager over the headship or covering the head; `null`: nobody acts. */
  readonly acting: Id | null;
  /** Whom a vacant headship nobody acts for resolves to, walking up the tree. */
  readonly inherited: Id | null;
}

/** A listed relationship, as the chart needs it. */
export interface ChartMemberInput {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string;
  readonly initials: string;
  readonly kind: DirectoryKind;
  readonly jobTitle: string | null;
  readonly unitId: Id | null;
  readonly dottedLineManagerIds: readonly Id[];
}

/** A person in the chart. */
export interface ChartPerson {
  readonly kind: 'person';
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly name: string;
  readonly initials: string;
  readonly jobTitle: string | null;
  /** `null` for an employee; otherwise the kind, for the badge. */
  readonly badge: DirectoryKind | null;
}

/** Someone a Visibility Restriction hides: the box stays, with nothing about them. */
export interface ChartPlaceholder {
  readonly kind: 'restricted';
}

export type ChartSlot = ChartPerson | ChartPlaceholder;

export interface ChartUnit {
  readonly id: Id;
  readonly name: string;
  readonly parentId: Id | null;
  /** 0 for the window's root. */
  readonly level: number;
  /** Sub-units in the viewer's scope. */
  readonly childCount: number;
  /** Whether the sub-units are in this window (otherwise the client asks for them). */
  readonly expanded: boolean;
  /** The substantive head, a placeholder, or `null` when vacant or not visible to the viewer. */
  readonly head: ChartSlot | null;
  readonly vacant: boolean;
  /** Who acts for a vacant or absent head, labelled beside the substantive holder. */
  readonly acting: ChartSlot | null;
  /** Whom a vacant headship resolves to, walking up the tree. */
  readonly inheritedManager: ChartSlot | null;
  /** The unit's people other than the head and the acting holder. */
  readonly members: readonly ChartSlot[];
}

/** A dotted line: the person in the window, and the Dotted-line Manager (who may sit outside it). */
export interface ChartEdge {
  readonly from: ChartPerson;
  readonly to: ChartPerson;
}

export interface OrgChartWindow {
  readonly rootUnitId: Id | null;
  /** From the top of the tree down to the root's parent, for "one level up". */
  readonly path: readonly { readonly id: Id; readonly name: string }[];
  readonly units: readonly ChartUnit[];
  /** Dotted lines between people in the window; `null` when not asked for. */
  readonly dottedLines: readonly ChartEdge[] | null;
}

export interface ChartInput {
  readonly units: readonly ChartUnitInput[];
  /** Who manages each unit; a unit left out has no head, acting holder or inherited manager. */
  readonly management: (unitId: Id) => UnitManagement;
  readonly members: readonly ChartMemberInput[];
  /** Restricted relationships and the unit each sits in. */
  readonly placeholders: ReadonlyMap<Id, Id | null>;
  /** The unit to centre on; default the top of the tree. */
  readonly rootUnitId: Id | null;
  /** Levels below the root to include, at least 1. */
  readonly depth: number;
  readonly dottedLines: boolean;
}

const RESTRICTED: ChartPlaceholder = { kind: 'restricted' };

export function personOf(member: ChartMemberInput): ChartPerson {
  return {
    kind: 'person',
    personId: member.personId,
    relationshipId: member.relationshipId,
    name: member.name,
    initials: member.initials,
    jobTitle: member.jobTitle,
    badge: BADGED_KINDS.includes(member.kind) ? member.kind : null,
  };
}

/** The window of the org chart. A root outside the tree (or the scope) falls back to the top. */
export function assembleChart(input: ChartInput): OrgChartWindow {
  const byId = new Map(input.units.map(unit => [unit.id, unit]));
  const children = new Map<Id | null, ChartUnitInput[]>();
  for (const unit of input.units) {
    const parent = unit.parentId !== null && byId.has(unit.parentId) ? unit.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), unit]);
  }
  const tops = children.get(null) ?? [];
  const root = input.rootUnitId !== null && byId.has(input.rootUnitId) ? byId.get(input.rootUnitId)! : tops[0] ?? null;
  if (root === null) return { rootUnitId: null, path: [], units: [], dottedLines: input.dottedLines ? [] : null };

  const path: { id: Id; name: string }[] = [];
  let parent = root.parentId !== null ? byId.get(root.parentId) : undefined;
  const seen = new Set<Id>([root.id]);
  while (parent && !seen.has(parent.id)) {
    seen.add(parent.id);
    path.unshift({ id: parent.id, name: parent.name });
    parent = parent.parentId !== null ? byId.get(parent.parentId) : undefined;
  }

  const depth = Math.max(1, Math.floor(input.depth));
  const window: { unit: ChartUnitInput; level: number }[] = [];
  const walk = (unit: ChartUnitInput, level: number) => {
    window.push({ unit, level });
    if (level >= depth) return;
    for (const child of children.get(unit.id) ?? []) walk(child, level + 1);
  };
  // A root given explicitly is shown alone; with no root, every top unit of the scope is.
  if (input.rootUnitId !== null && byId.has(input.rootUnitId)) walk(root, 0);
  else for (const top of tops) walk(top, 0);

  const membersOf = new Map<Id, ChartMemberInput[]>();
  const byRelationship = new Map<Id, ChartMemberInput>();
  for (const member of input.members) {
    byRelationship.set(member.relationshipId, member);
    if (member.unitId !== null) membersOf.set(member.unitId, [...(membersOf.get(member.unitId) ?? []), member]);
  }
  const placeholdersOf = new Map<Id, Id[]>();
  for (const [relationshipId, unitId] of input.placeholders) if (unitId !== null) placeholdersOf.set(unitId, [...(placeholdersOf.get(unitId) ?? []), relationshipId]);

  const slotOf = (relationshipId: Id | null): ChartSlot | null => {
    if (relationshipId === null) return null;
    const member = byRelationship.get(relationshipId);
    if (member) return personOf(member);
    return input.placeholders.has(relationshipId) ? RESTRICTED : null;
  };

  const units: ChartUnit[] = window.map(({ unit, level }) => {
    const { head, acting, inherited } = input.management(unit.id);
    const shownApart = new Set([head, acting].filter((id): id is Id => id !== null));
    const members: ChartSlot[] = [
      ...(membersOf.get(unit.id) ?? []).filter(member => !shownApart.has(member.relationshipId)).map(personOf),
      ...Array.from({ length: placeholdersOf.get(unit.id)?.filter(id => !shownApart.has(id)).length ?? 0 }, () => RESTRICTED),
    ];
    const childCount = (children.get(unit.id) ?? []).length;
    return {
      id: unit.id,
      name: unit.name,
      parentId: unit.parentId,
      level,
      childCount,
      expanded: childCount === 0 || level < depth,
      head: slotOf(head),
      vacant: head === null,
      acting: slotOf(acting),
      inheritedManager: slotOf(inherited),
      members,
    };
  });

  let dottedLines: ChartEdge[] | null = null;
  if (input.dottedLines) {
    const inWindow = new Set(units.flatMap(unit => [unit.head, unit.acting, ...unit.members].flatMap(slot => (slot?.kind === 'person' ? [slot.relationshipId] : []))));
    dottedLines = input.members
      .filter(member => inWindow.has(member.relationshipId))
      .flatMap(member => member.dottedLineManagerIds
        .flatMap((id) => {
          const target = byRelationship.get(id);
          return target ? [{ from: personOf(member), to: personOf(target) }] : [];
        }));
  }

  return { rootUnitId: root.id, path, units, dottedLines };
}
