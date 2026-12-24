/**
 * What the engine group declares (ADR 0013): the subject kinds of its records, the Host
 * Permissions its entry point checks, the owner of the Tasks nobody else owns, the pages its
 * records link to, and its typed errors (`huvela.journeys.engine.errors.<rule>`, naming the field
 * when a rule is about an input, so a form marks it).
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import type { OwnerRule } from '../../../kernel/tasks';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const templateKind = defineSubjectKind('journeys_template');
export const templateVersionKind = defineSubjectKind('journeys_template_version');
export const journeyKind = defineSubjectKind('journeys_journey');

export const JOURNEYS_VIEW: PermissionCode = 'huvela.journeys.view';
export const JOURNEYS_MANAGE: PermissionCode = 'huvela.journeys.manage';
export const JOURNEYS_CONFIGURE: PermissionCode = 'huvela.journeys.configure';
export const JOURNEYS_WAIVE: PermissionCode = 'huvela.journeys.waive';
export const SELF_USE: PermissionCode = 'huvela.self.use';
export const TEAM_USE: PermissionCode = 'huvela.team.use';

/** The profile whose holders own what no rule resolves, and the reversal and review Tasks. */
export const HR_PROFILE = 'hr_generalist';
export const FALLBACK_OWNER: OwnerRule = { kind: 'profile_holders', profile: HR_PROFILE };

/** The area folder the Checklists are opened under, and the key prefix of their definitions. */
export const ORIGIN_AREA = 'journeys';

export const BOARD_PAGE = '/huvela/journeys';
export const journeyPage = (id: string) => `/huvela/journeys/${id}`;
export const templatePage = (id: string) => `/huvela/settings/journeys/templates/${id}`;

/** The date worklists and the board are read on: the UTC date, one for the whole Organization. */
export const journeysToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);

const KEY = 'huvela.journeys.engine.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access', rule: string, field: readonly (string | number)[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `journeys: ${rule}`,
    details: field ? { rule, issues: [{ path: field.map(String), code: rule, message: i18nKey }] } : { rule },
  });
}

export type EngineSubject = 'journey_template' | 'journey' | 'journey_item' | 'employment_relationship';

export function notFound(subject: EngineSubject): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `journeys: no ${subject}` });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `journeys: needs ${permission}` });
}
