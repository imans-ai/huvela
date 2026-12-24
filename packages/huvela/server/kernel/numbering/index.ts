/**
 * Server entry point of the `numbering` kernel module: human-facing numbers (registration
 * numbers, protocols, document numbers) from declared series (ADR 0013).
 *
 * The module's only public surface (ADR 0010). What it hides: the row per series and scope, its
 * locking and the formatting. Numbers are text and never keys; gaps are allowed, duplicates are
 * impossible.
 *
 * ```ts
 * export const protocol = defineNumberSeries({ code: 'approvals.protocol', scope: ['year'], format: '{year}/{seq:6}' });
 * const number = await nextNumber(ctx, protocol, { year: 2026 }); // inside a command: "2026/000001"
 * await raiseNumberSeries(ctx, protocol, { year: 2026 }, 500); // a number typed by hand: the next is 501
 * ```
 */
export { defineNumberSeries } from './domain/series';
export type { NumberSeries, NumberSeriesDeclaration, ScopeValues } from './domain/series';
export { nextNumber, raiseNumberSeries } from './store';
