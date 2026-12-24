/**
 * Composition registration of operation group `offboarding` of the `journeys` area: its subject
 * kinds and capabilities; the guard of `termination` (ADR 0082: a termination outside a group
 * transfer, an import or a Correction carries an Offboarding Case with a current Dismissal
 * Assessment); the case's use of the authority kind `people.movement_case` (the case follows its
 * termination when it is applied or its authority ends); the Notification type; and time off's
 * Protection Facts as a protection source of the assessment. Run at boot by
 * `server/composition/journeys.ts`, in the group order.
 *
 * The termination step's hand-over from the people area is registered with hiring's part of it by
 * `./hiring.ts` (one hand-over at a time). The occupational-health and `rules` sources and the
 * Journey Actions `time-off.settlement`, `payroll.termination_settlement` and
 * `payroll.termination_filing` are registered by their owners.
 */
import { onTerminationChanged, offboardingNotificationTypes, registerOffboarding, terminationGuard } from '../../areas/journeys';
import { type ProtectionFinding, registerProtectionSource } from '../../areas/journeys/ports';
import { movementApplied, movementAuthorityEnded, registerMovementGuard } from '../../areas/people';
import { protections } from '../../areas/time-off';
import { HuvelaError } from '../../kernel/errors';
import { registerPortImplementation } from '../../kernel/country';
import { registerNotificationType } from '../../kernel/notifications';
import { subscribe } from '../../kernel/outbox';
import { collectiveDismissalProtection } from '../../kernel/rules';
import { LocalDate } from '../../kernel/time';
import { brOffboarding } from '../../packs/br/journeys/offboarding';

/** How a leave-derived Protection Fact weighs on a dismissal before the pack classifies it: pregnancy blocks, an accident asks for legal review. */
const OUTCOME_OF_BASIS: Readonly<Record<string, ProtectionFinding['outcome']>> = { pregnancy: 'block', work_accident: 'review', paternity: 'warn' };

export function register(): void {
  registerPortImplementation(brOffboarding);
  registerOffboarding();
  registerMovementGuard('termination', terminationGuard);
  for (const type of offboardingNotificationTypes) registerNotificationType(type);

  registerProtectionSource({
    key: 'rules.protection_clauses', owner: 'rules',
    async assess(ctx, input) {
      const source = 'rules.protection_clauses';
      const found = new Map<string, ProtectionFinding>();
      for (let date = input.from; date <= input.until; date = LocalDate.addDays(date, 1)) {
        const reading = await collectiveDismissalProtection(ctx, { relationshipId: input.relationshipId, date });
        if (reading.unknown) found.set('unknown', { source, code: 'applicability_unknown', outcome: 'unknown' });
        for (const clause of reading.clauses) {
          const previous = found.get(clause);
          found.set(clause, { source, code: `clause:${clause}`, outcome: 'review', from: previous?.from ?? date, until: date });
        }
      }
      return [...found.values()];
    },
  });

  subscribe(movementApplied, {
    name: 'journeys.offboardingOnApplied',
    handle: async (ctx, event) => {
      if (event.data.type === 'termination') await onTerminationChanged(ctx, event.data.movementId);
    },
  });
  subscribe(movementAuthorityEnded, {
    name: 'journeys.offboardingOnAuthorityEnded',
    handle: async (ctx, event) => onTerminationChanged(ctx, event.data.movementId),
  });

  registerProtectionSource({
    key: 'time-off.protection_facts',
    owner: 'time-off',
    async assess(ctx, input) {
      const facts = await protections(ctx, { relationshipId: input.relationshipId }).catch((error: unknown) => {
        // A reader time off does not let see its facts learns nothing: the source cannot say.
        if (error instanceof HuvelaError) return null;
        throw error;
      });
      if (facts === null) return [{ source: 'time-off.protection_facts', outcome: 'unknown', code: 'not_readable' }];
      return facts
        .filter(fact => fact.state === 'proposed' || fact.state === 'confirmed')
        .filter(fact => LocalDate.compare(fact.windowFrom, input.until) <= 0 && (fact.windowTo === null || LocalDate.compare(fact.windowTo, input.from) >= 0))
        .map(fact => ({
          source: 'time-off.protection_facts', outcome: fact.basis ? OUTCOME_OF_BASIS[fact.basis] ?? 'review' : 'review', code: fact.basis ?? 'protected',
          from: fact.windowFrom, until: fact.windowTo,
        }));
    },
  });
}
