/**
 * Operation group `responses` of the `obligations` area, server side, re-exported by the area's
 * entry point: returns and Authority Responses recorded by hand with their evidence
 * (`recordResponse`), the disposition of a rejection (`decideRejection`) and External Filing
 * Records (`recordExternalFiling`).
 */
export { decideRejection, recordExternalFiling, recordProducerReceipt, recordResponse } from './responses';
export type { ExternalFilingInput, RecordResponseInput } from './responses';
export { filingResponded } from './events';
export { RESPONSE_OUTCOMES } from './domain/responses';
export type { ResponseOutcome } from './domain/responses';
