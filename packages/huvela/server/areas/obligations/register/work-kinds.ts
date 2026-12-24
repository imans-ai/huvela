/**
 * The Due Work of the register: the generation of a Legal Entity's recurring obligations for a
 * month. Its handler is in `./work.ts`, registered from the group's composition file. Lead-time and
 * overdue notices are the Agenda's daily digest and its statutory-overdue notice, which read the
 * register as one of their sources.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineWorkKind } from '../../../kernel/scheduler';
import { LocalDate } from '../../../kernel/time';

export const generateWork = defineWorkKind('obligations.generate', z.object({ legalEntityId: Id.schema, month: LocalDate.schema }));
