/**
 * The graph validity of a Reporting Line (ADR 0016 item 6), internal to the `people` area: the one
 * function the placement group asks before it records a line. On no date of the interval the
 * proposed line holds may a chain of managers, across reporting lines, headships and acting
 * appointments, return to its start (the line's unit, when the same Movement changes it, is laid
 * over the recorded Assignment too).
 *
 * Asked inside a command (the confirmation of a hire, an applied Movement), it first takes the
 * organisation-design lock of `org` (`lockOrganisationDesign`), so two concurrent edits that together
 * would form a cycle cannot both commit: the second waits and then sees the first. Asked from a
 * query (a draft's findings), it only checks.
 */
import { lockOrganisationDesign } from '../../org';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { firstCycle } from './domain/graph';
import { graphReader, loadSource, sweep } from './loading';

/** One problem of a proposed line: the copy key and the field it is about. */
export interface GraphIssue {
  readonly field: readonly string[];
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface ProposedLine {
  readonly relationshipId: Id;
  readonly mode: 'unit_head' | 'explicit';
  readonly managerRelationshipId: Id | null;
  /** The unit of the relationship over the interval, for `unit_head` mode. */
  readonly unitId: Id | null;
  readonly from: LocalDate;
  /** The row's last day, or `null` while open. */
  readonly lastDay: LocalDate | null;
}

const isCommand = (ctx: OperationContext): ctx is CommandContext => typeof (ctx as Partial<CommandContext>).expectVersion === 'function';

/** The graph problems of a proposed Reporting Line: a cycle on some date of its interval. */
export async function reportingGraphIssues(ctx: OperationContext, line: ProposedLine): Promise<readonly GraphIssue[]> {
  if (isCommand(ctx)) await lockOrganisationDesign(ctx);
  const from = LocalDate.parse(line.from);
  const to = line.lastDay ? LocalDate.addDays(LocalDate.parse(line.lastDay), 1) : null;
  const source = await loadSource(ctx, {
    reportingLine: {
      relationshipId: line.relationshipId,
      from,
      to,
      mode: line.mode,
      managerRelationshipId: line.mode === 'explicit' ? line.managerRelationshipId : null,
      ...(line.unitId ? { unitId: line.unitId } : {}),
    },
  });
  const cycle = firstCycle(await sweep(graphReader(ctx, source), from, to));
  return cycle ? [{ field: ['managerRelationshipId'], labelKey: 'huvela.people.management.errors.cycle', params: { on: cycle.on } }] : [];
}
