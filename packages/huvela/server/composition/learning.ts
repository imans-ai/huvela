/**
 * Composition registration of the `learning` area: runs every operation group's registration
 * (`./learning/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { registerLearningMerge } from '../areas/learning';
import { register as catalogue } from './learning/catalogue';
import { register as delivery } from './learning/delivery';
import { register as records } from './learning/records';
import { register as certifications } from './learning/certifications';
import { register as compliance } from './learning/compliance';
import { register as paths } from './learning/paths';
import { register as effectiveness } from './learning/effectiveness';
import { register as mentoring } from './learning/mentoring';

const parts = [
  catalogue,
  delivery,
  records,
  certifications,
  compliance,
  paths,
  effectiveness,
  mentoring,
] as const;

export function register(): void {
  registerLearningMerge();
  for (const part of parts) part();
}
