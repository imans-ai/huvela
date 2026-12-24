/**
 * The `br` Country Pack's implementation of `climate.surveyNotes`:
 *
 * - the introduction of a survey says it is not a reporting channel and points to the company's
 *   ethics channel, which a company with a CIPA must keep (Lei 14.457/2022, art. 23), and to CVV
 *   188 for emotional help at any hour;
 * - the templates carry the note that a climate survey is not the psychosocial risk assessment of
 *   the risk management programme (NR-1, GRO/PGR), and does not replace it.
 *
 * Not legal advice: the texts await validation by a labour specialist.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type SurveyNotesPort, surveyNotesPort } from '../../../areas/climate/ports';
import { br } from '../pack';

const notes: SurveyNotesPort = {
  notes: () => ({
    intro: ['huvela.climate.surveys.pack_br.ethics_channel', 'huvela.climate.surveys.pack_br.cvv'],
    templates: ['huvela.climate.surveys.pack_br.not_nr1'],
  }),
};

/** The survey texts of Brazil. */
export const brSurveyNotes = implementPort(br, surveyNotesPort, notes, {
  notes: ['huvela.climate.surveys.pack_br.awaiting_validation'],
});
