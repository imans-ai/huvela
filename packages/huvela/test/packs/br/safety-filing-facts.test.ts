import { expect, it } from 'vitest';
import { buildHealthMonitoringNotice, buildWorkExposureNotice } from '../../../server/packs/br/safety';

it('builds an S-2220 Fact Notice from administrative ASO fields only (MOS S-1.3)', () => {
  const notice = buildHealthMonitoringNotice({ layout: 'S-1.3', determinedOn: '2026-11-10', purposeCode: '0', official: 'apto',
    physician: { name: 'Fictional Physician', registration: 'DEMO-001', jurisdiction: 'SP' }, procedures: [{ code: '0281', performedOn: '2026-11-08' }] });
  expect(notice).toMatchObject({ eventType: 'S-2220', missing: [] });
  expect(notice.fields.map(({ field, dataClass, value }) => [field, dataClass, value])).toEqual([
    ['exMedOcup.tpExameOcup', 'health_occupational', '0'], ['aso.dtAso', 'health_occupational', '2026-11-10'],
    ['aso.resAso', 'health_occupational', 'apto'], ['medico.nmMed', 'health_occupational', 'Fictional Physician'],
    ['medico.nrCRM', 'health_occupational', 'DEMO-001'], ['medico.ufCRM', 'health_occupational', 'SP'],
    ['exame.0.procRealizado', 'health_occupational', '0281'], ['exame.0.dtExm', 'health_occupational', '2026-11-08'],
  ]);
});

it('builds the S-2240 sections from transcribed evidence and marks a missing classification', () => {
  const notice = buildWorkExposureNotice({ layout: 'S-1.3', factDate: '2026-11-10', classification: null,
    rows: [{ activities: 'Fictional production', establishmentId: 'site', environmentIds: ['hall'], sourceId: 'report', groupVersionId: 'group-version', assignmentId: 'assignment', agents: [{ code: '02.01.001' }] }] });
  expect(notice).toMatchObject({ eventType: 'S-2240', missing: ['technical_conclusion'] });
  expect(notice.fields.map(({ field, dataClass, value }) => [field, dataClass, value])).toEqual([
    ['infoExpRisco.dtIniCondicao', 'employment', '2026-11-10'], ['technical_conclusion', 'employment', null],
    ['infoAmb.0.establishment', 'employment', 'site'], ['infoAmb.0.environments', 'employment', 'hall'],
    ['infoAtiv.0.dscAtivDes', 'employment', 'Fictional production'], ['agNoc.0', 'employment', '[{"code":"02.01.001"}]'],
    ['respReg.0.source', 'employment', 'report'], ['infoExpRisco.0.version', 'employment', 'group-version, assignment'],
  ]);
});
