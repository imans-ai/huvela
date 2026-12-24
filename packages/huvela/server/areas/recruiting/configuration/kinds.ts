/**
 * What the `recruiting` area declares once for its groups: the Host Permissions its entry points
 * check, the subject kinds of the configuration records, the pages its notifications and approvals
 * link to, and the "today" it decides on.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

/** Ask for a hire for the units one heads or manages people in. */
export const REQUISITIONS_REQUEST: PermissionCode = 'huvela.recruiting.requisitions_request';
/** Take part in the selections one is on: reached only through the Involvement Rules. */
export const PARTICIPATE: PermissionCode = 'huvela.recruiting.participate';
/** Read requisitions and Openings inside one's Grants. */
export const RECRUITING_VIEW: PermissionCode = 'huvela.recruiting.view';
/** Run selections: Openings, their team, stages and criteria. */
export const RECRUITING_MANAGE: PermissionCode = 'huvela.recruiting.manage';
/** Draft, amend, authorise, freeze and cancel requisitions inside one's Grants. */
export const REQUISITIONS_MANAGE: PermissionCode = 'huvela.recruiting.requisitions_manage';
/** Settings, Pipeline Templates, close reasons and retention periods. */
export const RECRUITING_CONFIGURE: PermissionCode = 'huvela.recruiting.configure';
/** Reach confidential Openings through a Grant naming it. */
export const CONFIDENTIAL_VIEW: PermissionCode = 'huvela.recruiting.confidential_view';

export const settingsKind = defineSubjectKind('recruiting_settings');
export const pipelineTemplateKind = defineSubjectKind('recruiting_pipeline_template');
export const closeReasonKind = defineSubjectKind('recruiting_close_reason');

/** The reference Access Profile that approves requisitions by default ("Default Approval Routes"). */
export const RECRUITING_LEAD_PROFILE = 'recruiting.lead';

export const WORKLIST_PAGE = '/huvela/recruiting';
export const REQUISITIONS_PAGE = '/huvela/recruiting/requisitions';
export const OPENINGS_PAGE = '/huvela/recruiting/openings';
export const HIRING_PAGE = '/huvela/team/hiring';

/** The date recruiting decides on (validity, team membership): the UTC date, one for the Organization. */
export const recruitingToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
