import { implementPort } from '../../../kernel/country/ports';
import { exposurePort } from '../../../areas/safety/ports';
import { generic } from '../pack';

export const genericSafetyExposure = implementPort(generic, exposurePort, {
  absenceCode: 'no_harmful_agent',
  hazardPay: false,
  prohibitsMinor: () => false,
  riskGrade: () => ({ grade: null, version: null, state: 'unsupported' }),
});
