import { portFor } from '../../../kernel/country';
import type { LegalEntityView } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { talentPeriods } from './ports';

export const periodsOf = (entity: LegalEntityView, on: LocalDate) => portFor(entity, talentPeriods, on);
