/**
 * The `documents` kernel module's facts in the shared demo story: Documents for several cast
 * members, so "My documents" and the document lists have something to show. The employee persona
 * has an employment contract in two versions (the second corrects the first), a proof of address
 * that expired last month, a training certificate expiring soon and an open request for an
 * education certificate; the manager and the HR generalist have their contracts, and the HR
 * generalist an occupational health certificate (a sensitive class). Every file is a tiny fictional
 * PDF placeholder.
 *
 * It also has a Policy Document (a code of conduct of the employee persona's Legal Entity)
 * whose member list is that entity's current employees: about half accepted it (the manager and the
 * HR generalist among them), the rest, the employee persona included, still have it pending; and
 * an employment-declaration template with one declaration generated for the employee persona.
 *
 * An individual hour-bank agreement of a forklift operator at the logistics company,
 * accepted with the agreed value of six months: the rules module's demo records the individual
 * agreement it backs (request id `documents:agreement:hour-bank:request`). The Acceptances
 * are written through the module's evidence writer with a fictional Host User per person, since
 * the loader has no session of theirs. There are also the contract amendment of the transfer to
 * Manaus, accepted, with the Movement as its subject, and the amendment of a plant
 * operator's pending contract change, still waiting for her Acceptance.
 *
 * The paper and ceremony paths: the forklift operator's Term of Responsibility for
 * a data collector, signed on paper and recorded on their behalf with the scan; their protective
 * equipment card, which they refused to sign, recorded with a note and two witnesses; two texts the
 * employee persona confirmed in one ceremony (the uniform guide and the locker rules); and the
 * employee persona's NR-35 certificate with its Required Signers: the worker, still pending in the
 * app, and the training entity, signed on paper. Written through the module's own write path with
 * the story's anchors, because the demo loader holds no Grant to pass the access check with; each
 * write records the audit event of the command it stands for.
 *
 * The plant's safety rules are a Policy Document of the Manaus plant's Legal Entity
 * whose member list is taken from the saved Audience "Fábrica Manaus" (the `audience` demo): its
 * members on the day were stored at publication and asked to accept; nobody accepted yet.
 *
 * The systems and equipment policy of the employee persona's Legal Entity comes in two
 * versions, with people in every follow-up state the HR page can show (see `systemsPolicy`). Read by
 * `server/demo/seeds.ts`; never in the production bundle.
 */
import { and, eq } from 'drizzle-orm';
import type { DemoPersona, DemoSeed, DemoStory } from '../../demo';
import { namedAudiences } from '../audience';
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import { type NewDocument, addVersion, auditStored, auditVersionAdded, createDocument, lockDocument } from './documents';
import { type NewAcceptanceRequest, auditAccepted, auditRequested, openAcceptanceRequest, recordAcceptance, withdrawRequest } from './acceptance';
import { writeOnBehalf } from './on-behalf';
import { requireSignersFor } from './signers';
import { audienceMembers, auditPolicyCreated, openPolicy, republishPolicy } from './policies';
import { auditRequestCreated, openRequest } from './requests';
import { acceptanceRequest, documentSigner } from './schema';
import { auditGenerated, auditTemplateCreated, generateFrom, newTemplate } from './templates';

/** A one-page PDF whose only content is a line of fictional text. */
function placeholderPdf(text: string): Uint8Array {
  const line = text.replace(/[()\\]/g, '');
  const stream = `BT /F1 14 Tf 72 720 Td (${line}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

const file = (name: string, text: string) => ({ name, bytes: placeholderPdf(`${text} - documento ficticio de demonstracao`) });

// The demo loader holds no Grant to pass the commands' access checks with, so the seed writes
// through the module's own write path and records, beside each write, the audit event of the
// command it stands for.

/** A Document with its first version, audited as `storeDocument` (or `submitOwnDocument`) audits it. */
async function stored(ctx: CommandContext, input: NewDocument) {
  const created = await createDocument(ctx, input);
  await auditStored(ctx, created, { byOwner: input.byOwner ?? false });
  return created;
}

/** An Acceptance Request, audited as `requestAcceptance` audits it. */
async function asked(ctx: CommandContext, input: NewAcceptanceRequest) {
  const opened = await openAcceptanceRequest(ctx, input);
  if (opened.created) await auditRequested(ctx, opened.row);
  return opened;
}

/** An Acceptance of a pending request, audited as `acceptDocument` (or `acceptBundle`, in a ceremony) audits it. */
async function accepted(ctx: CommandContext, row: Parameters<typeof recordAcceptance>[1], input: Parameters<typeof recordAcceptance>[2]) {
  const done = await recordAcceptance(ctx, row, input);
  await auditAccepted(ctx, row, done.id, { bundled: Boolean(input.bundle) });
  return done;
}

function anchorsOf(story: DemoStory, persona: DemoPersona) {
  const relationship = story.relationship(persona.relationshipKey);
  return { personId: persona.personId, relationshipId: relationship.id, legalEntityId: relationship.legalEntityId };
}

async function contract(ctx: CommandContext, story: DemoStory, persona: DemoPersona, key: string) {
  return stored(ctx, {
    id: story.id(`documents:${key}:contract`),
    type: 'employment_contract',
    anchors: anchorsOf(story, persona),
    dataClass: 'employment',
    title: 'Contrato de trabalho',
    file: file('contrato-de-trabalho.pdf', 'Contrato de trabalho'),
    issue: true,
  });
}

const CODE_OF_CONDUCT = [
  'Este código de conduta vale para todas as pessoas que trabalham no grupo.',
  'Tratamos colegas, clientes e fornecedores com respeito. Assédio moral ou sexual e discriminação de qualquer natureza não são tolerados.',
  'Conflitos de interesse são comunicados ao gestor imediato antes de qualquer decisão.',
  'Relatos podem ser feitos pelo canal de ética, de forma identificada ou anônima, sem retaliação.',
  'Texto fictício de demonstração.',
].join('\n\n');

const EMPLOYMENT_DECLARATION = [
  'Declaramos, para os devidos fins, que {{ person.name }} mantém vínculo de emprego com a {{ legal_entity.name }}.',
  'Emitida em {{ document.date }}.',
  'Texto fictício de demonstração.',
].join('\n\n');

/** A policy for the employee persona's Legal Entity, accepted by about half of its employees. */
async function policy(ctx: CommandContext, story: DemoStory): Promise<void> {
  const employee = story.persona('employee');
  const legalEntityId = story.relationship(employee.relationshipKey).legalEntityId;
  const personas = new Set(story.personas.map(persona => persona.relationshipKey));
  const members = story.relationships
    .filter(item => item.legalEntityId === legalEntityId && item.kind === 'employee' && item.end === null)
    .sort((a, b) => Number(personas.has(b.key)) - Number(personas.has(a.key)) || a.key.localeCompare(b.key))
    .slice(0, 12);
  const opened = await openPolicy(ctx, {
    id: story.id('documents:policy:code-of-conduct'),
    documentId: story.id('documents:policy:code-of-conduct:document'),
    legalEntityId,
    title: 'Código de conduta',
    text: CODE_OF_CONDUCT,
    members: members.map(item => ({ personId: item.personId, relationshipId: item.id, legalEntityId: item.legalEntityId })),
  });
  await auditPolicyCreated(ctx, opened);
  const accepting = new Set([story.persona('manager').personId, story.persona('hr_generalist').personId]);
  members.forEach((item, index) => {
    if (index % 2 === 1 && item.personId !== employee.personId) accepting.add(item.personId);
  });
  const requests = await ctx.tx.select().from(acceptanceRequest).where(eq(acceptanceRequest.policyId, opened.policy.id));
  for (const request of requests) {
    if (!accepting.has(request.personId)) continue;
    await accepted(ctx, request, { hostUserId: `demo-seed:${request.personId}`, locale: 'pt-br' });
  }
}

const SYSTEMS_POLICY_V1 = [
  'Use as senhas e os acessos aos sistemas da empresa apenas para o seu trabalho e nunca os compartilhe.',
  'Bloqueie a tela ao se afastar do computador.',
  'Texto fictício de demonstração.',
].join('\n\n');

const SYSTEMS_POLICY_V2 = [
  'Use as senhas e os acessos aos sistemas da empresa apenas para o seu trabalho e nunca os compartilhe.',
  'Bloqueie a tela ao se afastar do computador.',
  'O celular corporativo é de uso profissional; instale apenas os aplicativos autorizados pela TI.',
  'Texto fictício de demonstração.',
].join('\n\n');

/**
 * The systems and equipment policy of the employee persona's Legal Entity, in two versions, so the
 * HR follow-up has people in every state it can show today: on version 2 every persona but the
 * employee and two colleagues accepted; the employee persona, who signs in, is pending; colleagues
 * with no Host User cannot accept in the app; one colleague's request for version 2 was withdrawn,
 * so it does not apply to them, and one colleague joined after version 2, so version 1 does not
 * apply to them. Nobody is "kiosk only": the `devices` module has no worker PIN yet.
 */
async function systemsPolicy(ctx: CommandContext, story: DemoStory): Promise<void> {
  const employee = story.persona('employee');
  const legalEntityId = story.relationship(employee.relationshipKey).legalEntityId;
  const personas = new Set(story.personas.map(persona => persona.relationshipKey));
  const employees = story.relationships
    .filter(item => item.legalEntityId === legalEntityId && item.kind === 'employee' && item.end === null)
    .sort((a, b) => Number(personas.has(b.key)) - Number(personas.has(a.key)) || a.key.localeCompare(b.key));
  const asMember = (item: typeof employees[number]) => ({ personId: item.personId, relationshipId: item.id, legalEntityId: item.legalEntityId });
  const members = employees.slice(0, 10);
  const opened = await openPolicy(ctx, {
    id: story.id('documents:policy:systems'),
    documentId: story.id('documents:policy:systems:document'),
    legalEntityId,
    title: 'Política de uso de sistemas e equipamentos',
    text: SYSTEMS_POLICY_V1,
    members: members.map(asMember),
  });
  await auditPolicyCreated(ctx, opened);
  const manager = story.persona('manager').personId;
  const hr = story.persona('hr_generalist').personId;
  // Colleagues who are not personas: none of them has a Host User to sign in with.
  const others = members.filter(item => !personas.has(item.key)).map(item => item.personId);
  const acceptAll = async (versionId: Id, people: ReadonlySet<Id>) => {
    const requests = await ctx.tx.select().from(acceptanceRequest)
      .where(and(eq(acceptanceRequest.policyId, opened.policy.id), eq(acceptanceRequest.versionId, versionId), eq(acceptanceRequest.state, 'pending')));
    for (const request of requests) {
      if (people.has(request.personId)) await accepted(ctx, request, { hostUserId: `demo-seed:${request.personId}`, locale: 'pt-br' });
    }
  };
  await acceptAll(opened.versionId, new Set([manager, hr, employee.personId, ...others.slice(0, 3)]));
  const second = await republishPolicy(ctx, {
    policyId: opened.policy.id,
    text: SYSTEMS_POLICY_V2,
    reason: 'Inclusão das regras de uso do celular corporativo.',
    join: employees.slice(10, 11).map(asMember),
  });
  // Every persona but the employee accepted version 2, so the employee persona is the one who signs in and is still pending.
  const personaIds = story.personas.map(persona => persona.personId).filter(personId => personId !== employee.personId);
  await acceptAll(second.versionId, new Set([...personaIds, ...others.slice(0, 2)]));
  const withdrawn = others.length > 2 ? others[others.length - 1] : undefined;
  const [request] = withdrawn
    ? await ctx.tx.select().from(acceptanceRequest)
        .where(and(eq(acceptanceRequest.policyId, opened.policy.id), eq(acceptanceRequest.versionId, second.versionId), eq(acceptanceRequest.personId, withdrawn), eq(acceptanceRequest.state, 'pending')))
    : [];
  if (request) await withdrawRequest(ctx, request, 'Afastado do posto que usa os sistemas da fábrica.');
}

const PLANT_SAFETY_RULES = [
  'Use sempre os equipamentos de proteção indicados para o seu posto.',
  'Respeite as faixas de pedestres e as áreas de circulação de empilhadeiras.',
  'Comunique qualquer quase acidente à sua liderança no mesmo turno.',
  'Texto fictício de demonstração.',
].join('\n\n');

/**
 * The Manaus plant's safety rules, published to the members of the saved Audience "Fábrica Manaus".
 * The `audience` seed runs first in the list's order; a load without it (a test that seeds a few
 * modules) has no such Audience and gets no such policy, so the seed does not depend on it.
 */
async function plantSafetyRules(ctx: CommandContext, story: DemoStory): Promise<void> {
  const { items } = await namedAudiences(ctx, {});
  const plant = items.find(item => item.name === 'Fábrica Manaus');
  if (!plant) return;
  const legalEntityId = story.establishment('establishment:manaus').legalEntityId;
  const audience = { audienceId: plant.id, version: plant.latestVersion };
  const opened = await openPolicy(ctx, {
    id: story.id('documents:policy:plant-safety'),
    documentId: story.id('documents:policy:plant-safety:document'),
    legalEntityId,
    title: 'Regras de segurança da fábrica',
    text: PLANT_SAFETY_RULES,
    members: await audienceMembers(ctx, { legalEntityId }, audience),
    audience,
  });
  await auditPolicyCreated(ctx, opened);
}

/** An employment-declaration template with one declaration generated for the employee persona. */
async function template(ctx: CommandContext, story: DemoStory): Promise<void> {
  const created = await newTemplate(ctx, {
    id: story.id('documents:template:employment-declaration'),
    versionId: story.id('documents:template:employment-declaration:v1'),
    code: 'employment_declaration',
    name: 'Declaração de vínculo',
    dataClass: 'employment',
    title: 'Declaração de vínculo',
    body: EMPLOYMENT_DECLARATION,
  });
  await auditTemplateCreated(ctx, created);
  const anchors = anchorsOf(story, story.persona('employee'));
  const generated = await generateFrom(ctx, {
    id: story.id('documents:template:employment-declaration:employee'),
    template: created.template,
    version: created.version,
    anchors,
    values: {},
    language: 'pt-BR',
  });
  await auditGenerated(ctx, generated, { anchors, templateVersionId: created.version.id });
}

/** An individual hour-bank agreement (CLT art. 59, §5º), accepted with its agreed value: six months. */
async function hourBankAgreement(ctx: CommandContext, story: DemoStory): Promise<void> {
  const relationship = story.relationship('relationship:forklift-operator');
  const anchors = { personId: relationship.personId, relationshipId: relationship.id, legalEntityId: relationship.legalEntityId };
  const created = await stored(ctx, {
    id: story.id('documents:agreement:hour-bank'),
    type: 'other',
    anchors,
    dataClass: 'employment',
    title: 'Acordo individual de banco de horas',
    file: file('acordo-banco-de-horas.pdf', 'Acordo individual de banco de horas - compensacao em ate seis meses'),
    issue: true,
  });
  const { row } = await asked(ctx, {
    id: story.id('documents:agreement:hour-bank:request'),
    document: created.document,
    person: anchors,
    level: 'simple_signature',
    agreedValue: '6',
  });
  await accepted(ctx, row, { hostUserId: `demo-seed:${relationship.personId}`, locale: 'pt-br' });
}

/**
 * The contract amendment of the story's transfer to Manaus, accepted by the person: the Movement
 * the people area applies with the same id lists it as its Document and its Acceptance.
 */
async function transferAmendment(ctx: CommandContext, story: DemoStory): Promise<void> {
  const movement = story.movements.find(item => item.key === story.cases.futureTransferToManaus);
  if (!movement) return;
  const relationship = story.relationship(movement.relationshipKey);
  const anchors = { personId: relationship.personId, relationshipId: relationship.id, legalEntityId: relationship.legalEntityId };
  const created = await stored(ctx, {
    id: story.id('documents:transfer-to-manaus:amendment'),
    type: 'contract_amendment',
    anchors,
    subject: { kind: 'movement', id: movement.id },
    dataClass: 'employment',
    title: 'Aditivo contratual: transferência para Manaus',
    file: file('aditivo-transferencia-manaus.pdf', 'Aditivo contratual - transferencia para a unidade de Manaus'),
    issue: true,
  });
  const { row } = await asked(ctx, {
    id: story.id('documents:transfer-to-manaus:request'),
    document: created.document,
    person: anchors,
    subject: { kind: 'movement', id: movement.id },
  });
  await accepted(ctx, row, { hostUserId: `demo-seed:${relationship.personId}`, locale: 'pt-br' });
}

/**
 * The contract amendment of a plant operator's contract change (fewer weekly hours), which the
 * Brazil pack's review asks her to accept (CLT art. 468): the people area's demo drafts and submits
 * the Movement with the same id, which waits for this Acceptance.
 */
async function pendingAmendment(ctx: CommandContext, story: DemoStory): Promise<void> {
  const relationship = story.relationships.find(item => item.key === 'relationship:operator-5');
  if (!relationship) return;
  const movementId = story.id('people-pack-br:pending-contract-change');
  const anchors = { personId: relationship.personId, relationshipId: relationship.id, legalEntityId: relationship.legalEntityId };
  const created = await stored(ctx, {
    id: story.id('documents:pending-contract-change:amendment'),
    type: 'contract_amendment',
    anchors,
    subject: { kind: 'movement', id: movementId },
    dataClass: 'employment',
    title: 'Aditivo contratual: redução da jornada semanal para 40 horas',
    file: file('aditivo-reducao-jornada.pdf', 'Aditivo contratual - jornada semanal de 40 horas'),
    issue: true,
  });
  await asked(ctx, {
    id: story.id('documents:pending-contract-change:request'),
    document: created.document,
    person: anchors,
    subject: { kind: 'movement', id: movementId },
  });
}

/** A Document of a relationship with an Acceptance asked of its Person, both with story ids. */
async function askedOf(ctx: CommandContext, story: DemoStory, input: { key: string; relationshipKey: string; title: string; fileName: string; level: 'acknowledgement' | 'simple_signature' }) {
  const relationship = story.relationship(input.relationshipKey);
  const anchors = { personId: relationship.personId, relationshipId: relationship.id, legalEntityId: relationship.legalEntityId };
  const created = await stored(ctx, {
    id: story.id(`documents:${input.key}`),
    type: 'other',
    anchors,
    dataClass: 'employment',
    title: input.title,
    file: file(input.fileName, input.title),
    issue: true,
  });
  const { row } = await asked(ctx, { id: story.id(`documents:${input.key}:request`), document: created.document, person: anchors, level: input.level });
  return row;
}

/** Paper signatures, a refusal, a ceremony and a certificate with Required Signers. */
async function paperAndCeremonies(ctx: CommandContext, story: DemoStory, certificateId: string): Promise<void> {
  const term = await askedOf(ctx, story, {
    key: 'forklift-operator:term',
    relationshipKey: 'relationship:forklift-operator',
    title: 'Termo de responsabilidade: coletor de dados',
    fileName: 'termo-coletor.pdf',
    level: 'simple_signature',
  });
  await writeOnBehalf(ctx, [{ kind: 'request', row: term }], {
    outcome: 'signed',
    signedDocument: { file: file('termo-coletor-assinado.pdf', 'Termo de responsabilidade assinado a mao e digitalizado'), title: 'Termo assinado (digitalizado)' },
    signedOn: story.date({ days: -3 }),
    witnesses: [],
  });
  const card = await askedOf(ctx, story, {
    key: 'forklift-operator:ppe-card',
    relationshipKey: 'relationship:forklift-operator',
    title: 'Ficha de EPI: luvas e protetor auricular',
    fileName: 'ficha-epi.pdf',
    level: 'acknowledgement',
  });
  await writeOnBehalf(ctx, [{ kind: 'request', row: card }], {
    outcome: 'refused',
    note: 'Recebeu os itens, mas disse que só assina a ficha depois de falar com o sindicato.',
    witnesses: ['Encarregado do almoxarifado', 'Técnico de segurança do turno'],
    signedOn: story.date({ days: -1 }),
  });
  const employee = story.persona('employee');
  const guide = await askedOf(ctx, story, { key: 'employee:uniform-guide', relationshipKey: employee.relationshipKey, title: 'Guia de uso do uniforme', fileName: 'guia-uniforme.pdf', level: 'acknowledgement' });
  const lockers = await askedOf(ctx, story, { key: 'employee:locker-rules', relationshipKey: employee.relationshipKey, title: 'Regras do vestiário e armários', fileName: 'regras-vestiario.pdf', level: 'acknowledgement' });
  const bundle = { id: story.id('documents:employee:ceremony'), hash: null };
  for (const row of [guide, lockers]) await accepted(ctx, row, { hostUserId: `demo-seed:${employee.personId}`, locale: 'pt-br', bundle });

  const certificate = await lockDocument(ctx, certificateId);
  const states = await requireSignersFor(ctx, {
    versionId: certificate.currentVersionId!,
    signers: [
      { role: 'worker', personId: employee.personId },
      { role: 'training_entity', external: { name: 'Centro de Treinamento Altura Segura (fictício)' } },
    ],
  });
  const entity = states.signers.find(signer => signer.role === 'training_entity')!;
  const [row] = await ctx.tx.select().from(documentSigner).where(eq(documentSigner.id, entity.id));
  await writeOnBehalf(ctx, [{ kind: 'signer', row: row! }], {
    outcome: 'signed',
    signedDocument: { file: file('certificado-nr35-assinado.pdf', 'Certificado NR-35 assinado pelo centro de treinamento'), title: 'Certificado NR-35 assinado' },
    signedOn: story.date({ days: -5 }),
  });
}

export const demo: DemoSeed = {
  dependsOn: ['structure'],
  async seed(ctx, story) {
    const employee = story.persona('employee');
    const anchors = anchorsOf(story, employee);

    const created = await contract(ctx, story, employee, 'employee');
    const reason = 'Data de admissão corrigida conforme o registro.';
    const corrected = await addVersion(ctx, await lockDocument(ctx, created.document.id), {
      file: file('contrato-de-trabalho-v2.pdf', 'Contrato de trabalho - versao corrigida'),
      reason,
      issue: true,
    });
    await auditVersionAdded(ctx, corrected, reason);

    await stored(ctx, {
      id: story.id('documents:employee:address'),
      type: 'proof_of_address',
      anchors,
      dataClass: 'personal_identity',
      title: 'Comprovante de residência',
      expiresOn: story.date({ months: -1 }),
      file: file('comprovante-de-residencia.pdf', 'Comprovante de residencia'),
      issue: true,
    });

    // The worker's own medical certificate, sent write-only and waiting for staff to confirm it
    // carries no clinical content or to flag it.
    await stored(ctx, {
      id: story.id('documents:employee:medical-certificate'),
      type: 'medical_certificate',
      anchors,
      dataClass: 'health_occupational',
      title: 'Atestado médico de 2 dias',
      file: file('atestado-medico.pdf', 'Atestado medico ficticio, sem CID'),
      issue: false,
      writeOnly: true,
      byOwner: true,
    });

    const training = await stored(ctx, {
      id: story.id('documents:employee:training'),
      type: 'training_certificate',
      anchors,
      dataClass: 'employment',
      title: 'Certificado NR-35 (trabalho em altura)',
      expiresOn: story.date({ days: 20 }),
      file: file('certificado-nr35.pdf', 'Certificado de treinamento'),
      issue: true,
    });

    const request = await openRequest(ctx, {
      id: story.id('documents:employee:education-request'),
      type: 'education_certificate',
      dataClass: 'personal_identity',
      due: { kind: 'relative', amount: 10, unit: 'calendar_days', direction: 'after' },
      anchor: story.date({ days: -2 }),
      // The Legal Entity's calendar: the story's cast is not the people port in every context that loads it.
      anchors: { personId: employee.personId, relationshipId: null, legalEntityId: anchors.legalEntityId },
    });
    await auditRequestCreated(ctx, request);

    await contract(ctx, story, story.persona('manager'), 'manager');
    const hr = story.persona('hr_generalist');
    await contract(ctx, story, hr, 'hr-generalist');
    await stored(ctx, {
      id: story.id('documents:hr-generalist:aso'),
      type: 'medical_certificate',
      anchors: anchorsOf(story, hr),
      dataClass: 'health_occupational',
      title: 'Atestado de saúde ocupacional (ASO) periódico',
      expiresOn: story.date({ months: 10 }),
      file: file('aso-periodico.pdf', 'Atestado de saude ocupacional'),
      issue: true,
    });

    await policy(ctx, story);
    await systemsPolicy(ctx, story);
    await plantSafetyRules(ctx, story);
    await template(ctx, story);
    await hourBankAgreement(ctx, story);
    await transferAmendment(ctx, story);
    await pendingAmendment(ctx, story);
    await paperAndCeremonies(ctx, story, training.document.id);
  },
};
