import { sql } from 'drizzle-orm';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { learningSessionMember } from './schema';

export const learningView = 'huvela.learning.view';
export const learningManage = 'huvela.learning.manage';
export const learningRecord = 'huvela.learning.record';
export const learningCorrect = 'huvela.learning.correct';
export const learningTeach = 'huvela.learning.teach';
export const learningMyRecords = 'huvela.learning.my_records';
export const itemKind = defineSubjectKind('learning_item');
export const sessionKind = defineSubjectKind('training_session');
export const instructorKind = defineSubjectKind('learning_instructor');
export const trainingRecordKind = defineSubjectKind('training_record');

type LearningPermission = typeof learningView | typeof learningManage | typeof learningRecord | typeof learningCorrect | typeof learningTeach | typeof learningMyRecords;

export function requireLearning(ctx: OperationContext, permission: LearningPermission): void {
  if (!ctx.can(permission)) throw new HuvelaError('no_access', { details: { permission } });
}

export function absent(subject: string): never {
  throw new HuvelaError('not_found', { params: { subject } });
}

export function refuse(rule: string, code: 'invalid_input' | 'domain_rule_violated' | 'no_access' = 'domain_rule_violated'): never {
  throw new HuvelaError(code, { details: { rule } });
}

export function teachingMembers(ctx: OperationContext, actorPersonId: Id) {
  const t = learningSessionMember;
  return sql`select ${t.sessionId}, ${t.role}, '-infinity'::date, null::date
    from ${t} where ${t.organizationId} = ${ctx.organization.id} and ${t.personId} = ${actorPersonId}`;
}
