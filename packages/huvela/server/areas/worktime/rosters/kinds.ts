/**
 * The subject kind of a Roster (ADR 0013), registered from the group's composition file, its
 * capabilities and pages, and the group's refusal helper.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError } from '../../../kernel/errors';
import { defineSubjectKind } from '../../../kernel/ids';

export const rosterKind = defineSubjectKind('worktime_roster');

/** Editing a roster's draft; a manager plans for current reports, a specialist through a Grant (the area's own code). */
export const PLAN_CAPABILITY: PermissionCode = 'huvela.rosters.plan';
/** Publishing a Roster Version. */
export const PUBLISH_CAPABILITY: PermissionCode = 'huvela.rosters.publish';

/** The worker's roster page, which a publication notifies. */
export const MY_ROSTER_PAGE = '/huvela/me/time/roster';
/** The longest range one roster covers. */
export const MAX_ROSTER_DAYS = 62;

const KEY = 'huvela.worktime.rosters.errors';

/** A refusal with its copy key, the fields it is about and its parameters. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'not_found', rule: string, field: readonly (string | number)[] | null = null, params: Record<string, string | number> = {}, extra: Record<string, unknown> = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `worktime rosters: ${rule}`,
    details: field ? { rule, issues: [{ path: [...field], code: rule, message: i18nKey }], ...extra } : { rule, ...extra },
  });
}
