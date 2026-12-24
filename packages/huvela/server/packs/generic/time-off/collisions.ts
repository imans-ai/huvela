/**
 * The `generic` Country Pack's implementation of the `time-off.collisions` port: every whole-day
 * collision is refused; HR may override it into an interruption with a reason. Registered from the
 * `time-off` area's `absences` composition part.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type AbsenceCollisionsPort, type CollisionAnswer, absenceCollisionsPort } from '../../../areas/time-off/ports';
import { generic } from '../pack';

function resolveCollision(): CollisionAnswer {
  return { outcome: 'refuse', reasonKey: 'huvela.pack.generic.time_off.collisions.overlap' };
}

const implementation: AbsenceCollisionsPort = { resolveCollision };

export const genericAbsenceCollisions = implementPort(generic, absenceCollisionsPort, implementation);
