/**
 * Duration: a whole number of seconds (ADR 0013). The Brazilian reduced night hour, 52 minutes
 * 30 seconds, is 3150 seconds exactly. Days and months are their own units and are never turned
 * into hours here.
 */
import { z } from 'zod';
import { Ratio } from './factors';

function whole(value: number, what: string): number {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${what} must be a whole number, not ${value}`);
  return value;
}

export class Duration {
  readonly #seconds: number;

  private constructor(seconds: number) {
    this.#seconds = whole(seconds, 'A duration in seconds');
  }

  static readonly zero = new Duration(0);

  static seconds(seconds: number): Duration {
    return new Duration(seconds);
  }

  static minutes(minutes: number): Duration {
    return new Duration(whole(minutes, 'Minutes') * 60);
  }

  static hours(hours: number): Duration {
    return new Duration(whole(hours, 'Hours') * 3600);
  }

  /** A duration from whole hours, minutes and seconds: `Duration.of({ minutes: 52, seconds: 30 })`. */
  static of(parts: { hours?: number; minutes?: number; seconds?: number }): Duration {
    return new Duration(whole(parts.hours ?? 0, 'Hours') * 3600 + whole(parts.minutes ?? 0, 'Minutes') * 60 + whole(parts.seconds ?? 0, 'Seconds'));
  }

  /** A zod schema for a duration on the wire (whole seconds). */
  static get schema() {
    return z.number().int().transform(seconds => Duration.seconds(seconds));
  }

  plus(other: Duration): Duration {
    return new Duration(this.#seconds + other.#seconds);
  }

  minus(other: Duration): Duration {
    return new Duration(this.#seconds - other.#seconds);
  }

  /** Times a whole number (seven shifts of 52 min 30 s). */
  times(count: number): Duration {
    return new Duration(this.#seconds * whole(count, 'A duration multiplier'));
  }

  negate(): Duration {
    return new Duration(-this.#seconds);
  }

  compare(other: Duration): -1 | 0 | 1 {
    return this.#seconds < other.#seconds ? -1 : this.#seconds > other.#seconds ? 1 : 0;
  }

  equals(other: Duration): boolean {
    return this.#seconds === other.#seconds;
  }

  isZero(): boolean {
    return this.#seconds === 0;
  }

  isNegative(): boolean {
    return this.#seconds < 0;
  }

  toSeconds(): number {
    return this.#seconds;
  }

  /** The exact number of hours, as a Ratio to multiply an hourly amount by: 52 min 30 s is 7/8. */
  inHours(): Ratio {
    return Ratio.of(this.#seconds, 3600);
  }

  /** The exact number of minutes, as a Ratio. */
  inMinutes(): Ratio {
    return Ratio.of(this.#seconds, 60);
  }

  toJSON(): number {
    return this.#seconds;
  }

  toString(): string {
    return `${this.#seconds}s`;
  }
}
