/**
 * Operation group `publications`'s part of the `intranet` area's demo: twelve announcements over
 * the year from three Issuers (Grupo Taruvel, Taruvel Indústria, Taruvel Logística) and one by the
 * production coordinator as Unit Head, written through the group's own write paths at the instant
 * each happened (`at`), with ids derived from story keys (`intranet:announcement:…`).
 *
 * - An important safety announcement for the Manaus plant, pinned, in the Company Space with the
 *   plant as its Audience: its editor shows that the agency's external workers are outside the
 *   Company Space.
 * - One issued by Taruvel Logística for its Legal Entity (the default Audience), and one of its
 *   important announcements waiting for review in the administrator's approvals.
 * - The half-year results in pt-br and en; one expired, kept in the Official archive; one scheduled
 *   for next week; one materially revised (two versions); the coordinator's shift schedule in the
 *   Production Space.
 *
 * The demo loader holds no communicator Grant, so authority is not checked here, and an important
 * announcement that the story shows published is recorded as approved before the story's start
 * (the review itself is shown by the one waiting). Read Confirmations are in the `announcements`
 * demo and polls in the `interactions` demo; the demo has no Representatives' Board.
 * - Images: flat illustrations with alternative text on the plant's safety rule, the forklifts'
 *   maintenance and the new dock; the procedure waiting for review has one without, so its editor
 *   warns.
 */
import { and, eq } from 'drizzle-orm';
import { type DemoStory, at } from '../../../demo';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Duration } from '../../../kernel/quantities';
import { Instant, type LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import { type SaveAnnouncementInput, findPublication, writeAnnouncement, writePin, writePublication, writeSubmission } from './announcements';
import { defaults } from './defaults';
import { SCENES, illustration } from './demo-images';
import { findIssuer, writeIssuer } from './issuers';
import { publicationKind } from './kinds';
import { intranetPublication } from './schema';

const SAO_PAULO = TimeZone.parse('America/Sao_Paulo');
const body = (...paragraphs: string[]) => paragraphs.map(text => `<p>${text}</p>`).join('');

interface DemoAnnouncement extends Omit<SaveAnnouncementInput, 'variants' | 'authoritativeLocale'> {
  readonly key: string;
  readonly author: Id;
  readonly when: LocalDate;
  readonly title: string;
  readonly text: string;
  readonly english?: { readonly title: string; readonly text: string };
}

/** Records the approval of a version reviewed before the story starts. */
export async function approvedBefore(ctx: CommandContext, id: Id): Promise<void> {
  const row = await findPublication(ctx, id, { lock: true });
  await ctx.tx.update(intranetPublication).set({ approvedVersionId: row.currentVersionId, version: row.version + 1 })
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, id)));
  await recordAuditEvent(ctx, {
    action: 'intranet.publication.approved',
    subject: { kind: publicationKind, id },
    reason: 'Reviewed before the demo story starts',
    changes: [{ table: intranetPublication, id, fields: [{ column: intranetPublication.approvedVersionId, to: row.currentVersionId }] }],
  });
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    for (const item of defaults.items.filter(entry => entry.key.includes('catalog.'))) await item.insert(ctx, { previousVersion: null });
    const person = (persona: 'administrator' | 'hr_generalist' | 'manager') => story.persona(persona).personId;
    const industria = story.legalEntity('legal-entity:taruvel-industria');
    const logistica = story.legalEntity('legal-entity:taruvel-logistica');
    const group = await writeIssuer(ctx, { newId: story.id('intranet:issuer:grupo'), kind: 'organization', name: 'Grupo Taruvel' });
    const indust = await writeIssuer(ctx, { newId: story.id('intranet:issuer:industria'), kind: 'legal_entity', referenceId: industria.id, name: 'Taruvel Indústria' });
    const logist = await writeIssuer(ctx, { newId: story.id('intranet:issuer:logistica'), kind: 'legal_entity', referenceId: logistica.id, name: 'Taruvel Logística' });
    const manausPlant = { groups: [[{ kind: 'establishment', values: [story.establishment('establishment:manaus').id] }]] };
    const space = (key: string) => story.id(`intranet:space:${key}`);
    const admin = person('administrator');
    const hr = person('hr_generalist');

    for (const [key, title, text] of [
      ['first-day', 'Seu primeiro dia na Taruvel', 'A equipe de Pessoas explica como será a chegada e combina o horário com você.'],
      ['getting-started', 'Como se preparar para começar', 'Separe os documentos indicados pela equipe de Pessoas. Se tiver dúvidas, fale com seu contato de contratação.'],
    ] as const) {
      const id = story.id(`intranet:welcome:${key}`);
      await writeAnnouncement(ctx, {
        newId: id, authorPersonId: hr, issuerId: group.id, category: 'people', priority: 'normal', welcomeVisible: true,
        authoritativeLocale: 'pt-br', variants: [{ locale: 'pt-br', title, bodyHtml: body(text) }],
      }, { check: false });
      await approvedBefore(ctx, id);
      await writePublication(ctx, await findPublication(ctx, id), {}, { warnings: false });
    }

    const items: DemoAnnouncement[] = [
      { key: 'portal', author: admin, when: story.date({ months: -11 }), issuerId: group.id, category: 'general', priority: 'normal', title: 'Boas-vindas ao novo portal da Taruvel', text: body('A partir de hoje, os comunicados oficiais do grupo ficam reunidos aqui.', 'Cada empresa publica em seu nome; os avisos da sua unidade aparecem nos espaços dela.'), audience: null },
      { key: 'feriados', author: hr, when: story.date({ months: -10 }), issuerId: group.id, category: 'people', priority: 'normal', title: 'Calendário de feriados e pontes do ano', text: body('Publicamos o calendário de feriados nacionais e municipais de cada unidade.', 'As pontes seguem o acordo de cada empresa.'), audience: null },
      { key: 'estacionamento', author: hr, when: story.date({ months: -9 }), issuerId: indust.id, category: 'benefits', priority: 'normal', title: 'Novo convênio de estacionamento na Sede', text: body('O convênio com o estacionamento vizinho à Sede São Paulo começa no próximo mês.', 'O cadastro é feito na recepção, com o crachá.') },
      { key: 'doca', author: hr, when: story.date({ months: -8 }), issuerId: logist.id, category: 'operations', priority: 'normal', title: 'Inauguração da nova doca no CD Curitiba', text: body('A doca 4 do Centro de Distribuição Curitiba entra em operação na segunda-feira.', 'Os horários de recebimento ficam mais distribuídos ao longo do dia.'), attachments: [illustration('doca-4', SCENES.dock, 'Ilustração de caminhões encostados na nova doca 4')] },
      { key: 'semestre', author: admin, when: story.date({ months: -5 }), issuerId: group.id, category: 'general', priority: 'normal', title: 'Resultados do primeiro semestre', text: body('O grupo fechou o semestre com crescimento nas três empresas.', 'Agradecemos a dedicação de todas as equipes.'), english: { title: 'First-half results', text: body('The group closed the half-year with growth in all three companies.', 'Thank you to every team for their commitment.') }, audience: null, attachments: [illustration('docas-do-grupo', SCENES.dock, 'Ilustração das docas de carga'), illustration('equipamentos-do-grupo', SCENES.forklift, 'Ilustração de uma empilhadeira')] },
      { key: 'home-office', author: hr, when: story.date({ months: -3 }), issuerId: indust.id, category: 'people', priority: 'normal', title: 'Atualização da política de trabalho remoto', text: body('A política de trabalho remoto da Taruvel Indústria foi atualizada.', 'O texto completo está com o time de Pessoas.'), expiresAt: Instant.fromLocal(story.date({ months: -1 }), LocalTime.of(18, 0), SAO_PAULO, 'compatible') },
      { key: 'protetor-auricular', author: hr, when: story.date({ months: -1 }), issuerId: indust.id, category: 'safety', priority: 'important', title: 'Uso obrigatório de protetor auricular na linha 3', text: body('Desde segunda-feira, o protetor auricular é obrigatório em toda a área da linha 3.', 'Os protetores estão disponíveis no almoxarifado da fábrica.'), audience: manausPlant, attachments: [illustration('protetor-auricular', SCENES.earProtection, 'Ilustração de um protetor auricular pendurado ao lado da linha 3')] },
      { key: 'turnos', author: person('manager'), when: story.date({ days: -14 }), spaceId: space('producao'), category: 'operations', priority: 'normal', title: 'Escala de turnos de dezembro', text: body('A escala de dezembro já está no quadro da Produção.', 'Trocas de turno devem ser combinadas com a coordenação até o dia 20.') },
      { key: 'empilhadeiras', author: hr, when: story.date({ days: -3 }), spaceId: space('fabrica-manaus'), issuerId: indust.id, category: 'safety', priority: 'normal', title: 'Manutenção preventiva das empilhadeiras', text: body('As empilhadeiras 2 e 5 passam por manutenção preventiva nesta semana.', 'A área de carga fica sinalizada durante o serviço.'), audience: null, attachments: [illustration('empilhadeira', SCENES.forklift, 'Ilustração de uma empilhadeira amarela ao lado das prateleiras')] },
      { key: 'sistemas', author: admin, when: story.date({ days: -2 }), spaceId: space('tecnologia'), issuerId: group.id, category: 'operations', priority: 'normal', title: 'Janela de manutenção dos sistemas', text: body('Os sistemas internos ficam indisponíveis no sábado, das 8h às 12h.'), audience: null },
      { key: 'visita-familias', author: hr, when: story.date({ days: -5 }), issuerId: indust.id, category: 'event', priority: 'normal', title: 'Visita das famílias à fábrica', text: body('As famílias conheceram a fábrica durante a visita guiada.'), audience: manausPlant, showsChildren: true, imageAuthorization: { reference: 'Autorização fictícia dos responsáveis — visita das famílias' }, attachments: [illustration('visita-familias', SCENES.familyVisit, 'Ilustração de uma pessoa adulta e uma criança durante a visita')] },
    ];

    const published = new Map<string, Id>();
    for (const item of items) {
      const id = story.id(`intranet:announcement:${item.key}`);
      const variants = [{ locale: 'pt-br', title: item.title, bodyHtml: item.text }, ...(item.english ? [{ locale: 'en', title: item.english.title, bodyHtml: item.english.text }] : [])];
      await at(ctx, item.when, async (past) => {
        await writeAnnouncement(past, {
          newId: id,
          authorPersonId: item.author,
          spaceId: item.spaceId ?? null,
          issuerId: item.issuerId ?? null,
          category: item.category,
          priority: item.priority,
          ...(item.audience === undefined ? {} : { audience: item.audience }),
          expiresAt: item.expiresAt ?? null,
          authoritativeLocale: 'pt-br',
          variants,
          attachments: item.attachments ?? null,
          ...(item.showsChildren ? { showsChildren: true, imageAuthorization: item.imageAuthorization } : {}),
        }, { check: false });
        if (item.priority === 'important' || item.showsChildren) await approvedBefore(past, id);
        await writePublication(past, await findPublication(past, id), {}, { warnings: false });
      });
      published.set(item.key, id);
    }

    // The systems window was corrected the next day: a second, material version.
    await at(ctx, story.date({ days: -1 }), async (past) => {
      const id = published.get('sistemas')!;
      const row = await findPublication(past, id);
      await writeAnnouncement(past, {
        id,
        issuerId: group.id,
        category: 'operations',
        priority: 'normal',
        authoritativeLocale: 'pt-br',
        variants: [{ locale: 'pt-br', title: 'Janela de manutenção dos sistemas', bodyHtml: body('Os sistemas internos ficam indisponíveis no sábado, das 8h às 14h.', 'A janela foi ampliada para a troca do servidor de arquivos.') }],
        changeKind: 'material',
        changeNote: 'Janela ampliada até as 14h.',
      }, { check: false });
      await writePublication(past, await findPublication(past, row.id), {}, { warnings: false });
    });

    // The plant's safety rule stays pinned for ten more days.
    const now = ctx.clock.now();
    await writePin(ctx, await findPublication(ctx, published.get('protetor-auricular')!), Instant.plus(now, Duration.hours(24 * 10)));

    // Next week's gathering is scheduled; Logística's new procedure waits for review.
    const gathering = story.id('intranet:announcement:encontro');
    await writeAnnouncement(ctx, {
      newId: gathering,
      authorPersonId: admin,
      issuerId: group.id,
      category: 'event',
      priority: 'normal',
      authoritativeLocale: 'pt-br',
      variants: [{ locale: 'pt-br', title: 'Encontro de fim de ano', bodyHtml: body('O encontro de fim de ano será no dia 12, nas três unidades.', 'Os detalhes de cada local seguem por unidade.') }],
      audience: null,
    }, { check: false });
    await writePublication(ctx, await findPublication(ctx, gathering), { at: Instant.fromLocal(story.date({ days: 7 }), LocalTime.of(10, 0), SAO_PAULO, 'compatible') }, { warnings: false });

    const procedure = story.id('intranet:announcement:conferencia');
    await writeAnnouncement(ctx, {
      newId: procedure,
      authorPersonId: hr,
      issuerId: logist.id,
      category: 'operations',
      priority: 'important',
      authoritativeLocale: 'pt-br',
      variants: [{ locale: 'pt-br', title: 'Novo procedimento de conferência de cargas', bodyHtml: body('A conferência de cargas passa a ter dupla checagem na expedição.', 'O treinamento acontece nos dois turnos da próxima semana.') }],
      // Its picture has no alternative text yet: the editor shows the warning.
      attachments: [illustration('conferencia', SCENES.dock, null)],
    }, { check: false });
    await writeSubmission(ctx, await findPublication(ctx, procedure), await findIssuer(ctx, logist.id));
  },
};
