/**
 * The `br` Country Pack's implementation of the `timeclock.recorder` port (ADR 0040). Registered
 * from the `timeclock` area's `recorders` composition part. Sources:
 * Portaria MTP 671/2021 arts. 73 to 101; not legal advice.
 *
 * - Classifications: `managerial` (Huvela's built-in Recorder while no registration is complete:
 *   a management record, never a REP), `rep_c` (a conventional clock), `rep_a` (an alternative
 *   system, only under a collective agreement that authorises it) and `rep_p` (a registered program).
 * - The built-in Recorder serves one Establishment: the CNPJ in a file identifies the establishment.
 * - A new built-in Recorder is `rep_p` only when a complete Program Registration backs it; the
 *   repository ships none, so it is `managerial`.
 * - Files and calculation use the minute; seconds are stored (pending validation).
 * - Raw files: the AFD, versions `004`, `003` (Portaria 671) and `1510` (`./domain/afd.ts`). The
 *   employer of a file is the Legal Entity when the CNPJ root (its first eight positions) is the
 *   same: a clock writes the CNPJ of the establishment it serves.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type RecorderClassificationInfo, type RecorderPort, recorderPort } from '../../../areas/timeclock/ports';
import { br } from '../pack';
import { AFD_LAYOUT, AFD_VERSIONS, parseAfd, serialiseAfd } from './domain/afd';

const LABELS = 'huvela.pack.br.timeclock.classifications';
const NOTICES = 'huvela.pack.br.timeclock.receipt_notices';

const CLASSIFICATIONS: readonly RecorderClassificationInfo[] = Object.freeze([
  { code: 'managerial', labelKey: `${LABELS}.managerial`, formal: false, needsBacking: false, backing: null, receiptNoticeKey: `${NOTICES}.managerial` },
  { code: 'rep_c', labelKey: `${LABELS}.rep_c`, formal: true, needsBacking: false, backing: null, receiptNoticeKey: `${NOTICES}.external` },
  { code: 'rep_a', labelKey: `${LABELS}.rep_a`, formal: true, needsBacking: true, backing: 'collective_agreement', receiptNoticeKey: `${NOTICES}.external` },
  { code: 'rep_p', labelKey: `${LABELS}.rep_p`, formal: true, needsBacking: true, backing: 'program_registration', receiptNoticeKey: `${NOTICES}.rep_p` },
]);

const LAYOUTS = Object.freeze([{ code: AFD_LAYOUT, labelKey: 'huvela.pack.br.timeclock.layouts.afd', versions: AFD_VERSIONS }]);

/** A CPF employer (eleven digits) is compared whole; a CNPJ by its root. */
function employerKey(taxId: string): string {
  const clean = taxId.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  return clean.length === 11 ? clean : clean.slice(0, 8);
}

const recorder: RecorderPort = {
  builtinScope: () => 'establishment',
  classifications: () => CLASSIFICATIONS,
  builtinClassification: ({ registrationComplete }) => (registrationComplete ? 'rep_p' : 'managerial'),
  precisionSeconds: () => 60,
  fileLayouts: () => LAYOUTS,
  parseFile: (bytes, context) => parseAfd(bytes, context),
  serialiseFile: (content, context) => serialiseAfd(content, context),
  sameEmployer: (fileTaxId, legalEntityTaxId) => employerKey(fileTaxId).length >= 8 && employerKey(fileTaxId) === employerKey(legalEntityTaxId),
};

export const brRecorder = implementPort(br, recorderPort, recorder, {
  level: 'partial',
  notes: ['huvela.pack.br.timeclock.coverage.no_registration'],
});
