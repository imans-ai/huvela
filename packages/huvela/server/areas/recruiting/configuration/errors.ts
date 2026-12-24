/**
 * The typed errors of the `recruiting` area's groups. A refused rule is named by
 * `huvela.recruiting.<group>.errors.<rule>` (each group's own locale file) and, when it is about an
 * input, names the field so a form marks it.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';

export type RecruitingGroup = 'configuration' | 'requisitions' | 'openings' | 'messages' | 'talent' | 'candidacies' | 'evaluation' | 'insights' | 'intake' | 'offers';

export type RecruitingSubject
  = | 'recruiting_settings'
    | 'pipeline_template'
    | 'close_reason'
    | 'requisition'
    | 'requisition_slot'
    | 'opening'
    | 'posting'
    | 'intake'
    | 'candidacy'
    | 'candidacy_note'
    | 'requirement_flag'
    | 'submission'
    | 'opening_stage'
    | 'person'
    | 'talent_profile'
    | 'message_template'
    | 'message'
    | 'interview_kit'
    | 'interview'
    | 'evaluation_round'
    | 'scorecard';

export interface GroupErrors {
  refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access', rule: string, field?: readonly string[] | null, params?: ErrorParams): HuvelaError;
  notFound(subject: RecruitingSubject): HuvelaError;
  noPermission(permission: PermissionCode): HuvelaError;
}

/** The error factory of one group. */
export function groupErrors(group: RecruitingGroup): GroupErrors {
  const key = `huvela.recruiting.${group}.errors`;
  return {
    refuse(code, rule, field = null, params = {}) {
      const i18nKey = `${key}.${rule}`;
      return new HuvelaError(code, {
        i18nKey,
        params,
        message: `recruiting: ${rule}`,
        details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
      });
    },
    notFound(subject) {
      return new HuvelaError('not_found', { params: { subject }, message: `recruiting: no ${subject}` });
    },
    noPermission(permission) {
      return new HuvelaError('no_permission', { params: { permission }, message: `recruiting: needs ${permission}` });
    },
  };
}

/** The acting user, for the `*_by` columns; a machine principal acts as its user or under its label. */
export function actorId(ctx: OperationContext): string {
  if (ctx.actor.kind === 'user') return ctx.actor.userId;
  return ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`;
}

/** Trimmed text, or `null` when empty. */
export function text(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}
