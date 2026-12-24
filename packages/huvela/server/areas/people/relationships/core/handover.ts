/**
 * The hand-over to `journeys` as the two pages that use it see it. `journeys` registers one
 * `JourneyHandover` (`./ports.ts`); until it does, both pages behave as before.
 *
 * - `handoverOptions(ctx, {})`: which parts are registered, read by `/huvela/people/new` and by the
 *   termination step of the ending form.
 * - `handOverHiring(ctx, { personId })`: after the new-person page created the Person, opens a
 *   Hiring Case for them (source `manual`) and answers where the page goes next.
 * - `handOverTermination` (in `../chains/ending.ts`, with the termination's own checks): the
 *   termination step's last day and reason open an Offboarding Case instead of the Movement.
 *
 * Both commands authorize as the page they replace, record their own audit event, and refuse a
 * destination outside `/huvela/`.
 */
import { recordAuditEvent } from '../../../../kernel/audit';
import { defineCommand, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { personKind } from '../../identity/persons/kinds';
import { findPerson } from '../../identity/persons/person-rows';
import { authorizeAboutPerson } from '../../identity/persons/reach';
import { refuse } from './errors';
import { type HandoverOpened, journeyHandover } from './ports';

/** Which parts of the hand-over are registered. */
export interface HandoverOptions {
  /** `/huvela/people/new` opens a Hiring Case for the Person it creates. */
  readonly hiring: boolean;
  /** The termination step opens an Offboarding Case. */
  readonly offboarding: boolean;
}

/** What was opened, and the page under `/huvela/` the screen goes to. */
export interface HandoverView {
  readonly caseId: Id;
  readonly to: string;
}

export const handoverOptions = defineQuery('people.handoverOptions', async (_ctx, _input: Record<string, never>): Promise<HandoverOptions> => {
  const handover = journeyHandover();
  return { hiring: Boolean(handover?.openHiring), offboarding: Boolean(handover?.openOffboarding) };
});

/** The refusal a page shows when `journeys` registered no such part. */
export const handoverUnavailable = () => refuse('domain_rule_violated', 'handover_unavailable');

/** What `journeys` answered, with its destination checked: a page of Huvela, never another site. */
export function handedOver(opened: HandoverOpened): HandoverView {
  if (!/^\/huvela\/[\w./?=&%-]*$/.test(opened.to) || opened.to.includes('//')) throw new TypeError(`A hand-over goes to a page under /huvela/, not "${opened.to}"`);
  return { caseId: opened.caseId, to: opened.to };
}

export interface HandOverHiringInput {
  readonly personId: Id;
}

/**
 * Opens a Hiring Case in `journeys` for a Person the new-person page created (HR,
 * `huvela.people.manage` over the Person). The case drafts the relationship itself.
 */
export const handOverHiring = defineCommand('people.handOverHiring', async (ctx, input: HandOverHiringInput): Promise<HandoverView> => {
  const handover = journeyHandover();
  if (!handover?.openHiring) throw handoverUnavailable();
  const person = await findPerson(ctx, input.personId);
  await authorizeAboutPerson(ctx, { capability: 'huvela.people.manage', personId: person.id, classes: ['employment'] });
  const opened = handedOver(await handover.openHiring(ctx, { personId: person.id }));
  await recordAuditEvent(ctx, {
    action: 'people.person.hiring_handed_over',
    subject: { kind: personKind, id: person.id, personId: person.id },
  });
  return opened;
});
