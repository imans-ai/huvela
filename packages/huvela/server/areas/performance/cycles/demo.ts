/**
 * Operation group `cycles`'s part of the `performance` area's demo: the demo's first Review Cycle,
 * "Avaliação anual 2026" over the previous calendar year, launched three weeks before the anchor
 * from the "Avaliação anual 180" template. Its eligibility rule takes the employees of the Manaus
 * plant and its units, plus three people of the People unit by explicit inclusion, so both the
 * manager persona and the administrator persona conduct reviews in it. The plant workers without a
 * user account show `self` not available. A second cycle stays a draft.
 *
 * The programme "Avaliação aos seis meses" is activated: it enrols the plant's employees on
 * admission plus six months, so the operator hired four months ago has a review open with its
 * answering date just past; the hire on a trial contract is not enrolled, since the contract ends
 * before six months.
 *
 * The `reviews` part then moves its reviews through their stages.
 */
import { type DemoSeed, type DemoStory, at } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { DEMO_KEYS as TEMPLATE_KEYS } from '../templates/demo';
import { programme, setProgrammeState } from '../templates/programmes';
import { template } from '../templates/templates';
import { launchCycle, previewPopulation, saveCycleDraft } from './cycles';

/** The story keys of this group's records, read by the `reviews` part. */
export const DEMO_KEYS = {
  annual: 'performance:cycle:annual-current',
  operational: 'performance:cycle:operational-draft',
} as const;

/** Days from the anchor of the first cycle's stages; the `reviews` part acts between them. */
export const DEMO_DAYS = {
  launch: -21,
  answeringDue: 7,
  conclusionDue: 21,
  releaseFrom: -7,
  releaseUntil: 35,
} as const;

/** The People unit members the first cycle includes by name. */
export const INCLUDED_PEOPLE = ['hr-analyst', 'payroll-analyst', 'people-payroll-coordinator'] as const;

async function currentVersion(ctx: CommandContext, story: DemoStory, key: string): Promise<Id> {
  const view = await template(ctx, { templateId: story.id(key) });
  if (!view.current) throw new Error(`The demo template ${key} is not published`);
  return view.current.id;
}

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  const year = Number(story.anchor.slice(0, 4)) - 1;
  const period = { from: LocalDate.parse(`${year}-01-01`), to: LocalDate.parse(`${year}-12-31`) };
  const launchedOn = story.date({ days: DEMO_DAYS.launch });
  const rule = {
    predicates: [
      { kind: 'unit', values: [story.unit('unit:manaus-plant').id], descendants: true },
      { kind: 'relationship_kind', values: ['employee'] },
    ],
    include: INCLUDED_PEOPLE.map(key => story.relationship(`relationship:${key}`).id),
  };
  const annual = await currentVersion(ctx, story, TEMPLATE_KEYS.annual);
  await at(ctx, launchedOn, async (past) => {
    const draft = await saveCycleDraft(past, {
      id: story.id(DEMO_KEYS.annual),
      name: `Avaliação anual ${year + 1}`,
      templateVersionId: annual,
      period,
      referenceDate: launchedOn,
      schedule: {
        answeringDue: story.date({ days: DEMO_DAYS.answeringDue }),
        conclusionDue: story.date({ days: DEMO_DAYS.conclusionDue }),
        releaseFrom: story.date({ days: DEMO_DAYS.releaseFrom }),
        releaseUntil: story.date({ days: DEMO_DAYS.releaseUntil }),
      },
      rule,
    });
    const preview = await previewPopulation(past, { rule, referenceDate: launchedOn });
    await launchCycle(past, { cycleId: draft.id, previewHash: preview.hash }, { expectedVersion: draft.version });
  });

  const operational = await currentVersion(ctx, story, TEMPLATE_KEYS.operational);
  await saveCycleDraft(ctx, {
    id: story.id(DEMO_KEYS.operational),
    name: `Avaliação operacional ${year + 1} – Logística`,
    templateVersionId: operational,
    period,
    referenceDate: story.date({ days: 30 }),
    schedule: {
      answeringDue: story.date({ days: 45 }),
      conclusionDue: story.date({ days: 55 }),
      releaseFrom: story.date({ days: 56 }),
      releaseUntil: story.date({ days: 80 }),
    },
    rule: { predicates: [{ kind: 'unit', values: [story.unit('unit:logistics').id], descendants: true }] },
  });

  const sixMonths = await programme(ctx, { programmeId: story.id(TEMPLATE_KEYS.sixMonths) });
  await setProgrammeState(ctx, { programmeId: sixMonths.id, state: 'active' }, { expectedVersion: sixMonths.version });
}

export const demo: Omit<DemoSeed, 'dependsOn'> = { seed };
