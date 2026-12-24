import { type EquityReportingPort, type ReportingCalendar, equityReportingPort } from '../../../areas/compensation/ports';
import { defineStatutoryDataset, implementPort, readDataset } from '../../../kernel/country/ports';
import { LocalDate } from '../../../kernel/time';
import { br } from '../pack';

// Lei 14.611 and MTE guidance.
const faq = { title: 'MTE: Relatório de Transparência Salarial', url: 'https://www.gov.br/trabalho-e-emprego/pt-br/acesso-a-informacao/perguntas-frequentes/igualdade-salarial/o-que-e-o-relatorio' };
const extension = { title: 'Publication deadline for the fifth report', url: 'https://agenciagov.ebc.com.br/noticias/202603/mte-amplia-prazo-para-empresas-divulgarem-o-5o-relatorio-de-transparencia-salarial' };
const first = { referenceOn: '2025-12-31', questionnaireDueOn: '2026-02-28', publicationDueOn: '2026-04-06' };
// The semester's ordinary questionnaire window is known; no unsupported publication day is inferred.
const second = { referenceOn: '2025-12-31', questionnaireDueOn: '2026-08-31', publicationDueOn: null };

export const brEquityCalendar = defineStatutoryDataset<ReportingCalendar>(br, {
  key: 'compensation.equity-calendar',
  labelKey: 'huvela.compensation.equity.calendar',
  versions: [
    { version: '2026-h1', validFrom: '2026-01-01', validTo: '2026-06-30', publishedAt: '2026-03-31', coverageUntil: '2026-06-30', sources: [faq, extension], hash: 'sha256:5d4a218ff4bc1aab8f55464708d26e8ec827bdf6ee856d59dd8a2f01eaf0db90', content: first },
    { version: '2026-h2', validFrom: '2026-07-01', validTo: '2026-12-31', publishedAt: '2026-07-01', coverageUntil: '2026-12-31', sources: [faq], incomplete: 'huvela.compensation.equity.publicationDateUnavailable', hash: 'sha256:b027fa25d84541be454e479d81b47b129526549f49b9a95022077c5adaf4edcc', content: second },
  ],
});

const questions = { questions: ['pay_plan', 'pay_criteria', 'promotion_criteria', 'hire_women', 'leadership', 'family_duties'] };
export const brEquityQuestionnaire = defineStatutoryDataset(br, {
  key: 'compensation.equity-questionnaire',
  labelKey: 'huvela.compensation.equity.questionnaire',
  versions: [{ version: '2026', validFrom: '2026-01-01', validTo: '2026-12-31', publishedAt: '2026-01-01', coverageUntil: '2026-12-31', sources: [faq], incomplete: 'huvela.compensation.equity.questionnaireSummary', hash: 'sha256:ff2f5a6f98b06f1b65e4dd9b33b51338d9b5054e3051ed06483c29bb4c3e8062', content: questions }],
});

const reporting: EquityReportingPort = {
  eligibility(establishment, workforce) {
    const counts = new Map<string, number>();
    let unknownInUnit = 0;
    for (const worker of workforce) {
      if (!['employee', 'apprentice'].includes(worker.kind) || ['111', '201', '202'].includes(worker.workerCategory ?? '')) continue;
      if (!worker.workerCategory || !worker.establishment) {
        if (!worker.establishment || worker.establishment === establishment) unknownInUnit += 1;
        continue;
      }
      counts.set(worker.establishment, (counts.get(worker.establishment) ?? 0) + 1);
    }
    const counted = counts.get(establishment) ?? 0;
    const sizes = [...counts.values()];
    return {
      state: counted >= 100 ? 'required' : counted + unknownInUnit >= 100 ? 'needs_review' : 'not_required',
      counted,
      entityWatch: sizes.every(size => size < 100) && sizes.reduce((total, size) => total + size, 0) >= 100,
    };
  },
  calendar: on => readDataset(brEquityCalendar, on),
  questionnaire: on => readDataset(brEquityQuestionnaire, on),
  previewSpec: () => ({ cohort: 'cbo_major_group', measures: ['contractual_median', 'actual_12m_mean'], minimum: 3 }),
  actionPlanDueOn: on => LocalDate.addDays(on, 90),
};

export const brEquityReporting = implementPort(br, equityReportingPort, reporting, {
  level: 'partial', notes: ['huvela.compensation.equity.internalPreviewUnavailable'],
});
