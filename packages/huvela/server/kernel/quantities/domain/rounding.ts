/**
 * Rounding Policies (ADR 0013): the only way a quantity is rounded.
 *
 * A Country Pack declares, per Rule Parameter, the mode, the scale and the point of the
 * calculation at which rounding happens. Intermediates keep full precision; a calculation calls
 * `roundAt(point, policy)` at each step where rounding could happen and only the declared point
 * rounds, so the same code yields the rule's result and a pinned calculation can record the policy.
 */
import { ROUNDING_MODES, type RoundingMode } from './rational';

export interface RoundingPolicy {
  readonly mode: RoundingMode;
  /** Decimal places kept. */
  readonly scale: number;
  /**
   * The step of the calculation at which rounding happens, a code the calculation names (for
   * example `per_band` or `total`).
   */
  readonly point: string;
}

const POINT = /^[a-z][a-z0-9_]*$/;

/** A validated, frozen Rounding Policy. */
export function roundingPolicy(policy: RoundingPolicy): RoundingPolicy {
  if (!(ROUNDING_MODES as readonly string[]).includes(policy.mode)) throw new RangeError(`Unknown rounding mode: ${policy.mode}`);
  if (!Number.isSafeInteger(policy.scale) || policy.scale < 0 || policy.scale > 30) throw new RangeError(`A rounding scale is an integer from 0 to 30, not ${policy.scale}`);
  if (!POINT.test(policy.point)) throw new RangeError(`A rounding point is a snake_case code, not "${policy.point}"`);
  return Object.freeze({ mode: policy.mode, scale: policy.scale, point: policy.point });
}
