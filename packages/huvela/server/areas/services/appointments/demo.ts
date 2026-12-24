/**
 * Operation group `appointments`'s part of the `services` area's demo: `null`, or `{ seed(ctx,
 * story) }` adding this group's facts through entry points, with ids derived from story keys. The
 * area's `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import type { DemoStory } from '../../../demo';
import { type CommandContext, withActor, withClock } from '../../../kernel/http';
import { Instant, LocalTime, TimeZone, fixedClock } from '../../../kernel/time';
import { book, cancelAppointment, recordOutcome, reschedule, saveAppointmentType, saveAvailability, slots } from './index';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory) {
    const admin = withActor(ctx, { kind: 'user', userId: 'demo-persona:administrator', name: 'Helena' }, ['huvela.services.configure']);
    const hr = withActor(ctx, { kind: 'user', userId: 'demo-persona:hr_generalist', name: 'Bruno' }, ['huvela.services.handle']);
    const payroll = withActor(ctx, { kind: 'user', userId: 'demo-persona:payroll_analyst', name: 'Larissa' }, ['huvela.services.handle']);
    const establishmentId = story.establishment('establishment:sao-paulo').id;
    const zone = TimeZone.parse('America/Sao_Paulo');
    await saveAppointmentType(admin, { desk: 'hr', key: 'office-hours', label: 'Conversa com o RH', minutes: 30, buffer: 15, modes: ['in_person', 'phone'], place: 'Central de RH', openLimit: 5 });
    await saveAppointmentType(admin, { desk: 'payroll', key: 'payroll-questions', label: 'Dúvidas sobre a folha', minutes: 20, assignment: 'named', modes: ['phone'] });
    for (const weekday of [1, 2, 3, 4, 5]) {
      const window = { establishmentId, weekday, start: '09:00', end: '15:00', zone, validFrom: story.date({ days: -30 }) };
      await saveAvailability(hr, { ...window, desk: 'hr' });
      await saveAvailability(payroll, { ...window, desk: 'payroll' });
    }
    const relationshipId = story.persona('employee').relationshipId;
    const past = withClock(hr, fixedClock(Instant.startOfDay(story.date({ days: -15 }), TimeZone.utc)));
    const previous = await slots(past, { typeKey: 'office-hours', relationshipId, opener: 'agent', from: story.date({ days: -13 }), to: story.date({ days: -2 }) });
    const upcoming = await slots(hr, { typeKey: 'office-hours', relationshipId, opener: 'agent', from: story.date({ days: 1 }), to: story.date({ days: 14 }) });
    const spaced = (rows: typeof previous) => rows.filter(row => Instant.inZone(row.start, zone).time === LocalTime.of(9, 0));
    const [completedAt, missedAt] = spaced(previous);
    const [cancelAt, movedFrom, movedTo, bookedAt] = spaced(upcoming);
    if (!completedAt || !missedAt || !cancelAt || !movedFrom || !movedTo || !bookedAt) throw new Error('The demo needs six business days of appointment slots');
    const input = { typeKey: 'office-hours', relationshipId, opener: 'agent', mode: 'phone' } as const;
    const completed = await book(past, { ...input, start: completedAt.start });
    const missed = await book(past, { ...input, start: missedAt.start });
    await recordOutcome(hr, { id: completed.id, state: 'completed', note: 'Orientações de atendimento apresentadas.' });
    await recordOutcome(hr, { id: missed.id, state: 'no_show' });
    const cancelled = await book(hr, { ...input, start: cancelAt.start });
    await cancelAppointment(hr, { id: cancelled.id, reason: 'Atendimento por telefone resolvido antes do horário.' });
    const moved = await book(hr, { ...input, start: movedFrom.start });
    await reschedule(hr, { id: moved.id, start: movedTo.start });
    await book(hr, { ...input, start: bookedAt.start });
  },
};
