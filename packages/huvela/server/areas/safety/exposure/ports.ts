import { definePort, portFor } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';

export interface ExposureRules {
  readonly absenceCode: string;
  readonly hazardPay: boolean;
  classifySocialSecurity?(conclusions: readonly SocialSecurityConclusion[]): 'none' | '15_years' | '20_years' | '25_years' | null;
  readonly prohibitsMinor: (codes: readonly string[]) => boolean;
  readonly riskGrade: (attributes: unknown, date: LocalDate) => { grade: number | null; version: string | null; state: 'known' | 'needs_review' | 'unsupported' };
}

export const exposurePort = definePort<ExposureRules>({ name: 'safety.exposure', statutory: false, labelKey: 'huvela.safety.nav.exposure' });
export const exposureRules = (entity: { country: string }, date: LocalDate) => portFor(entity, exposurePort, date);
export interface SocialSecurityConclusion {
  /** Transcribed from the technical source, never inferred from an agent or equipment issue. */
  years: 15 | 20 | 25 | null;
  agentCodes: string[];
}
