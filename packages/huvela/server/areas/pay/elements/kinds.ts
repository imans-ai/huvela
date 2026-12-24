/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file.
 */
import { defineSubjectKind } from '../../../kernel/ids';

export const payElementKind = defineSubjectKind('pay_element');
export const payClassificationKind = defineSubjectKind('pay_element_classification');

/** The Request Type of a classification's approval. */
export const CLASSIFICATION_REQUEST = 'pay.classification';

/** The reference Access Profile whose holders decide classifications and payroll runs (shipped by `payroll`). */
export const PAYROLL_APPROVER_PROFILE = 'payroll.payroll_approver';
