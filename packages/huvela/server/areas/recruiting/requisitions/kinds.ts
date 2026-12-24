/**
 * What the requisitions group declares: the subject kinds of its records, the requisition number
 * series and the Request Type's key.
 */
import { defineSubjectKind } from '../../../kernel/ids';
import { defineNumberSeries } from '../../../kernel/numbering';

export const requisitionKind = defineSubjectKind('recruiting_requisition');
export const slotKind = defineSubjectKind('recruiting_requisition_slot');

/** Requisitions are numbered per year: `REQ-2026-0001`. */
export const requisitionSeries = defineNumberSeries({ code: 'recruiting.requisition', scope: ['year'], format: 'REQ-{year}-{seq:4}' });

/** The Request Type a requisition is approved through ("Default Approval Routes"). */
export const REQUISITION_REQUEST_TYPE = 'recruiting.requisition';
