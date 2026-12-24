/**
 * Which unknowns of a system of linear equations are fixed exactly by it: the check that no
 * hidden cell can be recovered by combining several released equations (a "bridge" between two
 * groups of hidden cells in a free pair, ADR 0130 round 3). Exact arithmetic over the integers
 * (fraction-free elimination with `bigint`), so no rounding ever hides a recovery.
 */

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const rest = x % y;
    x = y;
    y = rest;
  }
  return x;
}

function normalised(row: bigint[]): bigint[] {
  let divisor = 0n;
  for (const value of row) if (value !== 0n) divisor = gcd(divisor, value);
  if (divisor <= 1n) return row;
  return row.map(value => value / divisor);
}

/**
 * The unknowns (column indexes) fixed by `rows`, each row a list of integer coefficients over
 * `unknowns` columns (the constant side does not matter: an unknown is fixed exactly when its
 * unit vector lies in the row space).
 */
export function fixedUnknowns(rows: readonly (readonly number[])[], unknowns: number): number[] {
  const matrix = rows.map(row => row.map(value => BigInt(value)));
  let pivotRow = 0;
  for (let column = 0; column < unknowns && pivotRow < matrix.length; column += 1) {
    let found = -1;
    for (let at = pivotRow; at < matrix.length; at += 1) {
      if (matrix[at]![column] !== 0n) {
        found = at;
        break;
      }
    }
    if (found === -1) continue;
    const pivot = matrix[found]!;
    matrix[found] = matrix[pivotRow]!;
    matrix[pivotRow] = pivot;
    for (let at = 0; at < matrix.length; at += 1) {
      const row = matrix[at]!;
      if (at === pivotRow || row[column] === 0n) continue;
      const a = pivot[column]!;
      const b = row[column]!;
      matrix[at] = normalised(row.map((value, index) => value * a - pivot[index]! * b));
    }
    pivotRow += 1;
  }
  const fixed: number[] = [];
  for (const row of matrix) {
    const nonZero = row.flatMap((value, index) => (value === 0n ? [] : [index]));
    if (nonZero.length === 1) fixed.push(nonZero[0]!);
  }
  return fixed.sort((a, b) => a - b);
}
