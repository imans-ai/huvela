/**
 * The `br` Country Pack's implementation of the `worktime.files` port: statement additions, the AEJ
 * and its exclusion list, the inspection bundle.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type AejInput, filesPort } from '../../../areas/worktime/ports';
import { br } from '../pack';

const repType: Readonly<Record<string, number>> = { rep_c: 1, rep_a: 2, rep_p: 3 };
const movementType = { weekly_rest: 1, unjustified: 2, credit: 3, debit: 3, holiday_rest: 4 } as const;
const identifierType = (kind: string) => kind === 'cpf' ? 2 : 1;

/** Portaria 671 arts. 82–83, AEJ 002; needs-validation: br.timeclock.aej-draft */
function serialiseAej(input: AejInput): Uint8Array {
  const rows: (string | number | undefined)[][] = [[
    '01', identifierType(input.registrationKind), input.registrationNumber, '', '', input.employer,
    input.from, input.to, input.generatedAt, '002',
  ]];
  for (const rep of input.recorders) {
    const type = repType[rep.classification];
    if (type === undefined) throw new TypeError('AEJ: unrecognised formal recorder');
    rows.push(['02', rep.id, type, rep.registration]);
  }
  for (const worker of input.workers) rows.push(['03', worker.id, worker.cpf, worker.name]);
  for (const shift of input.schedules) rows.push(['04', shift.id, shift.minutes, ...shift.times]);
  for (const mark of input.marks) rows.push(['05', mark.worker, mark.at, mark.recorder, mark.kind, mark.pair, mark.source, mark.schedule, mark.reason]);
  for (const worker of input.workers) {
    if (worker.registration) rows.push(['06', worker.id, worker.registration]);
  }
  for (const move of input.movements) {
    const bank = move.kind === 'credit' || move.kind === 'debit';
    rows.push(['07', move.worker, movementType[move.kind], move.day, bank ? Math.trunc(Math.abs(move.seconds ?? 0) / 60) : '', bank ? (move.kind === 'credit' ? 1 : 2) : '']);
  }
  if (input.program) {
    const p = input.program;
    rows.push(['08', p.name, p.release, identifierType(p.developerKind), p.developerNumber, p.developerName, p.email]);
  }
  rows.push(['99', rows.length]);
  const lines = rows.map(row => row.map(field => Array.from(String(field ?? ''), (character) => {
    const code = character.codePointAt(0)!;
    if (character === '|' || code < 0x20 || (code >= 0x7F && code <= 0x9F)) return ' ';
    return code > 0xFF ? '?' : character;
  }).join('')).join('|'));
  lines.push('ASSINATURA_DIGITAL_EM_ARQUIVO_P7S'.padEnd(100));
  return Buffer.from(`${lines.join('\r\n')}\r\n`, 'latin1');
}

export const brFiles = implementPort(br, filesPort, {
  serialiseAej,
  domesticCategory: category => category === '104',
  // CLT art. 73, general urban night window. The AEJ interpretation still needs validation.
  contractualMinutes: ({ work, unpaidBreakSeconds }) => {
    const night = (at: number) => [0, 86400].reduce((total, day) => total + Math.max(0, Math.min(at, day + 18000) - day)
      + Math.max(0, Math.min(at, day + 86400) - day - 79200), 0);
    const seconds = work.reduce((total, { from, to }) => total + to - from + (night(to) - night(from)) / 7, 0) - unpaidBreakSeconds;
    return Math.max(0, Math.trunc(seconds / 60));
  },
  // CLT art. 74 §2 and LC 150 art. 12. Paper records may exist off-platform.
  recorderWarning: ({ employees, domestic, formalRecorder }) => !formalRecorder && (domestic || employees > 20),
});
