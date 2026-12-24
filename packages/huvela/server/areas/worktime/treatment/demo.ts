/**
 * Operation group `treatment`'s part of the `worktime` area's demo: on São Paulo office workers, on
 * weekdays of the last two weeks, one Treatment Request in each state (`draft`, `requested`,
 * `applied` by the line manager's approval and by HR directly, `rejected`, `withdrawn`,
 * `needs_revision`, `superseded`), an HR inclusion applied and contested, a Contest answered, a
 * Declared Time for a trip waiting for the manager and one applied, and a bulk Justification of a
 * late entry tied to a kiosk outage at the Curitiba warehouse. Texts a customer would type are in
 * Brazilian Portuguese. It runs before the `results` part, which computes the days with the applied
 * treatment.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import { type DemoRequest, seedDemoTreatment } from './seed';

const SAO_PAULO = TimeZone.parse('America/Sao_Paulo');
const at = (date: LocalDate, time: string) => Instant.fromLocal(date, LocalTime.parse(time), SAO_PAULO, 'compatible');

/** The `n`-th weekday before the anchor (1: the last one). */
function weekdayBefore(anchor: LocalDate, n: number): LocalDate {
  let date = anchor;
  let found = 0;
  while (found < n) {
    date = LocalDate.addDays(date, -1);
    if (LocalDate.dayOfWeek(date) <= 5) found += 1;
  }
  return date;
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const working = (establishment: string) => story.relationships.filter(item => !item.draft
      && item.kind === 'employee'
      && item.end === null
      && item.establishmentId === story.establishment(establishment).id
      && LocalDate.compare(item.start, LocalDate.addDays(story.anchor, -30)) < 0);
    const office = working('establishment:sao-paulo').slice(0, 8);
    const warehouse = working('establishment:curitiba').slice(0, 3);
    const p = office.map(item => item.id);
    const [p0, p1, p2, p3, p4, p5, p6, p7] = p;
    if (!p0 || !p1 || !p2 || !p3 || !p4 || !p5 || !p6 || !p7) return;
    const day = (n: number) => weekdayBefore(story.anchor, n);
    const id = (key: string) => story.id(`worktime:treatment:${key}`);
    const requests: DemoRequest[] = [
      {
        id: id('requested'),
        relationshipId: p0,
        day: day(2),
        state: 'requested',
        origin: 'worker',
        reason: 'Esqueci de marcar a saída.',
        include: { id: id('requested:include'), instant: at(day(2), '17:52'), timeZone: SAO_PAULO, direction: 'out', reasonCode: 'forgot_to_punch' },
      },
      {
        id: id('draft'),
        relationshipId: p1,
        day: day(1),
        state: 'draft',
        origin: 'worker',
        reason: null,
        justification: { id: id('draft:justification'), deviation: 'late', reasonCode: 'transport_delay', disposition: 'none' },
      },
      {
        id: id('hr-applied'),
        relationshipId: p2,
        day: day(5),
        state: 'applied',
        origin: 'hr',
        reason: 'Relógio indisponível pela manhã; entrada informada pela chefia.',
        include: { id: id('hr-applied:include'), instant: at(day(5), '08:03'), timeZone: SAO_PAULO, direction: 'in', reasonCode: 'device_unavailable' },
      },
      {
        id: id('rejected'),
        relationshipId: p3,
        day: day(7),
        state: 'rejected',
        origin: 'worker',
        reason: 'Saída às 19h por reunião.',
        include: { id: id('rejected:include'), instant: at(day(7), '19:00'), timeZone: SAO_PAULO, direction: 'out', reasonCode: 'mandatory_meeting' },
        decisionComment: 'Não houve reunião nesse dia; registre o horário real.',
      },
      {
        id: id('withdrawn'),
        relationshipId: p4,
        day: day(8),
        state: 'withdrawn',
        origin: 'worker',
        reason: 'Pedido em duplicidade.',
        justification: { id: id('withdrawn:justification'), deviation: 'early_leave', reasonCode: 'personal_matter', disposition: 'compensate_from_bank' },
      },
      {
        id: id('needs-revision'),
        relationshipId: p5,
        day: day(4),
        state: 'needs_revision',
        origin: 'worker',
        reason: 'Entrada não registrada.',
        include: { id: id('needs-revision:include'), instant: at(day(4), '08:00'), timeZone: SAO_PAULO, direction: 'in', reasonCode: 'forgot_to_punch' },
      },
      {
        id: id('superseded'),
        relationshipId: p6,
        day: day(3),
        state: 'superseded',
        origin: 'worker',
        reason: 'Primeira versão do pedido.',
        justification: { id: id('superseded:justification'), deviation: 'late', reasonCode: 'transport_delay', disposition: 'none' },
        supersededBy: id('approved'),
      },
      {
        id: id('approved'),
        relationshipId: p6,
        day: day(3),
        state: 'applied',
        origin: 'worker',
        reason: 'Atraso por pane no metrô, com declaração da operadora.',
        justification: { id: id('approved:justification'), deviation: 'late', reasonCode: 'transport_delay', disposition: 'excused_paid' },
      },
    ];
    const bulkDay = weekdayBefore(story.anchor, 6);
    await seedDemoTreatment(ctx, {
      requests,
      declared: [
        { id: id('trip-waiting'), relationshipId: p7, day: day(1), startsAt: at(day(1), '07:00'), endsAt: at(day(1), '18:00'), timeZone: SAO_PAULO, reasonCode: 'business_travel', note: 'Visita à fábrica de Manaus.', apply: false },
        { id: id('trip-applied'), relationshipId: p7, day: day(9), startsAt: at(day(9), '08:00'), endsAt: at(day(9), '16:00'), timeZone: SAO_PAULO, reasonCode: 'external_work', note: 'Atendimento a cliente em Campinas.', apply: true },
      ],
      contests: [
        { id: id('contest-open'), requestId: id('hr-applied'), text: 'Cheguei às 7h45, não às 8h03.' },
        { id: id('contest-answered'), requestId: id('approved'), text: 'O atraso foi de 20 minutos, não 35.', answer: { state: 'partly_upheld', text: 'Conferido com a portaria: 25 minutos. O ajuste será incluído.' } },
      ],
      bulk: warehouse.length === 0
        ? []
        : [{
            batchId: id('bulk:kiosk-outage'),
            items: warehouse.map(item => ({ id: id(`bulk:kiosk-outage:${item.key}`), relationshipId: item.id, day: bulkDay, deviation: 'late' as const })),
            reasonCode: 'system_outage',
            disposition: 'excused_paid',
            note: 'Quiosque do depósito fora do ar das 6h às 7h; entradas registradas após o retorno.',
          }],
    });
  },
};
