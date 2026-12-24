/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file.
 */
import { defineSubjectKind } from '../../../kernel/ids';

/** A Tax Profile row, the subject of the access log when a screen reads it. */
export const taxProfileKind = defineSubjectKind('pay_tax_profile');
export const declarationKind = defineSubjectKind('pay_declaration');
