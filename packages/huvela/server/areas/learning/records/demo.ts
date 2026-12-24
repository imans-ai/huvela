/**
 * Operation group `records`'s part of the `learning` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { asPersona, type DemoSeed } from '../../../demo';
import { publishItemVersion, saveItem } from '../catalogue';
import { enrol } from '../delivery';
import { recordActivity, startAttempt } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const course = await saveItem(ctx, { code: 'quality_online', definition: {
      title: '5S no posto de trabalho', distanceMinutes: 20, selfEnrolment: 'open', programme: 'Organização do posto e encaminhamento de materiais sem identificação.',
      activities: [
        { key: 'reading', kind: 'text', required: true, parameters: { title: 'Organize antes de iniciar',
          text: 'Confira o local de cada ferramenta. Separe materiais sem identificação e comunique a liderança antes de usar ou descartar.' } },
        { key: 'practice', kind: 'quiz', required: true, parameters: { title: 'Revise o procedimento', attempts: 2, passMark: 100, questions: [
          { id: 'materials', prompt: 'Você encontrou um material sem identificação. O que fazer?', correct: 'separate',
            options: [{ id: 'discard', label: 'Descartar imediatamente' }, { id: 'separate', label: 'Separar e comunicar a liderança' }],
            feedback: 'Separe o material e peça orientação antes de usar ou descartar.' },
        ] } },
      ],
    } });
    await publishItemVersion(ctx, { itemId: course.id });
    for (const persona of ['employee', 'manager', 'administrator', 'hr_generalist'] as const) {
      await asPersona(ctx, { story, persona, permissions: ['huvela.learning.my_records', 'huvela.learning.request'] }, async (learner) => {
        const row = await enrol(learner, { itemId: course.id, relationshipId: story.persona(persona).relationshipId, lens: 'self' });
        const reading = { enrolmentId: row.id, activityKey: 'reading' };
        await recordActivity(learner, { ...reading, action: 'open' });
        if (persona === 'employee') {
          await recordActivity(learner, { ...reading, action: 'confirm' });
          await startAttempt(learner, { enrolmentId: row.id, activityKey: 'practice' });
        }
      });
    }
  },
};
