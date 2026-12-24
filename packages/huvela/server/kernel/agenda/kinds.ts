/**
 * The subject kinds of the agenda module's records (ADR 0013), registered from its composition
 * file, and the helpers its commands share: typed refusals, "not found", the actor's Host User and
 * the Permissions.
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError } from '../errors';
import type { OperationContext } from '../http';
import { type Id, defineSubjectKind, deterministicId } from '../ids';

export const agendaOrganizationItemKind = defineSubjectKind('agenda_organization_item');
export const agendaResponsibilityKind = defineSubjectKind('agenda_responsibility');
export const agendaMarkKind = defineSubjectKind('agenda_mark');
/** An occurrence of an item, named by a deterministic id of its family and key (notifications, due work). */
export const agendaItemKind = defineSubjectKind('agenda_item');
/** A Legal Entity's daily digest (due work and its notification), with the Legal Entity's id. */
export const agendaDigestKind = defineSubjectKind('agenda_digest');

export const AGENDA_VIEW: PermissionCode = 'huvela.agenda.view';
export const AGENDA_MANAGE: PermissionCode = 'huvela.agenda.manage';

/** The page of the DP calendar and of its settings. */
export const AGENDA_PAGE = '/huvela/agenda';
export const AGENDA_SETTINGS_PAGE = '/huvela/settings/agenda';

/** A typed refusal whose copy is `huvela.agenda.errors.<rule>`. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: string | null = null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.agenda.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `agenda: ${rule}`,
    details: field ? { rule: `agenda.${rule}`, issues: [{ path: field.split('.'), code: rule, message: i18nKey }] } : { rule: `agenda.${rule}` },
  });
}

export const notFound = (subject: 'agenda_organization_item' | 'agenda_mark' | 'agenda_item') =>
  new HuvelaError('not_found', { params: { subject }, message: `agenda: no ${subject}` });

/** Refuses without the Host Permission (`no_permission`). */
export function requirePermission(ctx: OperationContext, code: PermissionCode): void {
  if (!ctx.can(code)) throw new HuvelaError('no_permission', { params: { permission: code }, message: `agenda: needs ${code}` });
}

/** The Host User acting, or the one a machine principal acts as; `system` for a job. */
export const actorUserId = (ctx: OperationContext): string =>
  (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? 'system');

/** The id an item occurrence goes by where a subject id is needed. */
export const itemId = (family: string, key: string): Id => deterministicId('agenda.item', `${family}|${key}`);
