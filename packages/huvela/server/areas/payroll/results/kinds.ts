/**
 * The subject kinds of the `results` group's records (ADR 0013), registered from its composition
 * file, and the events it publishes: references and dates only, never an amount. Events are
 * wake-ups; correctness comes from the commands.
 */
import { z } from 'zod';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';

export const payrollResultKind = defineSubjectKind('payroll_result_version');
export const payrollMatchKind = defineSubjectKind('payroll_statement_match');

const run = {
  runId: Id.schema,
  legalEntityId: Id.schema,
  revision: z.number().int(),
  periodKey: z.string(),
  runKind: z.string(),
  resultVersionId: Id.schema,
};

/** A Result Version was received for a run's package (its files are in the matching queue). */
export const resultReceived = defineEventType('payroll.result.received.v1', z.object(run));
/** A run's Result Version was accepted: nothing quarantined, every match confirmed, every variance resolved. */
export const resultAccepted = defineEventType('payroll.result.accepted.v1', z.object(run));
