/**
 * The composables of the result screens, so components never write a path: a run's Result
 * Versions with the matching queue, and the routes the queue sends its decisions to.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../kernel/screens';
import { PAYROLL_API } from '../runs/queries';
import type { ResultVersion } from './types';

export const useRunResults = (runId: MaybeRefOrGetter<string>): HuvelaQuery<readonly ResultVersion[]> =>
  useHuvelaQuery<readonly ResultVersion[]>(() => `${PAYROLL_API}/runs/${toValue(runId)}/results`, { isEmpty: versions => versions.length === 0 });

/** Where a run's returned files are uploaded. */
export const resultsUrl = (runId: string): string => `${PAYROLL_API}/runs/${runId}/results`;
/** Where a decision on one returned file goes (send the match's version). */
export const matchUrl = (matchId: string): string => `${PAYROLL_API}/matches/${matchId}`;
/** Opens a held file as base64 for the person working the queue (the read is audited). */
export const heldFileUrl = (matchId: string): string => `${PAYROLL_API}/matches/${matchId}/file`;
/** Where a variance is decided (send its version). */
export const varianceUrl = (varianceId: string): string => `${PAYROLL_API}/variances/${varianceId}`;
/** Where a run's result is accepted (send the run's version). */
export const acceptUrl = (runId: string): string => `${PAYROLL_API}/runs/${runId}/accept`;
