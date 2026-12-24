/**
 * Composition registration of the `competencies` area (ADR 0103): its subject kinds, Catalog Kind
 * and access reach, and its Person Record tab in the `people` area's registry (`competencies`
 * builds on `people` and does not import its registries itself). Each operation group registers its
 * own part from `./competencies/<group>.ts`.
 */
import { competenciesTab, registerCompetencies } from '../areas/competencies';
import { registerRecordTabRule } from '../areas/people/ports';
import { register as observations } from './competencies/observations';

const parts = [
  observations,
] as const;

export function register(): void {
  registerCompetencies();
  registerRecordTabRule(competenciesTab);
  for (const part of parts) part();
}
