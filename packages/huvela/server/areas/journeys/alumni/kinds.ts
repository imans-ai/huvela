import { z } from 'zod';
import { HuvelaError } from '../../../kernel/errors';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { defineWorkKind } from '../../../kernel/scheduler';

export const ALUMNI_MANAGE = 'huvela.alumni.manage';
export const ALUMNI_PARTICIPATE = 'huvela.alumni.participate';
export const ALUMNI_TERMS = 'alumni_terms';
export const alumniKind = defineSubjectKind('journeys_alumni_membership');
export const alumniExpiry = defineWorkKind('journeys.alumniReconfirm', z.object({ membershipId: Id.schema }));
const membershipRef = z.object({ membershipId: Id.schema, personId: Id.schema });
export const alumniEnrolled = defineEventType('journeys.alumni.enrolled.v1', membershipRef);
export const alumniWithdrawn = defineEventType('journeys.alumni.withdrawn.v1', membershipRef);

export const alumniError = (code: 'no_access' | 'domain_rule_violated' | 'invalid_input', reason: string) => new HuvelaError(code, {
  i18nKey: `huvela.journeys.alumni.errors.${reason}`,
  message: `journeys alumni: ${reason}`,
});
