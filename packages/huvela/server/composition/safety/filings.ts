import { accidentAttestationChanged, accidentAttestationForFiling, examConcluded, examKind, healthMonitoringFilingFacts } from '../../areas/occupational-health';
import { defineTrigger, reconcileFacts, recordProducerReceipt, registerFilingBuilder, registerProducer, type ProducerDefinition, type ProducerReport } from '../../areas/obligations';
import { relationshipKind } from '../../areas/people';
import { accidentFilingFacts, accidentReceiptRecorded, accidentReportKind, accidentReportRecorded, exposureChanged, exposureFilingFacts, syncAccidentAbsenceFinding, timeAwayFindings } from '../../areas/safety';
import { absenceAccidentFacts, absenceCancelled, absenceChanged, absenceCorrected, absenceNexusRecognised, absenceRecorded, registerAccidentFindings } from '../../areas/time-off';
import { occurrencePack } from '../../areas/safety/ports';
import { portFor } from '../../kernel/country';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { getLegalEntity } from '../../kernel/structure';
import { buildHealthMonitoringNotice, buildWorkExposureNotice } from '../../packs/br/safety';

const producerCode = 'safety.accident_reports';

async function projection(ctx: OperationContext, reportId: Id) {
  const report = await accidentFilingFacts(ctx, { reportId });
  if (!report) return null;
  const entity = await getLegalEntity(ctx, { id: report.legalEntityId });
  const rules = portFor(entity, occurrencePack, report.deadline.anchor).accident;
  return rules ? { report, rules } : null;
}

async function produce(ctx: OperationContext, reportId: Id): Promise<readonly ProducerReport[]> {
  const facts = await projection(ctx, reportId);
  if (!facts) return [];
  const { report, rules } = facts;
  const filing = rules.filing;
  return [{ holds: true, occurrence: {
    on: 'accident_report', reference: reportId, factDate: report.deadline.anchor, legalEntityId: report.legalEntityId, subjectId: reportId,
    personId: report.personId, relationshipId: report.relationshipId, relationshipKind: null, variant: null,
    filing: { dueOn: report.deadline.on, versions: report.deadline.calendar, organizationDays: report.deadline.organizationDays, definition: {
      code: filing.definitionCode, family: 'esocial', kind: 'filing', eventType: filing.eventType, filingFamily: filing.family, counterparty: 'esocial',
      trigger: { on: 'accident_report' }, appliesTo: [], variant: null, anchor: 'fact_date',
      rule: { kind: 'relative', amount: 0, unit: 'calendar_days', direction: 'after', dayKind: 'labour', shift: 'none' },
      leadDays: 0, completion: 'receipt', deliverer: 'processor', source: rules.source, reference: 'Lei 8.213/1991, art. 22', unconfirmed: 'huvela.safety.accident_reports.provisional',
    } },
  } }];
}

const producer: ProducerDefinition = {
  code: producerCode, area: 'safety', subjectKind: accidentReportKind,
  triggers: [
    defineTrigger(accidentReportRecorded, 'obligations.accidentReportRecorded', (ctx, event) => produce(ctx, event.subject.id)),
    defineTrigger(accidentAttestationChanged, 'obligations.accidentAttestationChanged', (ctx, event) => produce(ctx, event.subject.id)),
  ],
};

const monitoring: ProducerDefinition = {
  code: 'safety.health_monitoring', area: 'safety', subjectKind: examKind,
  triggers: [defineTrigger(examConcluded, 'obligations.healthExamConcluded', async (ctx, { data: { examId } }) => {
    const facts = await healthMonitoringFilingFacts(ctx, { examId });
    if (!facts) return [{ holds: false, on: 'health_monitoring', reference: examId }];
    const { legalEntityId, relationshipId, personId, relationshipKind, determinedOn } = facts;
    return [{ holds: true, occurrence: { on: 'health_monitoring', reference: examId, factDate: determinedOn,
      subjectId: examId, legalEntityId, relationshipId, personId, relationshipKind, variant: null } }];
  })],
};

const exposure: ProducerDefinition = {
  code: 'safety.work_exposure', area: 'safety', subjectKind: relationshipKind,
  triggers: [defineTrigger(exposureChanged, 'obligations.workExposureChanged', async (ctx, { data: { relationshipId, effectiveDate } }) => {
    const reference = `${relationshipId}:${effectiveDate}`;
    const facts = await exposureFilingFacts(ctx, { relationshipId, date: effectiveDate });
    if (!facts) return [{ holds: false, on: 'work_exposure', reference }];
    const { legalEntityId, personId, kind } = facts.subject;
    return [{ holds: true, occurrence: { on: 'work_exposure', reference, factDate: effectiveDate,
      subjectId: relationshipId, legalEntityId, relationshipId, personId, relationshipKind: kind, variant: null } }];
  })],
};

function registerFactProducer(definition: ProducerDefinition): void {
  registerProducer(definition);
  for (const trigger of definition.triggers) subscribe(trigger.event, { name: trigger.name, async handle(ctx, event) {
    await reconcileFacts(ctx, { producer: definition.code, reports: await trigger.react(ctx, event) });
  } });
}

export function register(): void {
  registerAccidentFindings(timeAwayFindings);
  for (const definition of [producer, monitoring, exposure]) registerFactProducer(definition);
  registerFilingBuilder(monitoring.code, async (ctx, { subjectId, eventType, layout }) => {
    if (eventType !== 'S-2220') return null;
    const facts = await healthMonitoringFilingFacts(ctx, { examId: subjectId });
    return facts ? buildHealthMonitoringNotice({ ...facts, layout }) : null;
  });
  registerFilingBuilder(exposure.code, async (ctx, { subjectId, eventType, factDate, layout }) => {
    if (eventType !== 'S-2240') return null;
    const facts = await exposureFilingFacts(ctx, { relationshipId: subjectId, date: factDate });
    const segment = facts?.segments[0];
    return segment ? buildWorkExposureNotice({ layout, factDate, ...segment }) : null;
  });
  registerFilingBuilder(producerCode, async (ctx, { subjectId, eventType, layout }) => {
    const facts = await projection(ctx, subjectId);
    if (!facts || facts.rules.filing.eventType !== eventType) return null;
    const clinical = await accidentAttestationForFiling(ctx, { reportId: subjectId });
    return facts.rules.buildNotice({ ...facts.report, layout, clinical });
  });
  subscribe(accidentReceiptRecorded, { name: 'obligations.accidentReceiptRecorded', async handle(ctx, event) {
    const facts = await projection(ctx, event.subject.id);
    if (!facts?.report.receipt) return;
    await reconcileFacts(ctx, { producer: producerCode, reports: await produce(ctx, event.subject.id) });
    const { report, rules } = facts;
    await recordProducerReceipt(ctx, { ...report, producer: producerCode, subjectId: event.subject.id, eventType: rules.filing.eventType, factDate: report.deadline.anchor, receipt: facts.report.receipt });
  } });
  for (const [event, name] of [[absenceRecorded, 'safety.accidentAbsenceRecorded'], [absenceChanged, 'safety.accidentAbsenceChanged'], [absenceCorrected, 'safety.accidentAbsenceCorrected'], [absenceCancelled, 'safety.accidentAbsenceCancelled']] as const) subscribe(event, { name, async handle(ctx, { data }) {
    const facts = await absenceAccidentFacts(ctx, data);
    if (facts) await syncAccidentAbsenceFinding(ctx, { absenceId: data.absenceId, ...facts });
  } });
  subscribe(absenceNexusRecognised, { name: 'safety.accidentNexusRecognised', async handle(ctx, { data }) {
    const facts = await absenceAccidentFacts(ctx, data);
    if (facts) await syncAccidentAbsenceFinding(ctx, { absenceId: data.absenceId, ...facts });
  } });
}
