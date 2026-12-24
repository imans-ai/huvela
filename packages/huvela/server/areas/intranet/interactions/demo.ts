/**
 * Operation group `interactions`'s part of the `intranet` area's demo: a lively Mural, written
 * through the group's own commands as the people of the story, each at the moment it happened.
 *
 * - The Mural (`intranet:space:mural`), made half a year ago.
 * - About fifteen posts from the plant, the São Paulo office, Curitiba and Lisbon: lunch, a run in
 *   the park, a shift change, a book, a lost badge, a welcome; one by the sales representative who
 *   has since left, shown with initials; one naming a security guard of the agency, who cannot see
 *   the Mural, so the mention stays plain text.
 * - Comments with replies, reactions of all four kinds, one comment deleted by its author.
 * - An illustration gallery: two drawings on Curitiba's record day, one on Lisbon's new warehouse,
 *   each with alternative text.
 * - Everyone who posts, comments or reacts confirmed the Community Guidelines first; the HR
 *   generalist persona never did, so their first comment asks for them.
 *
 * Text people typed is in Brazilian Portuguese (European Portuguese for Lisbon). The cast sign in
 * with fictional Host Users (`demo-cast:<relationship key>`), linked through the access kernel's own
 * command. Over a people port without the cast nothing is written.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type DemoStory, at } from '../../../demo';
import { PERSONA_USER_PREFIX, accessContext, linkPerson, linkedPersonOf } from '../../../kernel/access';
import { type CommandContext, withActor } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Duration } from '../../../kernel/quantities';
import { Instant, TimeZone } from '../../../kernel/time';
import type { AttachmentInput } from '../publications/attachments';
import { SCENES, illustration } from '../publications/demo-images';
import { ensureMural, writePost } from '../publications/posts';
import { deleteOwnComment, writeComment } from './comments';
import { confirmGuidelines } from './guidelines';
import { setReaction } from './reactions';
import type { Reaction } from './domain/model';

import { appointRepresentative, createRepresentativeBoard } from '../spaces/boards';
import { join } from '../spaces/communities';
import { castPollVote, savePoll } from './polls';

const CAST_USER_PREFIX = 'demo-cast:';
const TAKING_PART: readonly PermissionCode[] = ['huvela.intranet.view', 'huvela.intranet.post', 'huvela.self.use'];
const p = (...paragraphs: string[]) => paragraphs.map(text => `<p>${text}</p>`).join('');

function nameOf(story: DemoStory, personId: Id): string {
  const person = story.persons.find(item => item.id === personId);
  return person ? `${(person.socialName ?? person.civilName).given} ${(person.socialName ?? person.civilName).family}` : 'Pessoa';
}

/** Who takes part in the demo: cast members by relationship key, or a persona. */
export type Who = { readonly cast: string } | { readonly persona: 'administrator' | 'hr_generalist' | 'manager' | 'employee' };

/**
 * Signs the people of the story in for the intranet's demo parts: a cast member gets a fictional
 * Host User linked to their Person once; a persona's user is the access demo's.
 */
export function demoActors(ctx: CommandContext, story: DemoStory) {
  const administrator = story.persona('administrator');
  const admin = withActor(ctx, { kind: 'user', userId: `${PERSONA_USER_PREFIX}administrator`, name: nameOf(story, administrator.personId) }, ['huvela.access.manage']);
  const signed = new Set<string>();

  const userOf = (who: Who) => ('cast' in who ? `${CAST_USER_PREFIX}${who.cast}` : `${PERSONA_USER_PREFIX}${who.persona}`);
  const personOf = (who: Who) => ('cast' in who ? story.relationship(`relationship:${who.cast}`).personId : story.persona(who.persona).personId);

  async function sign(who: Who): Promise<void> {
    const userId = userOf(who);
    if (signed.has(userId)) return;
    const own = withActor(ctx, { kind: 'user', userId, name: nameOf(story, personOf(who)) }, []);
    await accessContext(own);
    if (await linkedPersonOf(own) === null) await linkPerson(admin, { userId, personId: personOf(who), reason: 'Acesso fictício da demonstração' });
    signed.add(userId);
  }

  /** The person's own context at a past moment, with what taking part needs. */
  function as(past: CommandContext, who: Who, permissions: readonly PermissionCode[] = TAKING_PART): CommandContext {
    return withActor(past, { kind: 'user', userId: userOf(who), name: nameOf(story, personOf(who)) }, permissions);
  }

  return { sign, as, personOf };
}

/** Whether the cast is in the people port (a test loading a few seeds has nobody). */
export async function castPresent(ctx: CommandContext, story: DemoStory): Promise<boolean> {
  return (await people(ctx).relationshipHistory(ctx, { personId: story.persona('employee').personId })).length > 0;
}

interface DemoPost {
  readonly key: string;
  readonly by: Who;
  readonly days: number;
  readonly hour: number;
  readonly body: string;
  readonly community?: string;
  readonly mentions?: readonly Who[];
  /** Illustrations only: never photographs, faces or children; drawn when the seed runs. */
  readonly attachments?: () => readonly AttachmentInput[];
  readonly comments?: readonly { readonly by: Who; readonly body: string; readonly replies?: readonly { readonly by: Who; readonly body: string }[] }[];
  readonly reactions?: readonly [Who, Reaction][];
}

const josue: Who = { persona: 'employee' };
const adriana: Who = { persona: 'manager' };
const claudia: Who = { persona: 'administrator' };
const cast = (key: string): Who => ({ cast: key });

/** The Mural's posts, oldest first. */
const POSTS: readonly DemoPost[] = [
  {
    key: 'boas-vindas', by: claudia, days: -21, hour: 12,
    body: p('Bem-vindos ao Mural! Este é o espaço para conversarmos entre colegas de todas as unidades.', 'Antes da primeira postagem, leiam as regras de convivência. Bom proveito!'),
    reactions: [[josue, 'celebrate'], [cast('developer'), 'like'], [cast('europe-manager'), 'like'], [adriana, 'thanks']],
  },
  {
    key: 'saida-vinicius', by: cast('terminated-sales-representative'), days: -170, hour: 15,
    body: p('Alguém sabe se o estacionamento da Paulista vai abrir no sábado?'),
    comments: [{ by: cast('sales-representative'), body: p('Abre das 8h às 14h, conferi na portaria.') }],
  },
  {
    key: 'corrida', by: cast('marketing-analyst'), days: -18, hour: 13,
    body: p('Quem topa uma corrida leve no Ibirapuera no sábado às 7h? Ritmo tranquilo, 5 km.'),
    comments: [
      { by: cast('developer'), body: p('Eu vou! Levo água para o grupo.'), replies: [{ by: cast('marketing-analyst'), body: p('Combinado, encontro no portão 3.') }] },
      { by: cast('sales-representative-2'), body: p('Dessa vez não consigo, mas na próxima estou dentro.') },
    ],
    reactions: [[cast('developer'), 'like'], [cast('marketing-coordinator'), 'support'], [cast('sales-representative'), 'like']],
  },
  {
    key: 'cracha', by: cast('operator-2'), days: -16, hour: 7,
    body: p('Achei um crachá perto do refeitório da fábrica, deixei com a segurança na portaria 2.'),
    mentions: [cast('external-security')],
    comments: [{ by: cast('operator-3'), body: p('Era meu! Muito obrigado, Kelly.') }],
    reactions: [[cast('operator-3'), 'thanks'], [josue, 'like']],
  },
  {
    key: 'livro', by: cast('accountant'), days: -14, hour: 18,
    body: p('Terminei “Torto Arado” e recomendo muito. Alguém quer emprestado?'),
    comments: [{ by: cast('people-intern'), body: p('Eu quero! Passo na sua mesa amanhã.') }],
    reactions: [[cast('people-intern'), 'thanks'], [cast('finance-assistant'), 'like']],
  },
  {
    key: 'turno', by: cast('shift-leader-day'), days: -12, hour: 6,
    body: p('Bom dia, turma da linha 2! Hoje a troca de turno será às 14h em ponto, por causa da manutenção preventiva.'),
    comments: [{ by: cast('operator-4'), body: p('Ciente, obrigada pelo aviso.') }],
    reactions: [[josue, 'like'], [cast('operator-4'), 'like'], [adriana, 'support']],
  },
  {
    key: 'lisboa', by: cast('europe-manager'), days: -2, hour: 10,
    body: p('Olá a todos, aqui de Lisboa! Esta semana começámos a usar o novo armazém em Alverca. Obrigada a todos pela ajuda na mudança.'),
    attachments: () => [illustration('armazem-alverca', SCENES.warehouse, 'Desenho da fachada do novo armazém em Alverca')],
    comments: [{ by: claudia, body: p('Que ótima notícia, Joana! Parabéns à equipe.') }],
    reactions: [[claudia, 'celebrate'], [cast('ceo'), 'celebrate'], [cast('europe-representative'), 'like']],
  },
  {
    key: 'almoco', by: cast('quality-analyst'), days: -9, hour: 11,
    body: p('O cardápio de hoje no refeitório tem tacacá. Corram antes que acabe!'),
    comments: [
      { by: josue, body: p('Já garanti o meu.') },
      { by: cast('operator-5'), body: p('Comentei no post errado, desculpem.') },
    ],
    reactions: [[josue, 'celebrate'], [cast('operator-2'), 'like'], [cast('operator-5'), 'like']],
  },
  {
    key: 'curitiba', by: cast('forklift-operator'), days: -1, hour: 9,
    body: p('Bateu o recorde de expedição no centro de Curitiba ontem: 312 pedidos no turno. Valeu, equipe!'),
    attachments: () => [
      illustration('expedicao-caminhoes', SCENES.dock, 'Desenho de caminhões carregados na doca'),
      illustration('expedicao-empilhadeira', SCENES.forklift, 'Desenho de uma empilhadeira entre as prateleiras'),
    ],
    reactions: [[cast('logistics-manager'), 'celebrate'], [adriana, 'celebrate'], [cast('ceo'), 'thanks']],
  },
  {
    key: 'bicicletario', by: cast('developer-social-name'), days: -6, hour: 17,
    body: p('Sugestão: um bicicletário coberto no escritório de São Paulo. Quem mais vem de bicicleta?'),
    comments: [{ by: cast('developer'), body: p('Eu venho três vezes por semana, apoio!') }],
    reactions: [[cast('developer'), 'support'], [cast('technology-manager'), 'support']],
  },
  {
    key: 'parabens-equipe', by: adriana, days: -5, hour: 16,
    body: p('Orgulho da equipe da produção: um mês inteiro sem acidentes com afastamento. Obrigada pelo cuidado de todos!'),
    comments: [{ by: cast('shift-leader-night'), body: p('Vamos continuar assim, turma da noite também!') }],
    reactions: [[josue, 'celebrate'], [cast('shift-leader-night'), 'celebrate'], [cast('plant-manager'), 'thanks'], [cast('operator-6'), 'like']],
  },
  {
    key: 'carona', by: cast('sales-representative'), days: -3, hour: 8,
    body: p('Ofereço carona da zona sul até o escritório, saída às 7h30. Dois lugares livres.'),
    reactions: [[cast('sales-representative-2'), 'like']],
  },
  {
    key: 'violao', by: josue, days: -2, hour: 19,
    body: p('Alguém da fábrica toca violão? Pensei em juntar o pessoal para tocar na confraternização de fim de ano.'),
    comments: [{ by: cast('apprentice'), body: p('Eu toco um pouco, topo ensaiar!') }],
    reactions: [[cast('apprentice'), 'like'], [cast('operator-2'), 'celebrate']],
  },
  {
    key: 'troca-de-livros', by: adriana, community: 'reading', days: -1, hour: 12,
    body: p('Vamos fazer uma troca de livros no próximo encontro? Traga um livro de que gostou e uma indicação para deixar na estante.'),
    comments: [{ by: claudia, body: p('Boa ideia! Posso separar uma caixa na recepção do escritório para quem quiser participar de São Paulo.') }],
    reactions: [[claudia, 'celebrate'], [josue, 'like']],
  },
  {
    key: 'boas-vindas-time', by: cast('technology-manager'), days: -1, hour: 10,
    body: p('Deem as boas-vindas ao novo estagiário da Tecnologia, que começa segunda-feira!'),
    reactions: [[cast('developer'), 'celebrate'], [cast('developer-social-name'), 'celebrate']],
  },
];

/** The instant `hour` o'clock UTC, `days` from the story's day. */
const when = (story: DemoStory, days: number, hour: number) => Instant.plus(Instant.startOfDay(story.date({ days }), TimeZone.utc), Duration.hours(hour));

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    if (!await castPresent(ctx, story)) return;
    const actors = demoActors(ctx, story);
    const confirmed = new Set<Id>();
    const takePart = async (past: CommandContext, who: Who) => {
      await actors.sign(who);
      const personId = actors.personOf(who);
      if (confirmed.has(personId)) return;
      await confirmGuidelines(actors.as(past, who), { version: 1 });
      confirmed.add(personId);
    };
    // The Mural was made with its first post, half a year ago, by the sales representative who has since left.
    await at(ctx, when(story, -180, 9), async past => ensureMural(past, { newId: story.id('intranet:space:mural') }));
    const admin = actors.as(ctx, { persona: 'administrator' }, ['huvela.intranet.boards_manage']);
    const board = await createRepresentativeBoard(admin, {
      name: 'Quadro da CIPA de Manaus', bodyKind: 'cipa', legalEntityId: story.legalEntity('legal-entity:taruvel-industria').id,
      establishmentId: story.establishment('establishment:manaus').id,
    });
    for (const [cast, text] of [
      ['shift-leader-night', 'A próxima reunião da CIPA será na sala de treinamento da fábrica.'],
      ['operator-night', 'A CIPA recebe sugestões para a próxima semana de prevenção.'],
    ] as const) {
      const who = { cast };
      await takePart(ctx, who);
      await appointRepresentative(admin, { spaceId: board.id, personId: actors.personOf(who), startsOn: story.date({ days: -7 }), sourceDocument: 'Ata fictícia de nomeação da CIPA' });
      await writePost(actors.as(ctx, who), { newId: story.id(`intranet:board:post:${cast}`), spaceId: board.id, bodyHtml: p(text) });
    }
    const author = { persona: 'manager' } as const;
    await takePart(ctx, author);
    const pollPost = await writePost(actors.as(ctx, author), { newId: story.id('intranet:post:poll'), bodyHtml: p('Vamos escolher o tema da próxima oficina do Mural.') });
    const ballot = await savePoll(actors.as(ctx, author), {
      publicationId: pollPost.row.id, question: 'Qual tema você prefere?', options: ['Fotografia', 'Jardinagem', 'Leitura'], multiple: false,
      closesAt: Instant.plus(ctx.clock.now(), Duration.hours(168)),
    });
    for (const [index, who] of [author, { persona: 'employee' }, { cast: 'operator-5' }, { cast: 'operator-night' }, { cast: 'shift-leader-night' }].entries()) {
      await takePart(ctx, who as Who);
      await castPollVote(actors.as(ctx, who as Who), { publicationId: pollPost.row.id, version: ballot.version, choices: [index % 3] });
    }
    for (const post of [...POSTS].sort((a, b) => a.days - b.days || a.hour - b.hour)) {
      const at0 = when(story, post.days, post.hour);
      const spaceId = post.community ? story.id(`intranet:community:${post.community}`) : null;
      const saved = await at(ctx, at0, async (past) => {
        await takePart(past, post.by);
        if (post.key === 'troca-de-livros' && spaceId) {
          for (const member of [claudia, josue]) {
            await takePart(past, member);
            await join(actors.as(past, member), { id: spaceId });
          }
        }
        return writePost(actors.as(past, post.by), {
          newId: story.id(`intranet:post:${post.key}`),
          spaceId,
          bodyHtml: post.body,
          locale: 'pt-br',
          mentions: (post.mentions ?? []).map(who => actors.personOf(who)),
          attachments: post.attachments?.() ?? null,
        });
      });
      let minutes = 20;
      for (const thread of post.comments ?? []) {
        const said = await at(ctx, Instant.plus(at0, Duration.minutes(minutes)), async (past) => {
          await takePart(past, thread.by);
          return writeComment(actors.as(past, thread.by), { publicationId: saved.row.id, bodyHtml: thread.body });
        });
        minutes += 25;
        for (const reply of thread.replies ?? []) {
          await at(ctx, Instant.plus(at0, Duration.minutes(minutes)), async (past) => {
            await takePart(past, reply.by);
            return writeComment(actors.as(past, reply.by), { publicationId: saved.row.id, parentId: said.row.id, bodyHtml: reply.body });
          });
          minutes += 15;
        }
        // The operator who commented on the wrong post deleted it an hour later.
        if (post.key === 'almoco' && 'cast' in thread.by && thread.by.cast === 'operator-5') {
          await at(ctx, Instant.plus(at0, Duration.minutes(minutes + 60)), async past => deleteOwnComment(actors.as(past, thread.by), said.row.id));
        }
      }
      for (const [who, code] of post.reactions ?? []) {
        await at(ctx, Instant.plus(at0, Duration.minutes(minutes)), async (past) => {
          await takePart(past, who);
          return setReaction(actors.as(past, who, ['huvela.intranet.view']), { target: { kind: 'publication', id: saved.row.id }, code });
        });
        minutes += 5;
      }
    }
  },
};
