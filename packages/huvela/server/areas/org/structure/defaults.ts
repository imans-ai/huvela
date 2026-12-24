/**
 * Reference defaults of operation group `structure` of the `org` area: the starter items of the
 * Catalog `org.unit_type` (company, division, department, team) and of `org.education_level`,
 * inserted once into every Organization and left alone once it holds the code. Keys start with the
 * group's name. Joined by the area's `defaults.ts`.
 *
 * Company Values (`org.company_value`) have no starter items, and no pack offers examples: a value
 * is the Organization's own words, and an example nobody removed would read as a value it declared.
 */
import { catalogStarterItems } from '../../../kernel/catalog';
import { defineDefaults } from '../../../kernel/seeding';
import { jobEducationLevel, unitType } from './kinds';

/** The starter unit types, in the order a form offers them. */
export const UNIT_TYPE_STARTERS = ['company', 'division', 'department', 'team'] as const;

/** The starter education levels a job description may require. */
export const EDUCATION_LEVEL_STARTERS = ['primary', 'secondary', 'technical', 'bachelor', 'postgraduate', 'master', 'doctorate'] as const;

export const defaults = defineDefaults([
  ...catalogStarterItems(unitType, UNIT_TYPE_STARTERS.map(code => ({ code, labelKey: `huvela.org.structure.unit_types.${code}` }))),
  ...catalogStarterItems(jobEducationLevel, EDUCATION_LEVEL_STARTERS.map(code => ({ code, labelKey: `huvela.org.structure.education_levels.${code}` }))),
].map(item => ({ ...item, key: `structure.${item.key}` })));
