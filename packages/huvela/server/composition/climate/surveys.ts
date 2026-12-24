/**
 * Composition registration of operation group `surveys` of the `climate` area: the subject kinds
 * of Surveys and Question Bank items, and the Brazil pack's survey notes. Run at boot by
 * `server/composition/climate.ts`, in the group order.
 */
import { registerSurveys } from '../../areas/climate';
import { registerPortImplementation } from '../../kernel/country';
import { brSurveyNotes } from '../../packs/br/climate';

export function register(): void {
  registerSurveys();
  registerPortImplementation(brSurveyNotes);
}
