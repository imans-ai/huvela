/**
 * The Brazil pack's part of the `org` area's demo: the story's Jobs carry the CBO occupation of the
 * pack's dataset `org.cbo`, and the ones an apprentice can learn are marked as demanding
 * professional training. The structure part created the Jobs without official codes; this part
 * records each version again as a Correction with the Brazilian part, through the `structure` entry
 * point, so the whole history carries the CBO. The Jobs are not restricted to a Legal Entity: the
 * Lisbon entity uses the same Jobs and its pack reads no CBO.
 *
 * The codes below are occupations of the CBO as the Ministry of Labour publishes them; `saveJob`
 * checks each against the dataset on the version's date, so a code that is not there fails the
 * demo load instead of being stored.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { getJob, saveJob } from '../structure';

/** The CBO occupation of each story Job, and whether it demands professional training (CLT art. 429). */
const JOBS: Readonly<Record<string, { readonly cbo: string; readonly training: boolean }>> = {
  'job:chief-executive': { cbo: '121010', training: false },
  'job:director': { cbo: '123105', training: false },
  'job:manager': { cbo: '142105', training: false },
  'job:coordinator': { cbo: '410105', training: false },
  'job:production-operator': { cbo: '784205', training: true },
  'job:maintenance-technician': { cbo: '911305', training: true },
  'job:quality-analyst': { cbo: '391210', training: false },
  'job:forklift-operator': { cbo: '782220', training: true },
  'job:sales-representative': { cbo: '354145', training: true },
  'job:marketing-analyst': { cbo: '142335', training: false },
  'job:hr-analyst': { cbo: '252405', training: false },
  'job:payroll-analyst': { cbo: '411030', training: true },
  'job:accountant': { cbo: '252210', training: false },
  'job:software-developer': { cbo: '212405', training: false },
  'job:administrative-assistant': { cbo: '411010', training: true },
  'job:industrial-apprentice': { cbo: '911305', training: true },
  'job:shift-leader': { cbo: '730105', training: false },
};

const REASON = 'Inclusão do CBO no cadastro do cargo';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    for (const job of story.jobs) {
      const attributes = JOBS[job.key];
      if (!attributes) continue;
      let detail = await getJob(ctx, { id: job.id });
      for (const version of [...detail.history]) {
        detail = await saveJob(ctx, {
          id: job.id,
          code: detail.code,
          title: version.title,
          description: version.description,
          usableAsFunction: version.usableAsFunction,
          packData: { ...version.packData, br: { cbo: attributes.cbo, demandsProfessionalTraining: attributes.training, differentiatedCategory: false } },
          validFrom: version.from,
          kind: 'correction',
          reason: REASON,
        }, { expectedVersion: detail.version });
      }
    }
  },
};
