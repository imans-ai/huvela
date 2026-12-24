/**
 * What the candidacies group declares: the subject kinds of a Candidacy and its notes, the reach
 * source its rows travel through (ADR 0071), the Person Source recruiters create candidates under,
 * the Involvement Rule of the hiring team over Candidacies, the selection record's processing
 * activity (ADR 0072), the Person Record tab, the due work that ends the operational window of a
 * closed Candidacy, the subject of a bulk operation and the daily digest's due work.
 */
import { z } from 'zod';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineWorkKind } from '../../../kernel/scheduler';

export const candidacyKind = defineSubjectKind('recruiting_candidacy');
export const candidacyNoteKind = defineSubjectKind('recruiting_candidacy_note');

/** The reach source of a Candidacy's row: the Opening's Legal Entity and unit. */
export const CANDIDACY_REACH = 'recruiting.candidacy';

/** The Person Source a recruiter creates a candidate under. */
export const CANDIDATE_SOURCE = 'recruiting.candidate';

/** The hiring team over Candidacies: a member reads the Candidacies of their Openings in their role (ADR 0174). */
export const CANDIDACY_TEAM_RULE = 'recruiting.candidacy_team';

/** The selection record (ADR 0072): one privacy record instance per Candidacy. */
export const SELECTION_ACTIVITY = 'recruiting.selection';

/** The Person Record tab "Selection history". */
export const SELECTION_HISTORY_TAB = 'candidacies.selection_history';

/** Days a closed Candidacy stays in ordinary use before its selection record is restricted. */
export const OPERATIONAL_WINDOW_DAYS = 90;

/** Ends the operational window of a closed Candidacy: its selection record becomes retained-restricted. */
export const selectionWindowEndWork = defineWorkKind('recruiting.selectionWindowEnd', z.object({ candidacyId: Id.schema }));

/** One bulk call over Candidacies, the subject of its audit events. */
export const bulkOperationKind = defineSubjectKind('recruiting_bulk_operation');

/** The daily digest of one owner of service clocks, keyed by the owner's Person. */
export const digestKind = defineSubjectKind('recruiting_digest');

/** One Due Work per owner per day: the digest of what waits past its clock. Never one per Candidacy. */
export const dailyDigestWork = defineWorkKind('recruiting.dailyDigest', z.object({ personId: Id.schema, legalEntityId: Id.schema }));

export const CANDIDACY_PAGE = '/huvela/recruiting/candidacies';
