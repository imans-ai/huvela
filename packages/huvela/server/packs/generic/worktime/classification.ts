/**
 * The `generic` Country Pack's implementation of the `worktime.classification` port, registered
 * from the `worktime` area's `results` composition part: driven only by Company Policy parameters,
 * with no statutory floor (`./domain/classification.ts`). The port is not statutory, so the
 * `generic` pack may implement it; its screens say "records only" for anything statutory.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type ClassificationPort, classificationPort } from '../../../areas/worktime/ports';
import { generic } from '../pack';
import { GENERIC_ALGORITHM, GENERIC_PARAMETERS, classifyDay, classifyPeriod, normalise, protections, tag, tolerance } from './domain/classification';

const genericClassification: ClassificationPort = {
  algorithm: GENERIC_ALGORITHM,
  parameters: GENERIC_PARAMETERS,
  weekStartsOn: 1,
  normalise,
  tolerance,
  tag,
  classifyDay,
  protections,
  classifyPeriod,
};

export const genericWorktimeClassification = implementPort(generic, classificationPort, genericClassification, {
  level: 'partial',
  notes: ['huvela.worktime.results.notes.generic_classification'],
});
