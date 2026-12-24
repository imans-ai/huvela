import { z } from 'zod';
import { defineCommand } from '../../kernel/http';
import { Id } from '../../kernel/ids';
import { LocalDate } from '../../kernel/time';
import { saveEligibilityException } from './eligibility';
import { decideEnrolment, requestChange, requestEnrolment } from './enrolments';
import { approveChildcareReceipt } from './entitlements';
import { approveProviderFile, exportProviderFile, prepareProviderFile, recordProviderDispatch, recordProviderResponse, retryProviderInstruction } from './providers';

const id = Id.schema;
const date = LocalDate.schema;
const reason = z.string().trim().min(1).max(1000);
const reference = z.string().trim().min(1).max(160);
export const specialistInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('enrol'), relationshipId: id, planId: id, option: z.string().min(1).max(40), date }),
  z.strictObject({ action: z.literal('change'), enrolmentId: id, date, reason, kind: z.enum(['option_change', 'dependant_add', 'dependant_remove', 'suspend', 'resume', 'end']),
    option: z.string().min(1).max(40).optional(), designationId: id.optional(), version: z.number().int().positive() }),
  z.strictObject({ action: z.literal('decide'), enrolmentId: id, caseVersion: z.number().int().positive(), version: z.number().int().positive(),
    outcome: z.enum(['approved', 'rejected']), comment: reason.optional() }),
  z.strictObject({ action: z.literal('exception'), relationshipId: id, planId: id, from: date, until: date.optional(),
    decision: z.enum(['include', 'exclude']), reason, evidenceId: id.optional() }),
  z.strictObject({ action: z.literal('childcare'), enrolmentId: id, designationId: id, receiptId: id, expenseOn: date, amount: z.string().max(16) }),
  z.strictObject({ action: z.literal('prepare'), providerId: id, cutoff: date, enrolmentIds: z.array(id).min(1).max(250),
    creditPeriod: z.strictObject({ from: date, to: date }).optional(), continuationOfferId: id.optional() }),
  z.strictObject({ action: z.literal('approve'), fileId: id, version: z.number().int().positive() }),
  z.strictObject({ action: z.literal('export'), fileId: id, version: z.number().int().positive() }),
  z.strictObject({ action: z.literal('dispatch'), fileId: id, version: z.number().int().positive(), reference }),
  z.strictObject({ action: z.literal('respond'), instructionId: id, outcome: z.enum(['acknowledged', 'rejected']), confirmedOn: date.optional(), reference }),
  z.strictObject({ action: z.literal('retry'), instructionId: id, cutoff: date }),
]);

/** Thin screen adapter. Return only a receipt, or the explicitly authorized provider export. */
export const specialistOperation = defineCommand('benefits.specialistOperation', async (ctx, input: z.output<typeof specialistInput>): Promise<{
  id: Id; version?: number; csv?: string; filename?: string;
}> => {
  const receipt = async (result: Promise<{ id: Id; version?: number }>) => {
    const { id, version } = await result;
    return { id, version };
  };
  switch (input.action) {
    case 'enrol': return receipt(requestEnrolment(ctx, { ...input, channel: 'hr' }));
    case 'exception': return receipt(saveEligibilityException(ctx, input));
    case 'childcare': return receipt(approveChildcareReceipt(ctx, input));
    case 'prepare': return receipt(prepareProviderFile(ctx, input));
    case 'change': return receipt(requestChange(ctx, input, { expectedVersion: input.version }));
    case 'decide': return receipt(decideEnrolment(ctx, input, { expectedVersion: input.version }));
    case 'approve': return receipt(approveProviderFile(ctx, input, { expectedVersion: input.version }));
    case 'export': return { id: input.fileId, ...await exportProviderFile(ctx, input, { expectedVersion: input.version }) };
    case 'dispatch': return receipt(recordProviderDispatch(ctx, input, { expectedVersion: input.version }));
    case 'respond': return receipt(recordProviderResponse(ctx, input));
    case 'retry': return receipt(retryProviderInstruction(ctx, input));
  }
});
