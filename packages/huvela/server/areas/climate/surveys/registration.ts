/**
 * What operation group `surveys` registers at boot, called from its composition file: the subject
 * kinds of the Survey and the Question Bank item. Reading and designing are Organization settings
 * checked by Host Permission only, so no capability rule is registered.
 */
import { subjectKinds } from '../../../kernel/ids';
import { bankItemKind, surveyKind } from './kinds';

export function registerSurveys(): void {
  subjectKinds.register(surveyKind, 'climate');
  subjectKinds.register(bankItemKind, 'climate');
}
