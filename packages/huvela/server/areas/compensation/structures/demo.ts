/**
 * Operation group `structures`'s part of the `compensation` area's demo, all through the group's
 * entry point with ids derived from story keys:
 *
 * - grades G1 to G9, the story's Jobs mapped to them (the marketing analyst left without a mapping,
 *   so one Job shows "no range"), with evaluation evidence on three mappings;
 * - `BR-SP` (São Paulo, BRL, monthly, divisor 220) with last year's version kept; `BR-MAO` derived
 *   from it at × 0.88 and published with explicit values; `BR-MAO-OPS`, a five-Step table for G1 to
 *   G3 at the Manaus plant; `PT-LIS` in euros with fourteen payments set by the Organization and its
 *   ranges shared with the person and with candidates; an intern stipend structure; the second
 *   Brazilian entity left without a structure;
 * - a draft uplift of `BR-SP` with its simulation, and a Pay Plan record.
 *
 * - With the base pay the story's hires carry, the worklists show the São Paulo
 *   administrative assistants below the G3 minimum and several analysts and developers above their
 *   maximum; one Off-cycle Pay Change brings an assistant to the minimum and waits on its route.
 *   It is proposed only where the loading user holds a Grant covering compensation planning on the
 *   person (the development owner does), so a load without one still succeeds.
 */
import { type DemoStory, asPersona } from '../../../demo';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { saveCompensationSettings } from './defaults-settings';
import { derive } from './domain/ranges';
import { deriveDraft, publishStructureVersion, saveStructureDraft, simulateDraft, upliftDraft } from './drafts';
import { mapJobToGrade, saveGrade } from './grades';
import { proposeOffCycleChange, submitOffCycleChange } from './off-cycle';
import { savePayPlan } from './pay-plans';
import type { RangeContent, StructureContent } from './schema';
import { saveStructure, setRangeAudiences } from './structures';

const GRADES = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9'] as const;
type Grade = (typeof GRADES)[number];

/** The grade of each story Job; the marketing analyst and the shift leader have none. */
const JOB_GRADES: Readonly<Record<string, Grade>> = {
  'job:industrial-apprentice': 'G1',
  'job:production-operator': 'G2',
  'job:forklift-operator': 'G2',
  'job:maintenance-technician': 'G3',
  'job:administrative-assistant': 'G3',
  'job:quality-analyst': 'G4',
  'job:hr-analyst': 'G4',
  'job:payroll-analyst': 'G4',
  'job:sales-representative': 'G4',
  'job:accountant': 'G5',
  'job:software-developer': 'G5',
  'job:coordinator': 'G6',
  'job:manager': 'G7',
  'job:director': 'G8',
  'job:chief-executive': 'G9',
};

/** The evaluation evidence recorded on three mappings. */
const EVIDENCE: Readonly<Record<string, { method: 'point_factor' | 'classification' | 'market_pricing'; result: string | null; note: string }>> = {
  'job:quality-analyst': { method: 'point_factor', result: '412 pontos', note: 'Avaliação pelo comitê de cargos com a tabela de fatores do plano.' },
  'job:maintenance-technician': { method: 'classification', result: 'Classe C', note: 'Enquadrado pela descrição de classe do plano de cargos.' },
  'job:accountant': { method: 'market_pricing', result: null, note: 'Comparado com a mediana de mercado para contadores plenos (pesquisa fictícia).' },
};

/** São Paulo, this year: minimum, midpoint, maximum per grade (BRL, monthly, 44 hours). */
const SAO_PAULO: Readonly<Record<Grade, readonly [string, string, string]>> = {
  G1: ['1900.00', '2200.00', '2500.00'],
  G2: ['2300.00', '2700.00', '3100.00'],
  G3: ['3400.00', '3900.00', '4400.00'],
  G4: ['4500.00', '5400.00', '6300.00'],
  G5: ['6800.00', '8200.00', '9600.00'],
  G6: ['9000.00', '10800.00', '12600.00'],
  G7: ['13000.00', '15600.00', '18200.00'],
  G8: ['20000.00', '24000.00', '28000.00'],
  G9: ['30000.00', '37500.00', '45000.00'],
};

/** The Manaus plant's Step table for G1 to G3 (five Steps, first the minimum and last the maximum). */
const MANAUS_STEPS: Readonly<Partial<Record<Grade, readonly string[]>>> = {
  G1: ['1750.00', '1850.00', '1950.00', '2050.00', '2150.00'],
  G2: ['2100.00', '2250.00', '2400.00', '2550.00', '2700.00'],
  G3: ['2700.00', '2900.00', '3100.00', '3300.00', '3500.00'],
};

/** Lisbon (EUR, monthly, 40 hours, fourteen payments): the grades of Europe Sales. */
const LISBOA: Readonly<Partial<Record<Grade, readonly [string, string, string]>>> = {
  G4: ['2200.00', '2600.00', '3000.00'],
  G5: ['3000.00', '3600.00', '4200.00'],
  G6: ['3800.00', '4500.00', '5200.00'],
  G7: ['5000.00', '6000.00', '7000.00'],
};

/** The intern stipend (BRL, monthly, 30 hours). */
const STIPEND: Readonly<Partial<Record<Grade, readonly [string, string, string]>>> = {
  G1: ['1300.00', '1450.00', '1600.00'],
  G3: ['1500.00', '1700.00', '1900.00'],
  G4: ['1800.00', '2000.00', '2200.00'],
};

function content(story: DemoStory, table: Readonly<Partial<Record<Grade, readonly [string, string, string]>>>): StructureContent {
  const ranges: RangeContent[] = [];
  for (const grade of GRADES) {
    const values = table[grade];
    if (values) ranges.push({ gradeId: story.id(`compensation:grade:${grade}`), min: values[0], midpoint: values[1], max: values[2], steps: [] });
  }
  return { ranges };
}

function stepContent(story: DemoStory): StructureContent {
  const ranges: RangeContent[] = [];
  for (const grade of GRADES) {
    const steps = MANAUS_STEPS[grade];
    if (!steps) continue;
    ranges.push({
      gradeId: story.id(`compensation:grade:${grade}`),
      min: steps[0]!,
      midpoint: steps[2]!,
      max: steps[steps.length - 1]!,
      steps: steps.map((value, index) => ({ code: `S${index + 1}`, value })),
    });
  }
  return { ranges };
}

/** Creates a draft with the given content and publishes it. */
async function publish(ctx: CommandContext, story: DemoStory, input: { key: string; structureId: Id; name: string; validFrom: ReturnType<DemoStory['date']>; content: StructureContent }): Promise<void> {
  const draft = await saveStructureDraft(ctx, { newId: story.id(`compensation:draft:${input.key}`), structureId: input.structureId, name: input.name, validFrom: input.validFrom, content: input.content });
  await publishStructureVersion(ctx, { id: draft.id }, { expectedVersion: draft.version });
}

/**
 * The Off-cycle Pay Change of the story: the finance assistant in São Paulo, below the G3 minimum,
 * brought to it next month and sent to its route. Skipped when the person is not in the load (a seed
 * run without the people area) or the loading user may not propose it.
 */
async function seedOffCycleChange(ctx: CommandContext, story: DemoStory): Promise<void> {
  const relationship = story.relationships.find(item => item.key === 'relationship:finance-assistant');
  if (!relationship || !(await people(ctx).employment(ctx, { relationshipId: relationship.id }))) return;
  try {
    const draft = await proposeOffCycleChange(ctx, {
      newId: story.id('compensation:off-cycle:finance-assistant'),
      relationshipId: relationship.id,
      effectiveDate: story.date({ months: 1 }),
      reasonCode: null,
      basePay: { amount: SAO_PAULO.G3[0], payUnit: 'monthly' },
      justification: 'Enquadramento no mínimo da faixa G3 da tabela vigente de São Paulo, antes do ciclo anual.',
    });
    await submitOffCycleChange(ctx, { id: draft.id }, { expectedVersion: draft.version });
  }
  catch (error) {
    if (error instanceof HuvelaError && (error.code === 'no_access' || error.code === 'domain_rule_violated')) return;
    throw error;
  }
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const founded = story.date({ years: -3 });
    for (const [index, code] of GRADES.entries()) {
      await saveGrade(ctx, { newId: story.id(`compensation:grade:${code}`), code, name: `Grau ${index + 1}`, sort: (index + 1) * 10, activeFrom: founded });
    }
    for (const job of story.jobs) {
      const grade = JOB_GRADES[job.key];
      if (!grade) continue;
      const evidence = EVIDENCE[job.key];
      await mapJobToGrade(ctx, {
        jobId: job.id,
        gradeId: story.id(`compensation:grade:${grade}`),
        validFrom: founded,
        method: evidence?.method ?? 'classification',
        result: evidence?.result ?? null,
        evaluatedOn: evidence ? story.date({ years: -3, months: -1 }) : null,
        note: evidence?.note ?? null,
      });
    }

    const industria = story.legalEntity('legal-entity:taruvel-industria').id;
    const europa = story.legalEntity('legal-entity:taruvel-europa').id;
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.compensation.configure'] }, as =>
      saveCompensationSettings(as, { overBudget: 'require_exception_stage', minimum: 5, managerEntities: [industria],
        letter: { title: 'Revisão salarial do Grupo Taruvel', introduction: '', closing: '' } }, { expectedVersion: 0 }));
    const saoPaulo = story.establishment('establishment:sao-paulo').id;
    const manaus = story.establishment('establishment:manaus').id;
    const plant = story.workLocations.find(location => location.key === 'work-location:manaus-plant')!.id;
    const lastYear = story.date({ years: -1, months: -1 });
    const thisYear = story.date({ months: -1 });

    // São Paulo: last year's version (5% lower) kept, this year's in force.
    const sp = await saveStructure(ctx, {
      newId: story.id('compensation:structure:br-sp'),
      code: 'BR-SP',
      name: 'São Paulo',
      currency: 'BRL',
      basis: 'monthly',
      referenceWeeklyHours: '44',
      scope: { legalEntityIds: [industria], establishmentIds: [saoPaulo], workLocationIds: [], kinds: ['employee'] },
    });
    const current = content(story, SAO_PAULO);
    await publish(ctx, story, { key: 'br-sp-last-year', structureId: sp.id, name: 'Tabela do ano passado', validFrom: lastYear, content: derive(current, { factor: '0.952', rounding: { places: 2, multiple: '10' } }) });
    await publish(ctx, story, { key: 'br-sp-this-year', structureId: sp.id, name: 'Tabela vigente', validFrom: thisYear, content: current });
    const spNow = await setRangeAudiences(ctx, { id: sp.id, audiences: ['managers_for_reports'] }, { expectedVersion: sp.version + 2 });

    // Manaus: derived from São Paulo at × 0.88, published with explicit values.
    const mao = await saveStructure(ctx, {
      newId: story.id('compensation:structure:br-mao'),
      code: 'BR-MAO',
      name: 'Manaus',
      currency: 'BRL',
      basis: 'monthly',
      referenceWeeklyHours: '44',
      scope: { legalEntityIds: [industria], establishmentIds: [manaus], workLocationIds: [], kinds: ['employee'] },
    });
    const derived = await deriveDraft(ctx, {
      newId: story.id('compensation:draft:br-mao'),
      structureId: mao.id,
      sourceStructureId: sp.id,
      sourceOn: thisYear,
      factor: '0.88',
      rounding: { places: 2, multiple: '10' },
      name: 'Derivada de São Paulo × 0,88',
      validFrom: thisYear,
    });
    await publishStructureVersion(ctx, { id: derived.id }, { expectedVersion: derived.version });

    // The Manaus plant floor: a Step table for G1 to G3, more specific than BR-MAO.
    const ops = await saveStructure(ctx, {
      newId: story.id('compensation:structure:br-mao-ops'),
      code: 'BR-MAO-OPS',
      name: 'Manaus — chão de fábrica',
      currency: 'BRL',
      basis: 'monthly',
      referenceWeeklyHours: '44',
      stepEnforcement: 'exact',
      scope: { legalEntityIds: [industria], establishmentIds: [manaus], workLocationIds: [plant], kinds: ['employee'] },
    });
    await publish(ctx, story, { key: 'br-mao-ops', structureId: ops.id, name: 'Tabela de steps da fábrica', validFrom: thisYear, content: stepContent(story) });

    // Lisbon: euros, fourteen payments set by the Organization, ranges shared with the person and candidates.
    const lis = await saveStructure(ctx, {
      newId: story.id('compensation:structure:pt-lis'),
      code: 'PT-LIS',
      name: 'Lisboa',
      currency: 'EUR',
      basis: 'monthly',
      referenceWeeklyHours: '40',
      paymentsPerYear: 14,
      scope: { legalEntityIds: [europa], establishmentIds: [], workLocationIds: [], kinds: ['employee'] },
    });
    await publish(ctx, story, { key: 'pt-lis', structureId: lis.id, name: 'Tabela de Lisboa', validFrom: thisYear, content: content(story, LISBOA) });
    await setRangeAudiences(ctx, { id: lis.id, audiences: ['own_range', 'candidates'] }, { expectedVersion: lis.version + 1 });

    // Interns: their own structure, scoped to the kind.
    const interns = await saveStructure(ctx, {
      newId: story.id('compensation:structure:br-est'),
      code: 'BR-EST',
      name: 'Bolsa de estágio',
      currency: 'BRL',
      basis: 'monthly',
      referenceWeeklyHours: '30',
      scope: { legalEntityIds: [industria], establishmentIds: [], workLocationIds: [], kinds: ['intern'] },
    });
    await publish(ctx, story, { key: 'br-est', structureId: interns.id, name: 'Bolsas vigentes', validFrom: thisYear, content: content(story, STIPEND) });

    // A draft uplift of São Paulo for next year, simulated.
    const draft = await saveStructureDraft(ctx, {
      newId: story.id('compensation:draft:br-sp-next-year'),
      structureId: sp.id,
      name: 'Proposta de reajuste da tabela',
      validFrom: story.date({ months: 5 }),
    });
    const uplifted = await upliftDraft(ctx, { id: draft.id, percent: '5', overrides: { [story.id('compensation:grade:G1')]: '7' }, rounding: { places: 2, multiple: '10' } }, { expectedVersion: draft.version });
    await simulateDraft(ctx, { id: draft.id }, { expectedVersion: uplifted.version });

    // The Pay Plan record (its regulation Document is added when the documents part of the demo can store one).
    await savePayPlan(ctx, {
      newId: story.id('compensation:pay-plan:taruvel'),
      name: 'Plano de Cargos e Salários Taruvel',
      instrument: 'internal_rule',
      adoptedOn: story.date({ years: -3 }),
      promotionCriteria: 'merit',
      visibleToEmployees: true,
      structureIds: [spNow.id, mao.id, ops.id],
      note: 'Regulamento interno fictício aprovado pela diretoria; promoções por mérito, avaliadas uma vez por ano.',
    });

    await asPersona(ctx, {
      story, persona: 'administrator', permissions: ['huvela.pay_reviews.manage', 'huvela.compensation.view', 'huvela.compensation.read', 'huvela.compensation_planning.read'],
    }, as => seedOffCycleChange(as, story));
  },
};
