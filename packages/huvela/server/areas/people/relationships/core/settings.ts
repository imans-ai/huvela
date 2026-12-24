/**
 * The group's keys of the `people` area's Organization settings (declared here, stored by the
 * persons group's settings store and changed through its `changePeopleSetting`):
 *
 * - `relationships-core.registration_formats`: the format of each Legal Entity's Registration
 *   Series, by Legal Entity id; a Legal Entity not listed uses `{seq:6}`.
 * - `relationships-core.term_ending_lead_days`: how many days before a watched end (trial, fixed
 *   term, internship, apprenticeship) the worklist and the due work start, when the Organization
 *   wants more notice than the pack's lead time.
 */
import { z } from 'zod';
import { definePeopleSetting } from '../../identity/persons/ports';
import { DEFAULT_REGISTRATION_FORMAT, isRegistrationFormat } from './domain/registration-numbers';

export const registrationFormatsSetting = definePeopleSetting<Readonly<Record<string, string>>>({
  id: 'relationships-core.registration_formats',
  labelKey: 'huvela.people.relationships_core.settings.registration_formats',
  schema: z.record(z.string().uuid(), z.string().trim().refine(isRegistrationFormat)),
  defaultValue: {},
});

export const termEndingLeadDaysSetting = definePeopleSetting<number | null>({
  id: 'relationships-core.term_ending_lead_days',
  labelKey: 'huvela.people.relationships_core.settings.term_ending_lead_days',
  schema: z.number().int().min(1).max(365).nullable(),
  defaultValue: null,
});

/** The format of a Legal Entity's series. */
export const formatOf = (formats: Readonly<Record<string, string>>, legalEntityId: string): string => formats[legalEntityId] ?? DEFAULT_REGISTRATION_FORMAT;
