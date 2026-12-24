import type { FactNotice, NoticeField } from '../../../areas/obligations/ports';

const label = 'huvela.safety.filing_facts';

function notice(eventType: string, layout: string, fields: NoticeField[]): FactNotice {
  return { eventType, layout, fields, missing: fields.filter(field => field.required && field.value === null).map(field => field.field), notes: [] };
}

// eSocial MOS S-1.3, S-2210, S-2220 and S-2240. These are Fact Notices;
// the active MOS and exact applicability remain subject to specialist validation.
export function buildHealthMonitoringNotice(input: {
  layout: string; determinedOn: string; purposeCode: string | null; official: string;
  physician: { name: string; registration: string; jurisdiction: string }; procedures: readonly { code: string; performedOn: string }[];
}): FactNotice {
  const field = (key: string, name: string, value: string | null, required = true): NoticeField => ({
    field: key, labelKey: `${label}.${name}`, value, required, source: 'occupational-health.determination', dataClass: 'health_occupational',
  });
  return notice('S-2220', input.layout, [
    field('exMedOcup.tpExameOcup', 'purpose', input.purposeCode),
    field('aso.dtAso', 'certificate_date', input.determinedOn),
    field('aso.resAso', 'conclusion', input.official),
    field('medico.nmMed', 'physician', input.physician.name),
    field('medico.nrCRM', 'registration', input.physician.registration),
    field('medico.ufCRM', 'jurisdiction', input.physician.jurisdiction),
    ...input.procedures.flatMap(({ code, performedOn }, index) => [
      field(`exame.${index}.procRealizado`, 'procedure', code), field(`exame.${index}.dtExm`, 'procedure_date', performedOn),
    ]),
  ]);
}

export function buildWorkExposureNotice(input: {
  layout: string; factDate: string; classification: string | null;
  rows: readonly { activities: string; establishmentId: string; environmentIds: readonly string[]; sourceId: string; groupVersionId: string; assignmentId: string; agents: readonly { code: string }[] }[];
}): FactNotice {
  const field = (key: string, name: string, value: string | null): NoticeField => ({
    field: key, labelKey: `${label}.${name}`, value, required: true, source: 'safety.exposure', dataClass: 'employment',
  });
  return notice('S-2240', input.layout, [
    field('infoExpRisco.dtIniCondicao', 'start_date', input.factDate),
    field('technical_conclusion', 'classification', input.classification),
    ...input.rows.flatMap((row, index) => [
      field(`infoAmb.${index}.establishment`, 'establishment', row.establishmentId),
      field(`infoAmb.${index}.environments`, 'environments', row.environmentIds.join(', ')),
      field(`infoAtiv.${index}.dscAtivDes`, 'activities', row.activities),
      field(`agNoc.${index}`, 'agents', row.agents.length ? JSON.stringify(row.agents) : null),
      field(`respReg.${index}.source`, 'technical_source', row.sourceId),
      field(`infoExpRisco.${index}.version`, 'source_versions', `${row.groupVersionId}, ${row.assignmentId}`),
    ]),
  ]);
}
