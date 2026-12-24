/**
 * Operation group `candidacies`'s part of the `recruiting` area's demo, with the talent and
 * messages groups' facts about the same Candidacies. Candidates
 * are added by the administrator persona through the recruiting Person Source, as a recruiter
 * would, at the days they arrived:
 *
 * - the operators: fourteen Candidacies across the stages, four rejected and not informed, one
 *   informed, one that cannot be informed, one withdrawn by phone, one closed long ago (its
 *   operational window ends and its selection record is restricted), and the shared story's
 *   pre-hire operator linked by `recordPastHire`;
 * - the quality analyst: six Candidacies, among them the story's candidate with no relationship,
 *   who has the one full history (profile, CV, Messages, notes, a decision stage);
 * - Lisbon: three Candidacies under the `generic` pack; the shift leader: two internal Candidacies;
 * - the confidential finance Opening: three Candidacies its team alone sees;
 * an operator on hold until the second shift opens, with a review date, a quality analyst candidate
 *   the recruiters wait on, and a bulk operation that prepared the rejection Messages of two
 *   operators who are still not informed (drafts, not yet sent). Several Candidacies sit in their
 *   stage longer than it expects, so the board shows overdue clocks.
 *
 * Close reasons follow a fixed rule over each Candidacy's index, never over who the person is. All
 * names, e-mails and texts are fictional; candidates' e-mails use the reserved `example` domain.
 */
import { and, eq } from 'drizzle-orm';
import { type DemoStory, asPersona, at } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { StageKind } from '../configuration/domain/model';
import { closeReasons } from '../configuration/close-reasons';
import { PARTICIPATE, RECRUITING_CONFIGURE, RECRUITING_MANAGE, RECRUITING_VIEW } from '../configuration/kinds';
import { DEMO_MESSAGE_TEMPLATES } from '../messages/demo';
import { writeCannotBeInformed, writeMessage, writeSent } from '../messages/messages';
import { findOpening, liveStages } from '../openings/openings';
import { writeCv, writeProfile } from '../talent/profile';
import type { ProfileInput } from '../talent/profile';
import type { CandidacyRow } from './access';
import { writeBulk } from './bulk';
import { addNote, writeCandidacy, writeClose, writeMove, writePastHire } from './candidacies';
import type { CandidacyOrigin, WithdrawalMeans } from './domain/model';
import { writeHold, writeWaiting } from './flags';
import { recruitingBulkOperation, recruitingCandidacy } from './schema';

const PERMISSIONS = [RECRUITING_VIEW, RECRUITING_MANAGE, RECRUITING_CONFIGURE, PARTICIPATE, 'huvela.self.use'] as const;

type Ending
  = | { readonly kind: 'rejected'; readonly informed?: 'message' | 'cannot' }
    | { readonly kind: 'withdrawn'; readonly means: WithdrawalMeans }
    | { readonly kind: 'past_hire' };

interface DemoCandidate {
  readonly slug: string;
  /** A new Person (`name`), or a Person of the story (`person`, a `person:` key, or a relationship key). */
  readonly name?: string;
  readonly person?: string;
  readonly relationship?: string;
  readonly origin?: CandidacyOrigin;
  readonly source?: string;
  /** Days before the load the Candidacy arrived. */
  readonly arrived: number;
  /** The stage kinds it went through after arriving, each a few days apart. */
  readonly path?: readonly StageKind[];
  readonly ending?: Ending;
  readonly profile?: Omit<ProfileInput, 'personId'>;
  readonly cv?: boolean;
  readonly notes?: readonly { readonly visibility: 'team' | 'recruiters'; readonly body: string }[];
  readonly messages?: readonly ('receipt' | 'next_step')[];
}

interface DemoPipeline {
  readonly opening: string;
  readonly trusted?: boolean;
  readonly candidates: readonly DemoCandidate[];
}

/** The fixed rule for the reason of a rejection: by the Candidacy's index, never by the person. */
const REJECTIONS = ['requirements_not_met', 'other_candidate_chosen', 'opening_filled'] as const;

const OPERATORS: DemoPipeline = {
  opening: 'recruiting:opening-operators',
  candidates: [
    { slug: 'rayane-soares', name: 'Rayane Soares Batista', arrived: 20, path: ['screening'], profile: { headline: 'Auxiliar de produção com experiência em envase', experience: [{ title: 'Auxiliar de produção', organization: 'Indústria de bebidas da região', from: '2022-02', to: '2025-06', description: null }] } },
    { slug: 'edson-cardoso', name: 'Edson Cardoso Nery', arrived: 24, path: ['screening', 'interview'], source: 'Job board A' },
    { slug: 'mirela-barbosa', name: 'Mirela Barbosa Lins', arrived: 26, path: ['screening', 'interview'], profile: { headline: 'Operadora de empilhadeira', languages: [{ language: 'Espanhol', level: 'basic' }] } },
    { slug: 'wagner-pinto', name: 'Wagner Pinto Castro', arrived: 30, path: ['screening', 'interview', 'decision'], notes: [{ visibility: 'team', body: 'Boa conversa com a liderança; conhece as normas de segurança da linha.' }] },
    { slug: 'taina-moura', name: 'Tainá Moura Prado', arrived: 3 },
    { slug: 'jefferson-lima', name: 'Jefferson Lima Rocha', arrived: 2, source: 'Careers page' },
    { slug: 'patricia-gomes', name: 'Patrícia Gomes Viana', arrived: 6, origin: 'sourced' },
    { slug: 'cicero-batista', name: 'Cícero Batista Neves', arrived: 28, path: ['screening'], ending: { kind: 'rejected' } },
    { slug: 'luana-freitas', name: 'Luana Freitas Diniz', arrived: 27, path: ['screening'], ending: { kind: 'rejected' } },
    { slug: 'rogerio-dantas', name: 'Rogério Dantas Melo', arrived: 25, path: ['screening', 'interview'], ending: { kind: 'rejected' } },
    { slug: 'sonia-rabelo', name: 'Sônia Rabelo Antunes', arrived: 29, path: ['screening'], ending: { kind: 'rejected', informed: 'message' } },
    { slug: 'michel-arruda', name: 'Michel Arruda Sales', arrived: 31, ending: { kind: 'rejected', informed: 'cannot' } },
    { slug: 'bianca-nogueira', name: 'Bianca Nogueira Paes', arrived: 22, path: ['screening'], ending: { kind: 'withdrawn', means: 'phone' } },
    { slug: 'renan-queiroz', name: 'Renan Queiroz Teixeira', arrived: 140, ending: { kind: 'rejected' } },
    { slug: 'pre-hire-operator', relationship: 'relationship:pre-hire-operator', arrived: 40, path: ['screening', 'interview', 'decision'], ending: { kind: 'past_hire' } },
  ],
};

const QUALITY: DemoPipeline = {
  opening: 'recruiting:opening-quality',
  candidates: [
    {
      slug: 'otavio-barreto',
      person: 'person:otavio-barreto',
      arrived: 18,
      path: ['screening', 'interview', 'assessment', 'interview', 'decision'],
      profile: {
        headline: 'Técnico em química com dois anos em controle de qualidade',
        summary: 'Atuou no laboratório de uma indústria de alimentos, com análises físico-químicas e auditorias internas.',
        experience: [{ title: 'Técnico de laboratório', organization: 'Indústria de alimentos do interior', from: '2023-03', to: null, description: 'Análises de rotina, liberação de lotes e apoio às auditorias.' }],
        education: [{ course: 'Técnico em Química', institution: 'Escola técnica estadual', completedOn: '2022-12' }],
        languages: [{ language: 'Inglês', level: 'intermediate' }],
        preferences: { availability: 'Trinta dias', relocation: true, workArrangements: ['on_site'] },
      },
      cv: true,
      notes: [
        { visibility: 'team', body: 'Explicou com clareza como conduziu um 5 porquês numa reclamação de cliente.' },
        { visibility: 'recruiters', body: 'Pediu para não ligar no horário de trabalho atual; preferir mensagem.' },
      ],
      messages: ['receipt', 'next_step'],
    },
    { slug: 'fabiana-reis', name: 'Fabiana Reis Coelho', arrived: 15, path: ['screening', 'interview'] },
    { slug: 'gilmar-sena', name: 'Gilmar Sena Porto', arrived: 14, path: ['screening'] },
    { slug: 'lorena-matos', name: 'Lorena Matos Brito', arrived: 9 },
    { slug: 'vitor-amaral', name: 'Vítor Amaral Costa', arrived: 16, path: ['screening'], ending: { kind: 'rejected' } },
    { slug: 'clara-bezerra', name: 'Clara Bezerra Lopes', arrived: 12, path: ['screening', 'interview'], ending: { kind: 'withdrawn', means: 'email_external' } },
  ],
};

const LISBON: DemoPipeline = {
  opening: 'recruiting:opening-lisbon',
  candidates: [
    { slug: 'tiago-gouveia', name: 'Tiago Gouveia Matias', arrived: 11, path: ['screening', 'interview'] },
    { slug: 'margarida-sequeira', name: 'Margarida Sequeira Alves', arrived: 8, path: ['screening'] },
    { slug: 'duarte-pimentel', name: 'Duarte Pimentel Rosa', arrived: 13, path: ['screening'], ending: { kind: 'rejected' } },
  ],
};

const SHIFT_LEADER: DemoPipeline = {
  opening: 'recruiting:opening-shift-leader',
  candidates: [
    { slug: 'internal-operator-3', relationship: 'relationship:operator-3', origin: 'internal', arrived: 7, path: ['interview'] },
    { slug: 'internal-operator-4', relationship: 'relationship:operator-4', origin: 'internal', arrived: 5 },
  ],
};

const FINANCE: DemoPipeline = {
  opening: 'recruiting:opening-finance',
  trusted: true,
  candidates: [
    { slug: 'henrique-bastos', name: 'Henrique Bastos Leal', arrived: 10, path: ['screening', 'interview'] },
    { slug: 'debora-lins', name: 'Débora Lins Cavalcante', arrived: 9, path: ['screening'] },
    { slug: 'caetano-ruas', name: 'Caetano Ruas Ferreira', arrived: 6 },
  ],
};

const PIPELINES = [OPERATORS, QUALITY, LISBON, SHIFT_LEADER, FINANCE];

const emailOf = (name: string) => `${name.normalize('NFD').replace(/[\u0300-\u036F]/g, '').toLowerCase().split(' ').slice(0, 2).join('.')}@email.example`;

/** A valid one-page PDF showing the lines given (Latin-1, Helvetica), with a correct cross-reference table. */
function demoPdf(lines: readonly string[]): string {
  const escape = (text: string): string => text.replace(/[\\()]/g, char => `\\${char}`);
  const stream = ['BT', '/F1 12 Tf', '56 780 Td', '16 TL', ...lines.map(line => `(${escape(line)}) '`), 'ET'].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1').toString('base64');
}

async function find(ctx: CommandContext, id: Id): Promise<CandidacyRow | undefined> {
  const [row] = await ctx.tx.select().from(recruitingCandidacy).where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), eq(recruitingCandidacy.id, id)));
  return row;
}

async function current(ctx: CommandContext, id: Id): Promise<CandidacyRow> {
  const row = await find(ctx, id);
  if (!row) throw new TypeError(`The demo Candidacy ${id} is missing`);
  return row;
}

async function seedCandidate(ctx: CommandContext, story: DemoStory, pipeline: DemoPipeline, item: DemoCandidate, index: number): Promise<void> {
  const openingId = story.id(pipeline.opening);
  const id = story.id(`recruiting:candidacy-${item.slug}`);
  const day = (offset: number) => story.date({ days: -offset });
  const personId = item.relationship ? story.relationship(item.relationship).personId : item.person ? story.person(item.person).id : null;
  const admin = { story, persona: 'administrator' as const, permissions: PERMISSIONS };
  const added = await at(ctx, day(item.arrived), past => asPersona(past, admin, as => writeCandidacy(as, {
    openingId,
    id,
    ...(personId ? { personId } : { person: { legalName: item.name!, email: emailOf(item.name!) }, duplicatesReviewed: true, newPersonId: story.id(`recruiting:person-${item.slug}`) }),
    origin: item.origin ?? (personId && item.relationship ? 'internal' : 'applied'),
    source: item.source ?? null,
  }, { trusted: pipeline.trusted ?? false })));
  if (added === null) return;
  const stages = await liveStages(ctx, [openingId]);
  let used = new Set<Id>([added.stageId]);
  let offset = item.arrived;
  for (const kind of item.path ?? []) {
    offset = Math.max(1, offset - 3);
    const stage = stages.find(candidate => candidate.kind === kind && !used.has(candidate.id)) ?? stages.find(candidate => candidate.kind === kind);
    if (!stage) continue;
    used = new Set([...used, stage.id]);
    await at(ctx, day(offset), async past => writeMove(past, await current(past, id), { stageId: stage.id }));
  }
  if (item.profile || item.cv) {
    await at(ctx, day(item.arrived), past => asPersona(past, admin, async (as) => {
      if (item.profile) await writeProfile(as, { personId: added.personId, ...item.profile }, { expectVersion: false });
      if (item.cv) {
        const name = item.name ?? 'Otávio Lemos Barreto';
        await writeCv(as, { personId: added.personId, legalEntityId: added.legalEntityId, file: { name: 'curriculo.pdf', bytes: Buffer.from(demoPdf([name, 'Técnico em Química', 'Controle de qualidade, 2023 até hoje']), 'base64') } });
      }
    }));
  }
  for (const note of item.notes ?? []) {
    await at(ctx, day(Math.max(1, offset - 1)), past => asPersona(past, admin, as => addNote(as, { candidacyId: id, body: note.body, visibility: note.visibility })));
  }
  for (const [order, kind] of (item.messages ?? []).entries()) {
    await at(ctx, day(item.arrived - order * 4), past => asPersona(past, admin, async (as) => {
      const message = await writeMessage(as, await current(as, id), { templateId: story.id(kind === 'receipt' ? DEMO_MESSAGE_TEMPLATES.receipt : DEMO_MESSAGE_TEMPLATES.nextStep), channel: 'email_external' });
      await writeSent(as, message, {});
    }));
  }
  if (!item.ending) return;
  const ended = Math.max(1, offset - 2);
  const reasons = await closeReasons(ctx);
  const reasonOf = (code: string) => reasons.find(reason => reason.code === code)?.id ?? null;
  await at(ctx, day(ended), past => asPersona(past, admin, async (as) => {
    const row = await current(as, id);
    if (item.ending!.kind === 'past_hire') {
      await writePastHire(as, row, { relationshipId: story.relationship(item.relationship!).id, reason: 'Contratação acertada antes de o processo ser registrado no Huvela.' });
      return;
    }
    if (item.ending!.kind === 'withdrawn') {
      await writeClose(as, row, { reasonId: reasonOf('accepted_other_job'), closedBy: 'candidate', means: item.ending!.means }, 'withdrawn');
      return;
    }
    const closed = await writeClose(as, row, { reasonId: reasonOf(REJECTIONS[index % REJECTIONS.length]!) });
    const ending = item.ending!;
    if (ending.informed === 'message') {
      const message = await writeMessage(as, await current(as, closed.id), { templateId: story.id(DEMO_MESSAGE_TEMPLATES.rejection), channel: 'email_external' });
      await writeSent(as, message, {});
    }
    if (ending.informed === 'cannot') await writeCannotBeInformed(as, await current(as, closed.id), 'O e-mail informado volta e o telefone não atende há duas semanas.');
  }));
}

/** The flags and one bulk operation, over Candidacies seeded above. */
async function seedFlagsAndBulk(ctx: CommandContext, story: DemoStory): Promise<void> {
  const admin = { story, persona: 'administrator' as const, permissions: PERMISSIONS };
  const candidacyOf = async (slug: string) => find(ctx, story.id(`recruiting:candidacy-${slug}`));
  const held = await candidacyOf('mirela-barbosa');
  if (held && held.state === 'active' && held.holdSince === null) {
    await at(ctx, story.date({ days: -6 }), past => asPersona(past, admin, async as => writeHold(as, await current(as, held.id), {
      reason: 'Aguardando a definição do turno em que haverá vaga; a candidata só pode no turno da manhã.',
      reviewOn: story.date({ days: 3 }),
    })));
  }
  const waited = await candidacyOf('fabiana-reis');
  if (waited && waited.state === 'active' && waited.waitingSince === null) {
    await at(ctx, story.date({ days: -4 }), past => asPersona(past, admin, async as => writeWaiting(as, await current(as, waited.id), { waiting: true })));
  }
  const [done] = await ctx.tx.select({ id: recruitingBulkOperation.id }).from(recruitingBulkOperation).where(eq(recruitingBulkOperation.organizationId, ctx.organization.id));
  const rejected: CandidacyRow[] = [];
  for (const slug of ['cicero-batista', 'luana-freitas']) {
    const row = await candidacyOf(slug);
    if (row?.state === 'closed') rejected.push(row);
  }
  if (done || rejected.length === 0) return;
  await at(ctx, story.date({ days: -1 }), past => asPersona(past, admin, as => writeBulk(as, {
    action: 'message',
    templateId: story.id(DEMO_MESSAGE_TEMPLATES.rejection),
    channel: 'email_external',
    items: rejected.map(row => ({ id: row.id })),
  })));
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    for (const pipeline of PIPELINES) {
      const opening = await findOpening(ctx, story.id(pipeline.opening)).catch(() => null);
      if (!opening || opening.state !== 'open') continue;
      for (const [index, item] of pipeline.candidates.entries()) {
        if (await find(ctx, story.id(`recruiting:candidacy-${item.slug}`))) continue;
        await seedCandidate(ctx, story, pipeline, item, index);
      }
    }
    await seedFlagsAndBulk(ctx, story);
  },
};
