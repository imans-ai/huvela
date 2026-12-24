/**
 * The people view of the org chart as a pure function of the listing on a date: reporting lines
 * from a chosen person (the chain of managers above them and their reports below, to a depth), or
 * from the top. A person a Visibility Restriction hides is a ghost that keeps the tree intact and
 * says nothing about who they are; it consumes no level of depth, so its reports are shown with it
 * and never left behind it. Dotted-line Managers are returned only when asked, as the edges between
 * people in the window.
 *
 * Loading is lazy like the units view: the client asks again with a visible person as the focus to
 * unfold their reports, and merges nodes by `id`.
 */
import type { Id } from '../../../../kernel/ids';
import type { ChartEdge, ChartPerson, ChartPlaceholder } from './chart';

/** A listed relationship (a person, or the ghost of a restricted one) as the people view needs it. */
export interface ReportMemberInput {
  readonly relationshipId: Id;
  /** What a restricted node is called in the response instead of its relationship id. */
  readonly alias: string;
  /** `null` when a Visibility Restriction hides the person. */
  readonly person: ChartPerson | null;
  readonly unitName: string | null;
  /** Their line manager's relationship, when that manager is listed or restricted too; otherwise `null`. */
  readonly managerId: Id | null;
  readonly dottedLineManagerIds: readonly Id[];
}

export interface ReportNode {
  /** The relationship id of a person; an opaque alias for a ghost. */
  readonly id: string;
  /** The manager's node in the window, `null` for the top of the window. */
  readonly parentId: string | null;
  readonly slot: ChartPerson | ChartPlaceholder;
  readonly unitName: string | null;
  /** 0 for the top of the window. */
  readonly level: number;
  /** Direct reports in the viewer's scope, however many the window shows. */
  readonly childCount: number;
}

export interface ReportsWindow {
  /** The person the window was centred on, when it was. */
  readonly focusId: Id | null;
  /** Parents before their children. */
  readonly nodes: readonly ReportNode[];
  /** Dotted lines of the people in the window; `null` when not asked for. */
  readonly dottedLines: readonly ChartEdge[] | null;
}

export interface ReportsInput {
  readonly members: readonly ReportMemberInput[];
  /** The relationship to centre on; one that is not listed is ignored (the top of the tree is shown). */
  readonly focusId: Id | null;
  /** Levels of visible people below the focus (or below each top); at least 1. */
  readonly depth: number;
  readonly dottedLines: boolean;
}

const GHOST: ChartPlaceholder = { kind: 'restricted' };

export function assembleReports(input: ReportsInput): ReportsWindow {
  const byId = new Map(input.members.map(member => [member.relationshipId, member]));
  const parentOf = (member: ReportMemberInput): ReportMemberInput | null => {
    const parent = member.managerId === null ? undefined : byId.get(member.managerId);
    return parent && parent !== member ? parent : null;
  };
  const children = new Map<Id, ReportMemberInput[]>();
  for (const member of input.members) {
    const parent = parentOf(member);
    if (parent) children.set(parent.relationshipId, [...(children.get(parent.relationshipId) ?? []), member]);
  }

  /** The chain from a member up to the top, the top first. A loop in the data ends the walk. */
  const chainTo = (member: ReportMemberInput): ReportMemberInput[] => {
    const chain = [member];
    const walked = new Set<Id>([member.relationshipId]);
    let parent = parentOf(member);
    while (parent && !walked.has(parent.relationshipId)) {
      chain.unshift(parent);
      walked.add(parent.relationshipId);
      parent = parentOf(parent);
    }
    return chain;
  };

  const depth = Math.max(1, Math.floor(input.depth));
  // A ghost is never a focus: nothing may be asked about a hidden person.
  const focus = input.focusId === null ? undefined : byId.get(input.focusId);
  const chain = focus && focus.person !== null ? chainTo(focus) : [];

  const included: { member: ReportMemberInput; parent: ReportMemberInput | null; level: number }[] = [];
  const seen = new Set<Id>();
  /** `distance`: levels of visible people below the window's top or the focus; a ghost adds none, so its reports come with it. */
  const visit = (member: ReportMemberInput, parent: ReportMemberInput | null, level: number, distance: number): void => {
    if (seen.has(member.relationshipId)) return;
    seen.add(member.relationshipId);
    included.push({ member, parent, level });
    const index = chain.indexOf(member);
    if (index >= 0 && index < chain.length - 1) {
      // On the chain up from the focus: only the next link, the other reports are "+n".
      visit(chain[index + 1]!, member, level + 1, 0);
      return;
    }
    for (const child of children.get(member.relationshipId) ?? []) {
      const next = distance + (member.person === null ? 0 : 1);
      if (next <= depth) visit(child, member, level + 1, next);
    }
  };
  if (chain.length > 0) visit(chain[0]!, null, 0, 0);
  else {
    for (const member of input.members) if (parentOf(member) === null) visit(member, null, 0, 0);
    // Whatever no top leads to is a loop of managers: draw it once, from where the chain starts.
    for (const member of input.members) if (!seen.has(member.relationshipId)) visit(chainTo(member)[0]!, null, 0, 0);
  }

  const idOf = (member: ReportMemberInput): string => (member.person === null ? member.alias : member.relationshipId);
  const nodes: ReportNode[] = included.map(({ member, parent, level }) => ({
    id: idOf(member),
    parentId: parent ? idOf(parent) : null,
    slot: member.person ?? GHOST,
    unitName: member.person === null ? null : member.unitName,
    level,
    childCount: children.get(member.relationshipId)?.length ?? 0,
  }));

  let dottedLines: ChartEdge[] | null = null;
  if (input.dottedLines) {
    dottedLines = included.flatMap(({ member }) => (member.person === null
      ? []
      : member.dottedLineManagerIds.flatMap((id) => {
          const target = byId.get(id)?.person;
          return target ? [{ from: member.person!, to: target }] : [];
        })));
  }
  return { focusId: chain.length > 0 ? focus!.relationshipId : null, nodes, dottedLines };
}
