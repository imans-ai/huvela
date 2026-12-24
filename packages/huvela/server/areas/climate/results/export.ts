/**
 * Exporting a Round's results: a CSV of the Release's views, limited to the cells the holder may
 * read, with a `status` (`shown | not_enough_answers | not_asked | insufficient`) and a `value` per
 * metric (each Theme, eNPS and each item's favourable share). A hidden value is empty with its
 * status, never zero. No comment and no count beyond what the Release publishes. Needs
 * `huvela.climate_results.export` and records an audit event.
 */
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type ReleasedCell, TOTAL_VIEW } from '../../../kernel/questionnaire';
import { refuse, requirePermission } from '../surveys/kinds';
import { roundKind } from '../rounds/kinds';
import { findRound } from '../rounds/rounds';
import { CLIMATE_RESULTS_EXPORT, CLIMATE_RESULTS_READ } from './kinds';
import { readerOf } from './reads';
import { ENPS_ITEM, type RoundRelease, hasRelease, isTotal, loadRelease } from './release';
import { type Names, labelsOf, namesOf } from './views';

export interface ResultsFile {
  readonly fileName: string;
  readonly contentType: 'text/csv';
  readonly content: string;
  /** Data lines in the file. */
  readonly lines: number;
}

const HEADER = ['view', 'group', 'metric', 'status', 'value'] as const;

/** A CSV field, quoted when it holds a comma, a quote or a line break. */
function field(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function groupText(cell: ReleasedCell, release: RoundRelease, names: Names): string {
  return labelsOf(cell.group, release.groups, names)
    .map(label => `${label.dimension}=${label.name ?? label.value ?? 'unknown'}${label.kind === 'residual' ? ' (other teams)' : label.kind === 'direct' ? ' (direct)' : ''}`)
    .join('; ');
}

type Line = readonly [string, string, string, string, string | number];

function cellLines(view: string, cell: ReleasedCell, release: RoundRelease, names: Names): Line[] {
  const group = isTotal(cell) ? '' : groupText(cell, release, names);
  const status = (shown: boolean) => (shown ? 'shown' : 'not_enough_answers');
  const lines: Line[] = [];
  for (const theme of release.themes) {
    const value = cell.decision === 'shown' ? cell.composites[theme.theme] ?? null : null;
    lines.push([view, group, `theme:${theme.theme}`, status(value !== null), value ?? '']);
  }
  const enps = cell.items[ENPS_ITEM];
  if (!release.enpsAsked) lines.push([view, group, 'enps', 'not_asked', '']);
  else lines.push([view, group, 'enps', status(enps?.decision === 'shown' && enps.enps !== null), enps?.decision === 'shown' ? enps.enps ?? '' : '']);
  const items = Object.keys(release.cells.find(isTotal)?.items ?? {}).filter(item => item !== ENPS_ITEM).sort();
  for (const item of items) {
    const result = cell.decision === 'shown' ? cell.items[item] : undefined;
    const favourable = result?.decision === 'shown' ? result.bands.find(band => band.value === 'favourable')?.percent ?? null : null;
    lines.push([view, group, `item:${item}:favourable`, status(favourable !== null), favourable ?? '']);
  }
  return lines;
}

export const exportResults = defineCommand('climate.exportResults', async (ctx, input: { roundId: Id }): Promise<ResultsFile> => {
  requirePermission(ctx, CLIMATE_RESULTS_EXPORT);
  requirePermission(ctx, CLIMATE_RESULTS_READ);
  const round = await findRound(ctx, input.roundId);
  if (!hasRelease(round)) throw refuse('domain_rule_violated', 'round_not_released');
  const release = await loadRelease(ctx, round);
  const { lens } = await readerOf(ctx, release);
  if (lens.cells.size === 0 && !lens.whole) {
    throw refuse('domain_rule_violated', 'results_not_readable');
  }
  const names = await namesOf(ctx);
  const lines: Line[] = [];
  for (const view of release.views) {
    const cells = release.cells.filter(cell => lens.cells.has(cell.key) && (view.key === TOTAL_VIEW ? isTotal(cell) : cell.views.includes(view.key)));
    if (release.outcome === 'insufficient' || view.outcome === 'insufficient') {
      if (lens.whole || cells.length > 0) lines.push([view.key, '', '', 'insufficient', '']);
      continue;
    }
    for (const cell of cells) lines.push(...cellLines(view.key, cell, release, names));
  }
  const content = [HEADER, ...lines].map(line => line.map(field).join(',')).join('\r\n');
  await recordAuditEvent(ctx, { action: 'climate.results.exported', subject: { kind: roundKind, id: round.id } });
  return { fileName: `climate-results-${round.id}.csv`, contentType: 'text/csv', content: `${content}\r\n`, lines: lines.length };
});
