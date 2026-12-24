/**
 * The `rules` kernel module's facts in the shared demo story, through its entry point:
 *
 * - Company Policies: at the main Brazilian Legal Entity, an overtime premium of 60% that improves
 *   the legal floor of 50%; a same-month hour-bank policy at the logistics company; the Lisbon
 *   entity's overtime premium, which resolves from its policy alone on the `generic` pack.
 * - Collective Agreements, every name fictional (checked against a web search; the places "Vale do
 *   Corimbé", "Polo Aramiri" and "Serra do Juruaçu" do not exist) and every text written for the
 *   demo:
 *   - a CCT for the administrative staff of the São Paulo office, confirmed "applies", with typed
 *     clauses (overtime 70% then 75% retroacting to the start of the term, an hour bank of twelve
 *     months) and narrative ones on matters no parameter covers; the Manaus plant, listed in its
 *     scope to be checked, is confirmed "does not apply" (so the applicability grid shows every
 *     outcome); the intern's own decision is confirmed "does not apply";
 *   - the Manaus plant's metalworkers' CCT, expired and confirmed for its term, and its renewal,
 *     whose scope declares the category, left "uncertain" while a lawyer looks at it;
 *   - an ACT of the logistics company for Curitiba, proposed and waiting for a person, whose
 *     hour-bank clause is narrative (it forces review once confirmed);
 *   - an individual hour-bank agreement of a forklift operator in Curitiba, backed by the Acceptance
 *     the documents module's demo seeds.
 *
 * Read by `server/demo/seeds.ts`; never in the production bundle.
 */
import type { DemoSeed, DemoStory } from '../../demo';
import { acceptanceStatus } from '../documents';
import { HuvelaError } from '../errors';
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import { LocalDate } from '../time';
import {
  type AgreementDetail, type DecisionView, type PartyInput, addClause, approveClauseVersion, confirmApplicability, draftClauseVersion,
  proposeApplicability, registerAgreement, setCompanyPolicy,
} from '.';
import { decideForRelationship } from './applicability';
import { writeIndividualAgreement } from './individual';
import { ruleParameter } from './registry';

/** The `worktime.*` parameters the story's policies and clauses set, declared by `worktime` and registered at boot. */
const OVERTIME_PREMIUM = 'worktime.overtime_premium';
const HOUR_BANK_WINDOW = 'worktime.hour_bank_window';

const lastDayOf = (from: LocalDate, years: number) => LocalDate.addDays(LocalDate.addYears(from, years), -1);

interface ClauseSeed {
  readonly number: string;
  readonly title: string;
  readonly parameterKey?: string;
  readonly value?: string | number | null;
  readonly text: string;
}

/** Adds and approves each clause, in order. */
async function clauses(ctx: CommandContext, agreement: AgreementDetail, seeds: readonly ClauseSeed[]): Promise<AgreementDetail> {
  let current = agreement;
  for (const seed of seeds) {
    current = await addClause(ctx, { agreementId: current.id, number: seed.number, title: seed.title, parameterKey: seed.parameterKey ?? null, text: seed.text, value: seed.value ?? null });
    const added = current.clauses.find(clause => clause.number === seed.number && clause.agreementId === agreement.id)!;
    current = await approveClauseVersion(ctx, { versionId: added.draft!.id });
  }
  return current;
}

interface DemoOutcome {
  readonly outcome: 'does_not_apply' | 'uncertain';
  readonly evidence: string;
}

/** Proposes for every Establishment in scope and confirms each proposal as `choose` says, or as proposed. */
async function decide(ctx: CommandContext, agreementId: Id, choose: (decision: DecisionView) => DemoOutcome | null = () => null): Promise<void> {
  const proposed = await proposeApplicability(ctx, { agreementId });
  if (proposed.proposed.length === 0) return;
  await confirmApplicability(ctx, {
    decisions: proposed.proposed.map((decision) => {
      const chosen = choose(decision);
      return { decisionId: decision.id, outcome: chosen?.outcome ?? decision.proposed, evidence: chosen?.evidence ?? null };
    }),
  });
}

async function policies(ctx: CommandContext, story: DemoStory): Promise<void> {
  const from = story.date({ years: -1 });
  await setCompanyPolicy(ctx, {
    legalEntityId: story.legalEntity('legal-entity:taruvel-industria').id,
    parameterKey: OVERTIME_PREMIUM,
    from,
    value: '0.6',
    note: 'Política interna de horas extras: adicional de 60%',
  });
  await setCompanyPolicy(ctx, {
    legalEntityId: story.legalEntity('legal-entity:taruvel-logistica').id,
    parameterKey: HOUR_BANK_WINDOW,
    from,
    value: 1,
    note: 'Compensação de horas dentro do próprio mês',
  });
  await setCompanyPolicy(ctx, {
    legalEntityId: story.legalEntity('legal-entity:taruvel-europa').id,
    parameterKey: OVERTIME_PREMIUM,
    from,
    value: '0.25',
    note: 'Política interna de trabalho suplementar',
  });
}

async function saoPaulo(ctx: CommandContext, story: DemoStory): Promise<void> {
  const industria = story.legalEntity('legal-entity:taruvel-industria');
  const from = story.date({ months: -10 });
  const parties: PartyInput[] = [
    { role: 'worker_union', name: 'Sindicato dos Empregados Administrativos nas Indústrias do Vale do Corimbé', taxId: story.fictionalCnpj('rules:union:corimbe-workers') },
    { role: 'employer_union', name: 'Sindicato das Indústrias de Transformação do Vale do Corimbé', taxId: story.fictionalCnpj('rules:union:corimbe-employers') },
  ];
  const registered = await registerAgreement(ctx, {
    instrument: 'cct',
    title: 'CCT Administrativos da Indústria — Vale do Corimbé',
    registration: 'MR990101/DEMO',
    parties,
    validFrom: from,
    validTo: lastDayOf(from, 1),
    signedOn: LocalDate.addDays(from, 40),
    scope: [
      { legalEntityId: industria.id, establishmentId: story.establishment('establishment:sao-paulo').id },
      { legalEntityId: industria.id, establishmentId: story.establishment('establishment:manaus').id },
    ],
  });
  const agreement = await clauses(ctx, registered, [
    { number: 'Cláusula 3ª', title: 'Reajuste salarial', text: 'Os salários serão reajustados na data-base conforme índice negociado entre as partes. Texto fictício de demonstração.' },
    { number: 'Cláusula 7ª', title: 'Horas extraordinárias', parameterKey: OVERTIME_PREMIUM, value: '0.7', text: 'As horas extraordinárias serão remuneradas com adicional de 70% sobre a hora normal. Texto fictício de demonstração.' },
    { number: 'Cláusula 9ª', title: 'Banco de horas', parameterKey: HOUR_BANK_WINDOW, value: 12, text: 'Fica instituído banco de horas com compensação no prazo máximo de doze meses. Texto fictício de demonstração.' },
    { number: 'Cláusula 15ª', title: 'Participação nos lucros', text: 'As empresas negociarão programa de participação nos lucros com comissão de empregados. Texto fictício de demonstração.' },
  ]);
  // The Manaus plant was listed in the scope to be checked; the union's territorial base does not reach it.
  const plant = story.establishment('establishment:manaus').id;
  await decide(ctx, agreement.id, decision => (decision.establishmentId === plant
    ? { outcome: 'does_not_apply', evidence: 'A base territorial do sindicato não abrange Manaus; a fábrica segue o instrumento dos metalúrgicos.' }
    : null));
  // Where the people port does not answer from the cast (a test's empty port), the intern is unknown and left out.
  const intern = story.relationship(story.cases.intern);
  await decideForRelationship(ctx, {
    agreementId: agreement.id,
    relationshipId: intern.id,
    from: LocalDate.max(from, intern.start),
    outcome: 'does_not_apply',
    evidence: 'Estagiária: o termo de compromisso de estágio não é contrato de emprego.',
  }).catch((error: unknown) => {
    if (!HuvelaError.is(error, 'not_found')) throw error;
  });
  // A second version of the overtime clause, signed later, retroacts to the start of the term.
  const overtime = agreement.clauses.find(clause => clause.number === 'Cláusula 7ª')!;
  const drafted = await draftClauseVersion(ctx, {
    clauseId: overtime.id,
    text: 'Termo aditivo: as horas extraordinárias passam a ser remuneradas com adicional de 75%, com efeitos desde o início da vigência. Texto fictício de demonstração.',
    value: '0.75',
    effectFrom: from,
    note: 'Diferenças retroativas a apurar desde a data-base',
  });
  await approveClauseVersion(ctx, { versionId: drafted.clauses.find(clause => clause.id === overtime.id)!.draft!.id });
}

async function manaus(ctx: CommandContext, story: DemoStory): Promise<void> {
  const industria = story.legalEntity('legal-entity:taruvel-industria');
  const plant = story.establishment('establishment:manaus').id;
  const parties: PartyInput[] = [
    { role: 'worker_union', name: 'Sindicato dos Trabalhadores nas Indústrias Metalúrgicas do Polo Aramiri', taxId: story.fictionalCnpj('rules:union:aramiri-workers') },
    { role: 'employer_union', name: 'Sindicato das Indústrias Metalúrgicas e de Material Elétrico do Polo Aramiri', taxId: story.fictionalCnpj('rules:union:aramiri-employers') },
  ];
  const renewedFrom = story.date({ months: -10 });
  const earlierFrom = LocalDate.addYears(renewedFrom, -1);
  const earlier = await registerAgreement(ctx, {
    instrument: 'cct',
    title: 'CCT Metalúrgicos do Polo Aramiri — período anterior',
    registration: 'MR990087/DEMO',
    parties,
    validFrom: earlierFrom,
    validTo: LocalDate.addDays(renewedFrom, -1),
    scope: [{ legalEntityId: industria.id, establishmentId: plant }],
  });
  await clauses(ctx, earlier, [
    { number: 'Cláusula 8ª', title: 'Horas extraordinárias', parameterKey: OVERTIME_PREMIUM, value: '0.6', text: 'Adicional de 60% para as horas extraordinárias. Texto fictício de demonstração.' },
  ]);
  await decide(ctx, earlier.id);
  const renewed = await registerAgreement(ctx, {
    instrument: 'cct',
    title: 'CCT Metalúrgicos do Polo Aramiri — período atual',
    registration: 'MR990142/DEMO',
    parties,
    validFrom: renewedFrom,
    validTo: lastDayOf(renewedFrom, 1),
    predecessorId: earlier.id,
    scope: [{ legalEntityId: industria.id, establishmentId: plant, category: 'Metalúrgicos' }],
  });
  await clauses(ctx, renewed, [
    { number: 'Cláusula 8ª', title: 'Horas extraordinárias', parameterKey: OVERTIME_PREMIUM, value: '0.65', text: 'Adicional de 65% para as horas extraordinárias. Texto fictício de demonstração.' },
    { number: 'Cláusula 11ª', title: 'Turnos ininterruptos de revezamento', text: 'A jornada em turnos de revezamento observará escala acordada com a comissão de fábrica. Texto fictício de demonstração.' },
  ]);
  await decide(ctx, renewed.id, () => ({ outcome: 'uncertain', evidence: 'Aguardando parecer jurídico sobre o enquadramento dos empregados administrativos da fábrica.' }));
}

async function curitiba(ctx: CommandContext, story: DemoStory): Promise<void> {
  const logistica = story.legalEntity('legal-entity:taruvel-logistica');
  const from = story.date({ months: -4 });
  const registered = await registerAgreement(ctx, {
    instrument: 'act',
    title: 'ACT Taruvel Logística — Armazém CIC',
    parties: [
      { role: 'worker_union', name: 'Sindicato dos Trabalhadores em Transporte e Logística da Serra do Juruaçu', taxId: story.fictionalCnpj('rules:union:juruacu-workers') },
      { role: 'employer', name: logistica.legalName },
    ],
    validFrom: from,
    validTo: lastDayOf(from, 2),
    scope: [{ legalEntityId: logistica.id, establishmentId: story.establishment('establishment:curitiba').id }],
  });
  await clauses(ctx, registered, [
    { number: 'Cláusula 5ª', title: 'Horas extraordinárias', parameterKey: OVERTIME_PREMIUM, value: '0.6', text: 'Adicional de 60% para as horas extraordinárias. Texto fictício de demonstração.' },
    { number: 'Cláusula 6ª', title: 'Banco de horas', parameterKey: HOUR_BANK_WINDOW, value: null, text: 'A compensação de horas seguirá as regras que a comissão paritária vier a definir. Texto fictício de demonstração.' },
    { number: 'Cláusula 12ª', title: 'Auxílio-alimentação', text: 'A empresa fornecerá auxílio-alimentação nos dias trabalhados. Texto fictício de demonstração.' },
  ]);
  await proposeApplicability(ctx, { agreementId: registered.id });

  const operator = story.relationship('relationship:forklift-operator');
  const accepted = await acceptanceStatus(ctx, { requestId: story.id('documents:agreement:hour-bank:request') }).catch((error: unknown) => {
    if (HuvelaError.is(error, 'not_found')) return null;
    throw error;
  });
  if (accepted === null || accepted.acceptanceId === null) return;
  await writeIndividualAgreement(ctx, {
    relationshipId: operator.id,
    personId: operator.personId,
    legalEntityId: operator.legalEntityId,
    parameter: ruleParameter(HOUR_BANK_WINDOW),
    from: story.anchor,
    value: 6,
    acceptanceId: accepted.acceptanceId,
    note: 'Acordo individual escrito de banco de horas (seis meses)',
  });
}

export const demo: DemoSeed = {
  dependsOn: ['structure', 'documents'],
  async seed(ctx, story) {
    await policies(ctx, story);
    await saoPaulo(ctx, story);
    await manaus(ctx, story);
    await curitiba(ctx, story);
  },
};
