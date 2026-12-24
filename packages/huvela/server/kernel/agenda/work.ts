/**
 * The agenda module's due work (ADR 0012), handled from its composition file:
 *
 * - `agenda.digest`: every morning at seven in a Legal Entity's zone, each resolved responsible
 *   person gets one notification with what is due soon or overdue there, and the responsible people
 *   of an overdue statutory deadline get a notice they cannot mute. The handler schedules the next
 *   morning itself; due and overdue are computed when read, never stored.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { defineWorkKind } from '../scheduler';

export const digestWork = defineWorkKind('agenda.digest', z.object({ legalEntityId: Id.schema }));
