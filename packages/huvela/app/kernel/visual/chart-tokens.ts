/**
 * Which Dataviz token paints each series of a chart (App Shell design rules, "Dataviz 3b"). Pure:
 * no Vue, no Nuxt.
 *
 * - Categorical series take `--chart-1` to `--chart-8` in order. A ninth series and beyond share
 *   `--chart-8`, the "Other" colour; the caller should group them before drawing.
 * - A projection series is drawn in the neutral comparison token with a dashed line. The dashed
 *   accent of the design rules is reserved for the Imans projection and is never used here.
 * - Brand accent colours never paint a category: only the tokens below are ever returned.
 */

/** The categorical tokens, in the order series take them. */
export const CATEGORICAL_TOKENS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
  'var(--chart-7)',
  'var(--chart-8)',
] as const;

/** The neutral token a projection series is drawn in (dashed). */
export const PROJECTION_TOKEN = 'var(--chart-comparison)';

/** The token of the ninth series and beyond ("Other"). */
export const OTHER_TOKEN = 'var(--chart-8)';

/** The sequential tokens, lightest first, for intensity (heat grids). */
export const SEQUENTIAL_TOKENS = [
  'var(--chart-seq-1)',
  'var(--chart-seq-2)',
  'var(--chart-seq-3)',
  'var(--chart-seq-4)',
  'var(--chart-seq-5)',
] as const;

/** A tone a caller may give a mark that is not a chart series (a bar segment, a legend swatch). */
export type ChartTone
  = | 'chart-1'
    | 'chart-2'
    | 'chart-3'
    | 'chart-4'
    | 'chart-5'
    | 'chart-6'
    | 'chart-7'
    | 'chart-8'
    | 'comparison';

/** The token a tone names. */
export function toneToken(tone: ChartTone): string {
  return tone === 'comparison' ? PROJECTION_TOKEN : `var(--${tone})`;
}

/** One series with the token it is drawn in. */
export interface SeriesToken {
  readonly key: string;
  readonly token: string;
  /** Drawn as a projection: neutral and dashed. */
  readonly projection: boolean;
  /** Its 1-based position among the series, as the chart numbers them. */
  readonly position: number;
}

/**
 * The token of each series, in the order given. Projection series take the neutral token and do
 * not use up a categorical one, so the measured series keep `--chart-1`, `--chart-2`… in order.
 */
export function seriesTokens(keys: readonly string[], projection: readonly string[] = []): SeriesToken[] {
  const projected = new Set(projection);
  let next = 0;
  return keys.map((key, index) => {
    if (projected.has(key)) return { key, token: PROJECTION_TOKEN, projection: true, position: index + 1 };
    const token = CATEGORICAL_TOKENS[next] ?? OTHER_TOKEN;
    next += 1;
    return { key, token, projection: false, position: index + 1 };
  });
}

/**
 * The `--ui-chart-*` custom properties of Nuxt UI's chart, mapped onto the Dataviz tokens in order,
 * so nothing a chart draws falls back to the library's own palette.
 */
export function chartVariables(): Readonly<Record<string, string>> {
  return Object.fromEntries(CATEGORICAL_TOKENS.map((token, index) => [`--ui-chart-${index + 1}`, token]));
}

/** The 1-based positions of the projection series, space-separated, for the dashed style. */
export function dashedPositions(tokens: readonly SeriesToken[]): string {
  return tokens.filter(item => item.projection).map(item => String(item.position)).join(' ');
}
