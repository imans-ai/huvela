/**
 * Ports declared by operation group `surveys` of the `climate` area. Re-exported by the area's
 * `ports.ts`; the Country Packs import this file.
 *
 * - `climate.surveyNotes` (pack port): the country's texts a survey shows: the notes of a Survey's
 *   introduction on For me › Listening (in Brazil, the ethics channel for reports and CVV 188 for
 *   emotional help) and the note on the templates (in Brazil, that a climate survey does not
 *   replace the NR-1 psychosocial risk assessment). Core holds no country's reasoning; a country
 *   without an implementation adds no note.
 */
import { definePort } from '../../../kernel/country';

/** The copy keys a country adds to surveys. */
export interface SurveyNotes {
  /** Shown with every invitation of a Person employed in the country. */
  readonly intro: readonly string[];
  /** Shown with the shipped templates when the Organization has a Legal Entity in the country. */
  readonly templates: readonly string[];
}

export interface SurveyNotesPort {
  notes(): SurveyNotes;
}

export const surveyNotesPort = definePort<SurveyNotesPort>({
  name: 'climate.surveyNotes',
  statutory: false,
  labelKey: 'huvela.climate.surveys.ports.survey_notes',
});
