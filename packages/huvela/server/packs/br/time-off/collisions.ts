/**
 * The `br` Country Pack's implementation of the `time-off.collisions` port
 * (eSocial FAQ on overlapping leaves): a birth (a parental leave) during vacation
 * ends the vacation the day before and returns the unused days; a sickness or an accident during
 * vacation does not suspend it in Brazil, so the incoming fact is kept as a record and the vacation
 * continues; anything else is refused, and HR may record an interruption with a reason. Registered
 * from the `time-off` area's `absences` composition part. Needs specialist validation.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type AbsenceCollisionsPort, type CollidingAbsence, type CollisionAnswer, absenceCollisionsPort } from '../../../areas/time-off/ports';
import { br } from '../pack';

const REASONS = 'huvela.pack.br.time_off.collisions';

function resolveCollision(running: CollidingAbsence, incoming: CollidingAbsence): CollisionAnswer {
  if (running.category === 'vacation' && incoming.category === 'parental') return { outcome: 'interrupt_return', reasonKey: `${REASONS}.birth_during_vacation` };
  if (running.category === 'vacation' && (incoming.category === 'sickness' || incoming.category === 'work_accident')) {
    return { outcome: 'evidence_only', reasonKey: `${REASONS}.sickness_during_vacation` };
  }
  return { outcome: 'refuse', reasonKey: `${REASONS}.overlap` };
}

const implementation: AbsenceCollisionsPort = { resolveCollision };

export const brAbsenceCollisions = implementPort(br, absenceCollisionsPort, implementation, {
  level: 'partial',
  notes: ['huvela.pack.br.time_off.notes.collisions_needs_validation'],
});
