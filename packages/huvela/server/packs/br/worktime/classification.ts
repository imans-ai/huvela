/**
 * The `br` Country Pack's implementation of the `worktime.classification` port (ADR 0042),
 * registered from the `worktime` area's `results` composition part: Brazilian working-time law over
 * the core's stages (`./domain/classification.ts`, every rule citing its legal basis). Golden cases
 * are data in `./cases/`. Not legal advice.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type ClassificationPort, classificationPort } from '../../../areas/worktime/ports';
import { br } from '../pack';
import { BR_ALGORITHM, BR_PARAMETERS, classifyDay, classifyPeriod, normalise, protections, tag, tolerance } from './domain/classification';

const brClassification: ClassificationPort = {
  algorithm: BR_ALGORITHM,
  parameters: BR_PARAMETERS,
  weekStartsOn: 1,
  normalise,
  tolerance,
  tag,
  classifyDay,
  protections,
  classifyPeriod,
};

export const brWorktimeClassification = implementPort(br, classificationPort, brClassification, {
  notes: ['huvela.pack.br.worktime.notes.classification'],
});
