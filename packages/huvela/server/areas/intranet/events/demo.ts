import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { cancelEvent, respondToEvent, saveEvent } from './commands';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const view = 'huvela.intranet.view';
    await asPersona(ctx, { story, persona: 'administrator', permissions: [view, 'huvela.intranet.events_manage'] }, async (as) => {
      const when = (days: number, start = '17:00:00Z', end = '18:00:00Z') => {
        const day = story.date({ days });
        return { zone: 'America/Sao_Paulo', startsAt: `${day}T${start}`, endsAt: `${day}T${end}` };
      };
      const first = story.date({ days: 3 });
      await saveEvent(as, {
        title: 'Conversa com a direção', bodyHtml: '<p>Uma conversa aberta sobre os planos do Grupo Taruvel.</p>',
        place: 'Auditório em São Paulo', link: 'https://example.com/encontro-taruvel', timing: when(3),
        series: { frequency: 'monthly', until: LocalDate.addMonths(first, 11) },
      });
      const party = await saveEvent(as, {
        title: 'Encontro de fim de ano', bodyHtml: '<p>Vamos celebrar juntos o fechamento do ano.</p>', place: 'Pátio da fábrica',
        timing: when(24, '22:00:00Z', '23:00:00Z'), capacity: 1, rsvp: 'open', offHours: true, photographyNotice: 'Haverá fotografias no encontro.', reminderDays: 0,
      });
      for (const persona of ['manager', 'employee'] as const) {
        await asPersona(ctx, { story, persona, permissions: [view] }, reader => respondToEvent(reader, { id: party.id, response: 'going' }));
      }
      const cancelled = await saveEvent(as, { title: 'Visita ao centro de distribuição', bodyHtml: '<p>Visita guiada pela equipe de logística.</p>', place: 'Centro de distribuição', timing: when(10) });
      await cancelEvent(as, { id: cancelled.id }, { expectedVersion: cancelled.version });
    });
    await asPersona(ctx, { story, persona: 'manager', permissions: [view] }, async (as) => {
      const first = story.date({ days: 2 });
      await saveEvent(as, {
        spaceId: story.id('intranet:space:producao'), title: 'Conversa sobre prevenção', bodyHtml: '<p>Conversa opcional sobre prevenção no dia a dia, sem lista de presença.</p>',
        place: 'Sala da produção, Manaus', timing: { zone: 'America/Manaus', startsAt: `${first}T15:00:00Z`, endsAt: `${first}T15:30:00Z` },
        series: { frequency: 'weekly', until: LocalDate.addDays(first, 49) },
      });
    });
  },
};
