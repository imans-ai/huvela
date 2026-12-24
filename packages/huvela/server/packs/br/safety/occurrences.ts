/**
 * The Brazil Country Pack's implementation of the `safety.occurrences` port.
 */
import { occurrencePack } from '../../../areas/safety/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';

export const brSafetyOccurrences = implementPort(br, occurrencePack, {
  // NR-1 accident and disease analysis.
  investigationRequired: ({ kind, consequence, injured }) => {
    if (kind === 'occupational_disease' || consequence === 'fatal' || (injured && (kind === 'accident' || kind === 'commuting_accident'))) return 'required';
    return kind === 'near_miss' || kind === 'work_refusal' ? 'recommended' : 'optional';
  },
  accident: {
    version: '2026.1',
    // Lei 8.213/1991 arts. 19–23.
    // Coverage, coding and local calendar interpretation await specialist validation.
    source: 'Lei 8.213/1991, art. 22',
    bases: { work_accident: 'reportable', commuting_accident: 'reportable', recognised_disease: 'reportable', outside_scope: 'not_reportable', review_pending: 'undetermined' },
    proposeReportability: ({ kind, injured }) => {
      if (!injured) return 'outside_scope';
      if (kind === 'accident') return 'work_accident';
      if (kind === 'commuting_accident') return 'commuting_accident';
      if (kind === 'occupational_disease') return 'recognised_disease';
      return 'review_pending';
    },
    covers: kind => ['employee', 'domestic_worker', 'temporary_worker', 'apprentice'].includes(kind),
    deadline: (instant, death) => death ? { immediate: instant } : { businessDays: 1 },
    codedFacts: (facts) => {
      const fields = ['accidentType', 'generatingSituation', 'causingAgent', 'placeType', 'bodyPart', 'side', 'nature'];
      return Object.entries(facts).every(([key, code]) => fields.includes(key) && /^\d{1,9}$/.test(code)) ? { ...facts } : null;
    },
    deathChecklist: ['authorities', 'family', 'preserve_scene'],
    filing: { eventType: 'S-2210', family: 'sst', definitionCode: 'br.accident_report_filing' },
    buildNotice: ({ layout, kind, at, codes, clinical }) => {
      const core = [
        ['cat.dtAcid', at], ['cat.tpCat', kind === 'initial' ? '1' : kind === 'reopening' ? '2' : '3'],
        ['cat.tpAcid', codes.accidentType], ['cat.codSitGeradora', codes.generatingSituation], ['agenteCausador.codAgntCausador', codes.causingAgent],
        ['localAcidente.tpLocal', codes.placeType], ['parteAtingida.codParteAting', codes.bodyPart], ['parteAtingida.lateralidade', codes.side], ['atestado.dscLesao', codes.nature],
      ].map(([field, value]) => ({ field: field!, value: value ?? null, labelKey: 'huvela.safety.accident_reports.title', source: 'safety.accident_report', dataClass: 'employment' as const, required: true }));
      const health = [
        ['atestado.codCID', clinical?.diagnosisCode], ['atestado.emitente', clinical?.physician], ['atestado.cid_version', clinical?.diagnosisTable],
      ].map(([field, value]) => ({ field: field!, value: value ?? null, labelKey: 'huvela.occupational_health.attestation.title', source: 'occupational-health.accident_attestation', dataClass: 'health_clinical' as const, required: true }));
      const fields = [...core, ...health];
      return { eventType: 'S-2210', layout, fields, missing: fields.filter(field => field.value === null).map(field => field.field), notes: ['huvela.safety.accident_reports.provisional'] };
    },
  },
});
