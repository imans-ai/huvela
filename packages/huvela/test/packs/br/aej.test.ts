import { expect, it } from 'vitest';
import { brFiles } from '../../../server/packs/br/worktime';

it('warns above twenty workers, or for domestic work at any size, unless formally recorded', () => {
  const { recorderWarning, contractualMinutes } = brFiles.implementation;
  expect(recorderWarning({ employees: 20, domestic: false, formalRecorder: false })).toBe(false);
  expect(recorderWarning({ employees: 21, domestic: false, formalRecorder: false })).toBe(true);
  expect(recorderWarning({ employees: 1, domestic: true, formalRecorder: false })).toBe(true);
  expect(recorderWarning({ employees: 21, domestic: true, formalRecorder: true })).toBe(false);
  expect(contractualMinutes({ work: [{ from: 79200, to: 104400 }], unpaidBreakSeconds: 0 })).toBe(480);
});

// Pending specialist review: registration scope, mark sources/reasons and bank payout.
// Portaria MTP 671/2021 arts. 82–83; MTE AEJ 002 layout.
it('writes AEJ 002 records, preserving pairs, reasons and posted bank minutes without totals', () => {
  const file = brFiles.implementation.serialiseAej({
    registrationKind: 'cnpj', registrationNumber: '00000000000000', employer: 'Fictional Employer',
    from: '2026-10-01', to: '2026-10-31', generatedAt: '2026-11-01T12:00:00+0000',
    recorders: [{ id: '1', classification: 'rep_c', registration: '00000000000000001' }],
    workers: [{ id: '1', cpf: '00000000000', name: 'Fictional Worker', registration: 'M1' }],
    schedules: [{ id: '1', minutes: 420, times: ['2200', '0500'] }],
    marks: [
      { worker: '1', at: '2026-10-02T22:00:00-0300', recorder: '1', kind: 'E', pair: 1, source: 'O', schedule: '1' },
      { worker: '1', at: '2026-10-03T05:00:00-0300', kind: 'S', pair: 1, source: 'I', reason: 'missed' },
      { worker: '1', at: '2026-10-03T05:01:00-0300', recorder: '1', kind: 'D', source: 'O', reason: 'duplicate' },
    ],
    movements: [{ worker: '1', day: '2026-10-03', kind: 'credit', seconds: 1800 }, { worker: '1', day: '2026-10-04', kind: 'debit', seconds: 600 }],
    program: { name: 'Fictional PTRP', release: '1.0.0', developerKind: 'cnpj', developerNumber: '00000000000000', developerName: 'Fictional Developer', email: 'ptrp@example.invalid' },
  });
  expect(Buffer.from(file).toString('latin1').trimEnd().split('\r\n')).toEqual([
    '01|1|00000000000000|||Fictional Employer|2026-10-01|2026-10-31|2026-11-01T12:00:00+0000|002',
    '02|1|1|00000000000000001',
    '03|1|00000000000|Fictional Worker',
    '04|1|420|2200|0500',
    '05|1|2026-10-02T22:00:00-0300|1|E|1|O|1|',
    '05|1|2026-10-03T05:00:00-0300||S|1|I||missed',
    '05|1|2026-10-03T05:01:00-0300|1|D||O||duplicate',
    '06|1|M1',
    '07|1|3|2026-10-03|30|1',
    '07|1|3|2026-10-04|10|2',
    '08|Fictional PTRP|1.0.0|1|00000000000000|Fictional Developer|ptrp@example.invalid',
    '99|11',
    'ASSINATURA_DIGITAL_EM_ARQUIVO_P7S',
  ]);
});
