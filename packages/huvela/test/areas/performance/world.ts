/**
 * The arrangement the `performance` spine's tests share: an Organization with the reference
 * defaults, one Legal Entity, a small reporting line (a chief, a Reviewing Manager, two reports,
 * one of them without a user account), an HR generalist with a Grant, a competency profile for
 * everyone, a published Rating Scale and the "180" template, and helpers that run a cycle through
 * its stages through the entry point.
 */
import { publishScale, saveCompetency, saveProfileRows } from '../../../server/areas/competencies';
import { defaults as competenciesDefaults } from '../../../server/areas/competencies/defaults';
import {
  PERFORMANCE_CONFIGURE, PERFORMANCE_MANAGE, PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, type TemplateDefinition, launchCycle, myWork, previewPopulation,
  publishRatingScale, publishTemplate, saveCycleDraft, saveTemplateDraft, submitForm,
} from '../../../server/areas/performance';
import { defaults as performanceDefaults } from '../../../server/areas/performance/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { type Id, newId } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { type Instant, LocalDate, type ManualClock, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('competencies', competenciesDefaults);
registerDefaults('performance', performanceDefaults);

export const TODAY = LocalDate.parse(TEST_NOW.slice(0, 10));
export const SINCE = LocalDate.parse('2024-01-02');
export const en = (text: string) => ({ 'en': text, 'pt-br': text });
export const days = (count: number) => LocalDate.addDays(TODAY, count);

export interface Member {
  readonly personId: Id;
  readonly relationshipId: Id;
  /** The member's own session; `null` for a Person without a user account. */
  readonly user: TestContext | null;
}

export interface World {
  readonly t: TestContext;
  readonly clock: ManualClock;
  readonly legalEntityId: Id;
  readonly chief: Member;
  readonly manager: Member;
  readonly ana: Member;
  readonly bruno: Member;
  readonly hr: Member;
  readonly scaleId: Id;
  readonly competencyVersionId: Id;
  member(name: string, options?: { managerId?: Id | null; user?: boolean; permissions?: readonly string[] }): Promise<Member>;
}

let users = 0;

export const SCALE_LABELS = [
  { code: 'below', name: en('Below expectations'), from: '0' },
  { code: 'meets', name: en('Meets expectations'), from: '50' },
  { code: 'exceeds', name: en('Exceeds expectations'), from: '80' },
];

/** The "180" preset over the given scale: self and manager, questions, competencies, overall. */
export function definition180(ratingScaleId: Id, extra: Partial<TemplateDefinition> = {}): TemplateDefinition {
  return {
    relations: ['self', 'manager'],
    releaseMode: 'manager_within_window',
    conclusionApproval: false,
    ratingScaleId,
    sections: [
      {
        id: 'results',
        instrument: 'questions',
        title: en('Results'),
        weight: 2,
        computable: true,
        answeredBy: { self: 0, manager: 1 },
        scale: { points: [1, 2, 3, 4, 5].map(point => ({ label: en(`Point ${point}`), anchor: en(`What point ${point} looks like`) })) },
        items: [
          { id: 'delivery', kind: 'rating', text: en('Delivers what was agreed'), allowNotApplicable: true, commentAtOrBelow: 2 },
          { id: 'quality', kind: 'rating', text: en('Works carefully') },
          { id: 'notes', kind: 'comment', text: en('Anything to add') },
        ],
      },
      { id: 'skills', instrument: 'competencies', title: en('Competencies'), weight: 1, answeredBy: { self: 0, manager: 1 }, allowNotApplicable: true },
      { id: 'overall', instrument: 'overall', title: en('Overall') },
    ],
    ...extra,
  };
}

export async function world(): Promise<World> {
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ clock, permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: [PERFORMANCE_VIEW, PERFORMANCE_MANAGE, PERFORMANCE_CONFIGURE, PERFORMANCE_PARTICIPATE, 'huvela.competencies.view', 'huvela.competencies.manage'] });
  const [legalEntityId] = await testLegalEntities(t, 1);
  async function member(name: string, options: { managerId?: Id | null; user?: boolean; permissions?: readonly string[] } = {}): Promise<Member> {
    const relationship = t.people.addRelationship({ name, legalEntityId: legalEntityId!, start: SINCE, managerId: options.managerId ?? null });
    if (options.user === false) return { ...relationship, user: null };
    users += 1;
    const user = await t.asUser({ id: `performance-${users}` }, { permissions: (options.permissions ?? [PERFORMANCE_PARTICIPATE]) as never });
    await linkFor(t, user, relationship.personId);
    return { ...relationship, user };
  }
  const chief = await member('Clara Chefe');
  const manager = await member('Marta Gestora', { managerId: chief.relationshipId });
  const ana = await member('Ana Avaliada', { managerId: manager.relationshipId, permissions: [PERFORMANCE_PARTICIPATE, 'huvela.recognition.use'] });
  const bruno = await member('Bruno Sem Conta', { managerId: manager.relationshipId, user: false });
  const hr = await member('Helena RH', { permissions: [PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, PERFORMANCE_MANAGE] });
  await grantFor(t, hr.user!, { capabilities: [PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, PERFORMANCE_MANAGE] });

  const proficiency = await publishScale(t.ctx, {
    family: 'proficiency-test',
    name: en('Proficiency'),
    levels: ['Basic', 'Developing', 'Proficient', 'Advanced', 'Expert'].map(level => ({ name: en(level), anchor: en(`Acts at the ${level} level`) })),
  });
  const communication = await saveCompetency(t.ctx, { code: 'communication', name: en('Communication'), groupCode: 'behavioural', scaleVersionId: proficiency.id, behaviours: [] });
  await saveProfileRows(t.ctx, { scope: { kind: 'organization' }, rows: [{ competencyId: communication.id, expectedLevel: 3 }], validFrom: SINCE });
  const scale = await publishRatingScale(t.ctx, { family: 'performance-test', name: en('Performance'), labels: SCALE_LABELS });
  return {
    t,
    clock,
    legalEntityId: legalEntityId!,
    chief,
    manager,
    ana,
    bruno,
    hr,
    scaleId: scale.id,
    competencyVersionId: communication.current.id,
    member,
  };
}

/** A published template; returns its version id. */
export async function publishedTemplate(w: World, code = 'annual-180', definition: TemplateDefinition = definition180(w.scaleId)): Promise<Id> {
  const draft = await saveTemplateDraft(w.t.ctx, { code, name: en(`Template ${code}`), definition });
  const published = await publishTemplate(w.t.ctx, { templateId: draft.id }, { expectedVersion: draft.version });
  return published.current!.id;
}

/** A launched cycle over exactly the given relationships (explicit inclusions; the predicate matches nobody). */
export async function launchedCycle(w: World, templateVersionId: Id, relationshipIds: readonly Id[], name = 'Annual review'): Promise<Id> {
  const rule = { predicates: [{ kind: 'job', values: [newId()] }], include: [...relationshipIds] };
  const draft = await saveCycleDraft(w.t.ctx, {
    name,
    templateVersionId,
    period: { from: days(-365), to: days(-1) },
    referenceDate: TODAY,
    schedule: { answeringDue: days(10), conclusionDue: days(20), releaseFrom: TODAY, releaseUntil: days(40) },
    rule,
  });
  const preview = await previewPopulation(w.t.ctx, { rule, referenceDate: TODAY });
  const launched = await launchCycle(w.t.ctx, { cycleId: draft.id, previewHash: preview.hash }, { expectedVersion: draft.version });
  return launched.id;
}

/** Answers every question of a form with one point (comments filled), as the client would send them. */
export function answersFor(form: { readonly sections: readonly { readonly items: readonly { readonly id: string; readonly kind: string; readonly comment: { readonly itemId: string } | null }[] }[] }, point: number): Record<string, number | string> {
  const answers: Record<string, number | string> = {};
  for (const entry of form.sections) {
    for (const item of entry.items) {
      if (item.kind === 'comment') continue;
      answers[item.id] = point;
      if (item.comment && point <= 2) answers[item.comment.itemId] = 'A fictional comment';
    }
  }
  return answers;
}

/** The viewer's open form on a review, from their work list. */
export async function formOf(member: Member, reviewId: Id): Promise<Id> {
  const work = await myWork(member.user!.ctx, {});
  const item = work.find(entry => entry.kind === 'form' && entry.reviewId === reviewId);
  if (!item?.raterId) throw new Error('no open form');
  return item.raterId;
}

export { submitForm };
export const at = (clock: ManualClock, instant: Instant) => clock.set(instant);
