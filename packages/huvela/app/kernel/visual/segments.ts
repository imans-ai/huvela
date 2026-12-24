/**
 * The layout of a segmented proportion bar and the keyboard moves of its legend and of a grid of
 * cells. Pure: no Vue, no Nuxt.
 */

export interface SegmentInput {
  readonly key: string;
  readonly count: number;
}

export interface SegmentLayout {
  readonly key: string;
  readonly count: number;
  /** Width in percent of the bar; a segment with a count never drops below `minShare`. */
  readonly width: number;
  /** Its share of the total, in percent, rounded to one decimal. */
  readonly share: number;
}

/**
 * The width of each segment. A segment with no count takes no width (it stays in the legend with
 * its zero); a small one is widened to `minShare` percent so it can be seen and clicked, and the
 * others give the room back in proportion.
 */
export function segmentLayout(segments: readonly SegmentInput[], minShare = 3): SegmentLayout[] {
  const counts = segments.map(segment => (Number.isFinite(segment.count) && segment.count > 0 ? segment.count : 0));
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0) return segments.map(segment => ({ key: segment.key, count: 0, width: 0, share: 0 }));
  const shares = counts.map(count => (count / total) * 100);
  const small = shares.map(share => share > 0 && share < minShare);
  const lifted = small.filter(Boolean).length * minShare;
  const rest = shares.reduce((sum, share, index) => sum + (small[index] || share === 0 ? 0 : share), 0);
  const scale = rest > 0 ? Math.max(100 - lifted, 0) / rest : 0;
  return segments.map((segment, index) => {
    const share = shares[index] ?? 0;
    const width = share === 0 ? 0 : small[index] ? minShare : share * scale;
    return { key: segment.key, count: counts[index] ?? 0, width: Math.round(width * 100) / 100, share: Math.round(share * 10) / 10 };
  });
}

/** The key a legend moves to with an arrow, Home or End, wrapping at the ends; `null` for other keys. */
export function nextKey(keys: readonly string[], current: string | null, key: string): string | null {
  if (keys.length === 0) return null;
  const index = current === null ? -1 : keys.indexOf(current);
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return keys[(index + 1) % keys.length] ?? null;
    case 'ArrowLeft':
    case 'ArrowUp':
      return keys[(index - 1 + keys.length) % keys.length] ?? null;
    case 'Home':
      return keys[0] ?? null;
    case 'End':
      return keys[keys.length - 1] ?? null;
    default:
      return null;
  }
}

/** A cell of a grid, by row and column index. */
export interface GridPoint {
  readonly row: number;
  readonly column: number;
}

/** The cell an arrow, Home or End moves to in a grid of `rows` × `columns`, stopping at the edges; `null` for other keys. */
export function gridNeighbour(point: GridPoint, key: string, rows: number, columns: number): GridPoint | null {
  if (rows <= 0 || columns <= 0) return null;
  const clamp = (value: number, size: number) => Math.min(Math.max(value, 0), size - 1);
  switch (key) {
    case 'ArrowRight':
      return { row: point.row, column: clamp(point.column + 1, columns) };
    case 'ArrowLeft':
      return { row: point.row, column: clamp(point.column - 1, columns) };
    case 'ArrowDown':
      return { row: clamp(point.row + 1, rows), column: point.column };
    case 'ArrowUp':
      return { row: clamp(point.row - 1, rows), column: point.column };
    case 'Home':
      return { row: point.row, column: 0 };
    case 'End':
      return { row: point.row, column: columns - 1 };
    default:
      return null;
  }
}
