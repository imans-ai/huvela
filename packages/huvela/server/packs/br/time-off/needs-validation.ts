/**
 * The `br` pack's needs-validation entries for the time-off datasets, part of the pack's list
 * (`./needs-validation.ts`). Nothing here is legal advice.
 */
import type { NeedsValidation } from '../needs-validation';
import { BR_COLLECTIVE_NEEDS_VALIDATION } from './collective';
import { BR_LEAVES_NEEDS_VALIDATION } from './leaves-needs-validation';
import { BR_VACATION_NEEDS_VALIDATION } from './vacation/needs-validation';

const TABLES = 'eSocial leiautes S-1.3 (cons. até NT 07/2026 rev. 24/09/2026), Anexo I, Tabela 18, and MOS S-1.3 (cons. até a NO S-1.3 12.2026), S-2230, read on 2026-11-15';

export const BR_TIME_OFF_NEEDS_VALIDATION: readonly NeedsValidation[] = [
  {
    id: 'br.time-off.officer-suspension-motive',
    point: 'Tabela 18 in the current layout (eSocial).',
    reading: 'The suspension of an employee elected director (TST Súmula 269) carries no motive code: Tabela 18 lists no motive for it and the MOS does not say how it is reported.',
    source: `${TABLES}: Tabela 18 and S-2230 item 2.2; TST Súmula 269.`,
    confirm: 'Whether the suspension is reported in S-2230 (and under which motive, 16 or 21 by item 2.2), by an S-2206, or by ending the employee record and opening an S-2300 for the director.',
  },
  {
    id: 'br.time-off.unpaid-leave-motive',
    point: 'Tabela 18 in the current layout (eSocial).',
    reading: 'An unpaid leave the employer grants is reported under motive 21, which MOS item 2.2 lets an employer use for a leave Tabela 18 does not list (item 15.1 calls it "Licença não remunerada ou sem vencimento"); the table\'s own text names an obligation incompatible with the service.',
    source: `${TABLES}: Tabela 18 code 21, S-2230 items 2.1, 2.2 and 15.1.`,
    confirm: 'That 21 is the motive for an unpaid leave by agreement, and from how many days (item 2.1 makes it mandatory only for a whole calendar month without pay).',
  },
  ...BR_VACATION_NEEDS_VALIDATION,
  ...BR_LEAVES_NEEDS_VALIDATION,
  ...BR_COLLECTIVE_NEEDS_VALIDATION,
];
