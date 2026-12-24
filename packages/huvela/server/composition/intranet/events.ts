import { onEventPersonChanged, registerEventSource, registerEventWork } from '../../areas/intranet';
import { movementApplied, relationshipCancelled } from '../../areas/people';
import { celebrationEventSource } from '../../areas/recognition';
import { linkedPersonOf } from '../../kernel/access';
import { calendarYear } from '../../kernel/calendar';
import { HuvelaError } from '../../kernel/errors';
import type { Id } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { UNKNOWN, relationshipFacts } from '../../kernel/people-port';
import { LocalDate, TimeZone, today } from '../../kernel/time';

export function register(): void {
  registerEventWork();
  subscribe(movementApplied, { name: 'intranet.eventsAfterMovement', handle: async (ctx, { data }) => onEventPersonChanged(ctx, data) });
  subscribe(relationshipCancelled, { name: 'intranet.eventsAfterCancellation', handle: async (ctx, { data }) => onEventPersonChanged(ctx, { personId: data.personId, effectiveDate: data.startDate }) });
  registerEventSource({
    key: 'calendar.holidays', labelKey: 'huvela.intranet.events.layers.holidays',
    async entries(ctx, { from, to }) {
      const person = await linkedPersonOf(ctx);
      if (!person) return [];
      const facts = await relationshipFacts(ctx, { personIds: [person], on: today(ctx.clock, TimeZone.utc) });
      const locations = new Map<Id, { legalEntityId?: Id; establishmentId?: Id }>(facts.map(fact => fact.establishmentId === UNKNOWN
        ? [fact.legalEntityId, { legalEntityId: fact.legalEntityId }] as const
        : [fact.establishmentId, { establishmentId: fact.establishmentId }] as const));
      const entries = [];
      for (const [id, scope] of locations) {
        for (let year = LocalDate.parts(from).year; year <= LocalDate.parts(to).year; year++) {
          try {
            const calendar = await calendarYear(ctx, { ...scope, year });
            if (calendar.status !== 'found') continue;
            for (const [index, holiday] of calendar.holidays.entries()) {
              if (holiday.scope === 'organization' || holiday.date < from || holiday.date > to) continue;
              const title = 'text' in holiday.name ? holiday.name.text : '';
              const labelKey = 'key' in holiday.name ? holiday.name.key : undefined;
              entries.push({ id: `${id}:${holiday.date}:${index}`, date: holiday.date, title, ...(labelKey ? { labelKey } : {}) });
            }
          }
          catch (error) {
            if (!(error instanceof HuvelaError && error.code === 'not_found')) throw error;
          }
        }
      }
      return entries;
    },
  });
  registerEventSource({
    key: celebrationEventSource.key, labelKey: 'huvela.intranet.events.layers.celebrations',
    async entries(ctx, window) {
      return (await celebrationEventSource.entries(ctx, window)).map(({ id, name, date, kind }) => ({
        id, title: name ?? '', date, labelKey: `huvela.intranet.events.celebrations.${kind}`,
      }));
    },
  });
}
