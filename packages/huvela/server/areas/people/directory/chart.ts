/**
 * `orgChart(ctx, { rootUnitId?, personId?, relationshipId?, depth?, dottedLines?, date?, view? })`:
 * the org chart everyone with `huvela.directory.view` browses, through the allow-listed query.
 *
 * - **Units view** (the default). Centred on a unit, or on the unit of a colleague (browse from any
 *   person up and down), or on the top of the tree; `depth` levels below it (default 1), lazily:
 *   the client expands a unit by asking again with it as the root. The path up is always included.
 *   Each unit shows its substantive head, the Acting Manager labelled beside a vacant or absent
 *   holder, whom a vacant headship resolves to, and its members; a restricted person is a
 *   placeholder that keeps the tree intact. Dotted lines only when asked.
 * - **People view** (`view: 'people'`). Reporting lines: a colleague (`personId`, or the node to
 *   unfold, `relationshipId`) with the chain of managers above and their reports below to `depth`
 *   (default 2), or from the top. A restricted person is a ghost with an opaque id that keeps the
 *   tree intact. Dotted-line Managers only when asked.
 * - **As of a date** (`date`, today by default): the structure, the heads, the placements and who is
 *   listed are those of that date. A person hidden by a Visibility Restriction today stays hidden
 *   on a past date. `changes` lists the dates the unit structure changes on, past and future, for
 *   an "as of" control.
 * - Under the Legal Entity scope, units of another entity are left out.
 * - A viewer linked to no Person sees only the units where someone their Grants reach sits, and the
 *   units above them; with nobody reached, no unit (`viewerLinked` says why).
 */
import { createHash } from 'node:crypto';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { TreeChange } from '../../org';
import { chartUnits, directoryAt } from './directory-at';
import { type ChartMemberInput, type OrgChartWindow, assembleChart, personOf } from './domain/chart';
import { type ReportMemberInput, type ReportsWindow, assembleReports } from './domain/reports';
import { notListed } from './errors';
import { directoryToday } from './kinds';

export type OrgChartMode = 'units' | 'people';

export interface OrgChartInput {
  readonly rootUnitId?: Id;
  /** Centre on this colleague's unit (units view) or reporting line (people view). */
  readonly personId?: Id;
  /** People view: centre on this node, to unfold its reports. */
  readonly relationshipId?: Id;
  readonly depth?: number;
  readonly dottedLines?: boolean;
  /** The date the chart is read at; today when left out. */
  readonly date?: LocalDate;
  readonly view?: OrgChartMode;
}

export interface OrgChartView extends OrgChartWindow {
  /** The date the chart shows. */
  readonly on: LocalDate;
  /** The Directory's today, for an "as of" control. */
  readonly today: LocalDate;
  readonly view: OrgChartMode;
  /** The colleague the chart was centred on, when asked. */
  readonly focusPersonId: Id | null;
  /** The reporting lines of the people view; `null` in the units view (where `units` is empty in the people view). */
  readonly reports: ReportsWindow | null;
  /** Every date the unit structure changes on, earliest first. */
  readonly changes: readonly TreeChange[];
  /** Whether the viewer is linked to a Person; an unlinked viewer sees only whom their Grants reach. */
  readonly viewerLinked: boolean;
}

/** What a restricted person is called in the people view: stable for the Organization, and not their id. */
const aliasOf = (organizationId: string, relationshipId: Id): string => `restricted-${createHash('sha256').update(`${organizationId}:${relationshipId}`).digest('hex').slice(0, 16)}`;

export const orgChart = defineQuery('people.orgChart', async (ctx, input: OrgChartInput): Promise<OrgChartView> => {
  const today = directoryToday(ctx);
  const on = input.date ?? today;
  const view = input.view ?? 'units';
  const snapshot = await directoryAt(ctx, { date: on, placeholders: true });
  const { units, changes } = await chartUnits(ctx, snapshot);
  let rootUnitId = input.rootUnitId ?? null;
  const person = input.personId ? snapshot.people.find(item => item.personId === input.personId) : undefined;
  if (input.personId && !person) throw notListed();
  if (view === 'units' && rootUnitId === null && person) rootUnitId = person.relationships.find(item => item.unitId !== null)?.unitId ?? null;
  const base = { on, today, view, focusPersonId: input.personId ?? null, changes, viewerLinked: snapshot.viewerLinked };

  if (view === 'people') {
    const members: ReportMemberInput[] = [
      ...snapshot.people.flatMap(item => item.relationships.map((relationship): ReportMemberInput => ({
        relationshipId: relationship.relationshipId,
        alias: '',
        person: personOf({
          relationshipId: relationship.relationshipId,
          personId: item.personId,
          name: item.name,
          initials: item.initials,
          kind: relationship.kind,
          jobTitle: relationship.jobTitle,
          unitId: relationship.unitId,
          dottedLineManagerIds: relationship.dottedLineManagerIds,
        }),
        unitName: relationship.unitName,
        managerId: snapshot.reportsTo.get(relationship.relationshipId) ?? null,
        dottedLineManagerIds: relationship.dottedLineManagerIds,
      }))),
      ...[...snapshot.placeholders.values()].map((placeholder): ReportMemberInput => ({
        relationshipId: placeholder.relationshipId,
        alias: aliasOf(ctx.organization.id, placeholder.relationshipId),
        person: null,
        unitName: null,
        managerId: snapshot.reportsTo.get(placeholder.relationshipId) ?? null,
        dottedLineManagerIds: [],
      })),
    ];
    let focusId: Id | null = input.relationshipId ?? person?.relationships[0]?.relationshipId ?? null;
    if (focusId === null && rootUnitId !== null) {
      const { head, acting, inherited } = snapshot.unitManagement(rootUnitId);
      focusId = head ?? acting ?? inherited;
    }
    const reports = assembleReports({ members, focusId, depth: input.depth ?? 2, dottedLines: input.dottedLines ?? false });
    return { ...base, rootUnitId: null, path: [], units: [], dottedLines: reports.dottedLines, reports };
  }

  const people = new Map(snapshot.people.map(item => [item.personId, item]));
  const members: ChartMemberInput[] = [...snapshot.relationships.values()].map((item) => {
    const listed = people.get(item.personId);
    return {
      relationshipId: item.relationshipId,
      personId: item.personId,
      name: listed?.name ?? '',
      initials: listed?.initials ?? '',
      kind: item.kind,
      jobTitle: item.jobTitle,
      unitId: item.unitId,
      dottedLineManagerIds: item.dottedLineManagerIds,
    };
  }).filter(member => member.name !== '');
  const window = assembleChart({
    units: units.map(unit => ({ id: unit.id, parentId: unit.parentId, name: unit.name })),
    management: unitId => snapshot.unitManagement(unitId),
    members,
    placeholders: new Map([...snapshot.placeholders.values()].map(item => [item.relationshipId, item.unitId])),
    rootUnitId,
    depth: input.depth ?? 1,
    dottedLines: input.dottedLines ?? false,
  });
  return { ...base, ...window, reports: null };
});
