/**
 * The Agenda Families with the copy of their names, for the screens and the Responsibility Matrix:
 * every family has a cell, whether or not a source answers it yet.
 */
import { AGENDA_FAMILIES, type AgendaFamily, type AgendaFamilyCode } from './ports';

/** Every Agenda Family, in display order, with its name. */
export function allFamilies(): AgendaFamily[] {
  return AGENDA_FAMILIES.map(code => ({ code, labelKey: `huvela.agenda.families.${code}` }));
}

/** Whether a code is an Agenda Family. */
export const isKnownFamily = (code: string): code is AgendaFamilyCode => (AGENDA_FAMILIES as readonly string[]).includes(code);

/** The family of an Organization item that belongs to no other. */
export const ORGANIZATION_FAMILY: AgendaFamilyCode = 'organization';
