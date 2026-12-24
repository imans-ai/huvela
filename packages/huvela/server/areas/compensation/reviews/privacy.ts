/**
 * Processing Registry declarations of operation group `reviews` of the `compensation` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `compensation.review_planning`: the frozen population with its baseline pay (`compensation`),
 *   proposals, their immutable revisions, budgets, reconciliation notes and who did what
 *   (`compensation_planning`, `directory`); a legitimate interest, kept with the personnel record
 *   because package manifests and their revisions are the evidence of the decision behind a
 *   Movement. The forms say not to record health or other sensitive facts in a justification.
 * - `compensation.review_letters`: the Compensation Letters (`compensation`), on the contract,
 *   with the personnel record.
 * - `compensation.pay_review_requests`: Pay-review Requests (`compensation_planning`), a
 *   legitimate interest, with the personnel record.
 */
import type { ErasureScope, ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { eraseLetters, erasePlanning, eraseRequests, exportLetters, exportPlanning, exportRequests } from './privacy-handlers';
import {
  compensationPayReviewRequest, compensationReview, compensationReviewLetter, compensationReviewPackage, compensationReviewParticipant, compensationReviewPool,
  compensationReviewReconciliationItem, compensationReviewRevision,
} from './schema';

export const privacy = [
  {
    activity: 'compensation.review_planning',
    purposeKey: 'huvela.compensation.reviews.privacy.planning',
    dataClasses: ['compensation', 'compensation_planning', 'directory'],
    tables: [compensationReview, compensationReviewPool, compensationReviewParticipant, compensationReviewRevision, compensationReviewPackage, compensationReviewReconciliationItem],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: (ctx: OperationContext, personId: Id) => exportPlanning(ctx, personId),
    erase: (ctx: OperationContext, personId: Id, scope: ErasureScope) => erasePlanning(ctx, personId, scope),
  },
  {
    activity: 'compensation.review_letters',
    purposeKey: 'huvela.compensation.reviews.privacy.letters',
    dataClasses: ['compensation'],
    tables: [compensationReviewLetter],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: (ctx: OperationContext, personId: Id) => exportLetters(ctx, personId),
    erase: (ctx: OperationContext, personId: Id, scope: ErasureScope) => eraseLetters(ctx, personId, scope),
  },
  {
    activity: 'compensation.pay_review_requests',
    purposeKey: 'huvela.compensation.reviews.privacy.requests',
    dataClasses: ['compensation_planning', 'directory'],
    tables: [compensationPayReviewRequest],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: (ctx: OperationContext, personId: Id) => exportRequests(ctx, personId),
    erase: (ctx: OperationContext, personId: Id, scope: ErasureScope) => eraseRequests(ctx, personId, scope),
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
