/**
 * Composition registration of operation group `programmes` of the `safety` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/safety.ts`, in the group order.
 */
import { ethicsChannelStatus } from '../../areas/governance';
import { certificationStatus } from '../../areas/learning';
import { accidentAgenda, committeeAgenda, periodicDutyAgenda, programmeKind } from '../../areas/safety';
import { registerProgrammeEvidence } from '../../areas/safety/ports';
import { absence } from '../../areas/time-off';
import { attendanceHours } from '../../areas/worktime';
import { registerAgendaSource } from '../../kernel/agenda';
import { registerPortImplementation } from '../../kernel/country';
import { acceptanceStates, listPolicies } from '../../kernel/documents';
import { HuvelaError } from '../../kernel/errors';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { subjectKinds } from '../../kernel/ids';
import { relationshipFacts } from '../../kernel/people-port';
import { LocalDate, TimeZone, today } from '../../kernel/time';
import { brSafetyProgrammes } from '../../packs/br/safety/programmes';
import { genericSafetyProgrammes } from '../../packs/generic/safety/programmes';
import { register as registerAnalytics } from './analytics';

const missingEvidence = (error: unknown) => error instanceof HuvelaError && ['no_access', 'no_permission', 'not_found', 'unsupported'].includes(error.code);
const activeAtSite = (ctx: OperationContext, establishmentId: Id, to: LocalDate) => relationshipFacts(ctx, {
  on: LocalDate.min(to, today(ctx.clock, TimeZone.utc)), predicates: [{ kind: 'establishment', values: [establishmentId] }],
});

export function register(): void {
  registerAnalytics();
  subjectKinds.register(programmeKind, 'safety');
  registerPortImplementation(brSafetyProgrammes, genericSafetyProgrammes);
  registerAgendaSource({ ...accidentAgenda, async items(ctx, query) {
    const answers = await Promise.all([accidentAgenda, committeeAgenda, periodicDutyAgenda].map(source => source.items(ctx, query)));
    return { status: 'answered', items: answers.flatMap(answer => answer.status === 'answered' ? answer.items : []) };
  } });
  registerProgrammeEvidence({
    async channel(ctx, legalEntityId) {
      const status = await ethicsChannelStatus(ctx, { legalEntityId });
      return status.receiving ? 'met' : 'gap';
    },
    async acceptance(ctx, { policyId, legalEntityId, establishmentId, to }) {
      try {
        const policy = (await listPolicies(ctx, {})).find(row => row.id === policyId && row.legalEntityId === legalEntityId && row.currentVersionId);
        if (!policy) return 'unknown';
        const workers = await activeAtSite(ctx, establishmentId, to);
        const people = [...new Set(workers.map(row => row.personId))];
        if (!people.length) return 'unknown';
        for (let index = 0; index < people.length; index += 5000) {
          const cohort = people.slice(index, index + 5000);
          const states = await acceptanceStates(ctx, { policyId, personIds: cohort });
          if (cohort.some(id => states[id] !== 'accepted')) return 'gap';
        }
        return 'met';
      }
      catch (error) {
        if (missingEvidence(error)) return 'unknown';
        throw error;
      }
    },
    async training(ctx, { establishmentId, to, certificationCode }) {
      const workers = await activeAtSite(ctx, establishmentId, to);
      if (!workers.length) return 'unknown';
      const rows = await Promise.all(workers.map(worker => certificationStatus(ctx, { relationshipId: worker.relationshipId, certificationCodes: [certificationCode], date: worker.on })));
      const states = rows.map(entry => entry[0]?.status);
      if (states.some(status => status === 'unknown' || status === undefined)) return 'unknown';
      return states.every(status => status === 'met' || status === 'expiring') ? 'met' : 'gap';
    },
    async exposureHours(ctx, { establishmentId, month }) {
      let seconds = 0;
      // Resolve each Operational Day separately so transfers do not send a month's hours to the wrong site.
      for (let on = month; on <= LocalDate.endOfMonth(month); on = LocalDate.addDays(on, 1)) {
        const facts = await relationshipFacts(ctx, { on, predicates: [{ kind: 'establishment', values: [establishmentId] }] });
        for (const worker of facts) {
          if (worker.start > on || (worker.end && worker.end < on)) continue;
          const worked = await attendanceHours(ctx, { relationshipId: worker.relationshipId, from: on, to: on });
          if (worked === null) return null;
          seconds += worked;
        }
      }
      return seconds > 0 ? { hours: seconds / 3600, source: 'measured' } : null;
    },
    async lostDays(ctx, { absenceId, from, to }) {
      try {
        const linked = await absence(ctx, { absenceId });
        if (linked.state !== 'confirmed' || linked.category !== 'work_accident') return null;
        const days = new Set<LocalDate>();
        for (const segment of linked.segments) {
          if (!segment.endsOn) return null;
          for (let on = LocalDate.max(from, segment.startsOn); on <= LocalDate.min(to, segment.endsOn); on = LocalDate.addDays(on, 1)) days.add(on);
        }
        return days.size;
      }
      catch (error) {
        if (missingEvidence(error)) return null;
        throw error;
      }
    },
  });
}
