/**
 * What the openings group declares: the subject kind of an Opening, its number series and the id of
 * the Involvement Rule its hiring team is.
 */
import { defineSubjectKind } from '../../../kernel/ids';
import { defineNumberSeries } from '../../../kernel/numbering';

export const openingKind = defineSubjectKind('recruiting_opening');

/** Openings are numbered per year: `VAG-2026-0001` ("vaga" is the Opening). */
export const openingSeries = defineNumberSeries({ code: 'recruiting.opening', scope: ['year'], format: 'VAG-{year}-{seq:4}' });

/** The hiring team as an Involvement Rule (ADR 0174). */
export const HIRING_TEAM_RULE = 'recruiting.hiring_team';
