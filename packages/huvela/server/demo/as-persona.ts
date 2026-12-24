/**
 * A persona's own reads in the demo story ("Demo data": the access log holds entries the seed
 * itself produced). A seed opens what a persona would open (their own occupational health
 * certificate, a colleague's record) through the same entry point a signed-in user calls, so the
 * read is checked against the persona's Grants and link and logged under their name, as a real read
 * is.
 *
 * `asPersona(ctx, { story, persona, permissions }, (as) => …)` calls `read` with a copy of the
 * seed's context acting as the persona's Host User (`demo-persona:<key>`, under the name the access
 * seed gave them) and holding only the Host Permissions given; the copy joins the load's one
 * transaction. The seam's rules:
 *
 * - Only inside the demo load: anywhere else it is refused, so it cannot act as anyone in a real
 *   request (and `withActor` refuses production).
 * - The persona acts only where they are somebody: the `access` seed linked their Host User to
 *   their Person and the context's people port has them in force, as in the development load.
 *   Elsewhere (a test that loads a few seeds, or the seeds over a fake people port) `read` is not
 *   called and the answer is `null`, so a seed that reads as a persona needs no dependency on
 *   `access`: the list runs `access` first.
 */
import type { PermissionCode } from '@imans/app-kit';
import { PERSONA_USER_PREFIX, accessContext } from '../kernel/access';
import { HuvelaError } from '../kernel/errors';
import { type CommandContext, withActor } from '../kernel/http';
import type { DemoStory, PersonaCode } from './domain/story';

/** The name of the runner's command: the only operation `asPersona` runs inside. */
const LOAD_OPERATION = 'demo.load';

export interface PersonaReader {
  readonly story: DemoStory;
  readonly persona: PersonaCode;
  /** The Host Permissions the persona's Host Role gives them: what `ctx.can` answers in `read`. */
  readonly permissions: readonly PermissionCode[];
}

/**
 * Runs `read` with a context acting as a persona of the story, inside the demo load; `null`, without
 * calling it, where the persona is not linked or not in force.
 */
export async function asPersona<T>(ctx: CommandContext, reader: PersonaReader, read: (as: CommandContext) => Promise<T>): Promise<T | null> {
  if (ctx.operation !== LOAD_OPERATION) {
    throw new HuvelaError('unsupported', { message: `asPersona() acts as a persona inside the demo load only, not in ${ctx.operation}` });
  }
  const persona = reader.story.persona(reader.persona);
  const person = reader.story.persons.find(item => item.id === persona.personId);
  // The name the access seed recorded for the persona's Host User, so acting as them changes nothing of it.
  const name = person ? `${(person.socialName ?? person.civilName).given} ${(person.socialName ?? person.civilName).family}` : persona.key;
  const as = withActor(ctx, { kind: 'user', userId: `${PERSONA_USER_PREFIX}${persona.key}`, name }, reader.permissions);
  const access = await accessContext(as);
  if (access.personId !== persona.personId || access.relationshipIds.length === 0) return null;
  return read(as);
}
