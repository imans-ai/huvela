/**
 * Operation group `identity/protected`'s part of the `people` area's demo: Quota Eligibility for
 * one analyst (`cases.quotaEligibility`), eligible on the basis of a certified disability, assessed
 * eight months ago by a fictional occupational physician and valid for two years, with no clinical
 * text and no diagnosis. Fictional self-identification answers exercise Composition Releases,
 * independently of roles, units and other attributes.
 */
import { createHmac } from 'node:crypto';
import type { DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';
import { isDemoOrganization } from '../../../../kernel/seeding';
import { SELF_IDENTIFICATION_OPTIONS } from './domain/protected';
import { writeQuotaEligibility } from './records';
import { SELF_IDENTIFICATION_QUESTIONS } from './schema';
import { type RecordSelfIdentificationInput, saveAnswers } from './self-identification';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const analyst = story.relationship(story.cases.quotaEligibility);
    await writeQuotaEligibility(ctx, {
      personId: analyst.personId,
      legalEntityId: analyst.legalEntityId,
      quota: 'disability',
      status: 'eligible',
      basis: {
        kind: 'transcribed',
        qualification: 'certified_disability',
        assessorName: 'Dra. Marta Quintela',
        council: 'CRM fictício',
        registration: 'DEMO-01',
        file: { name: 'comprovante-demonstrativo.pdf', content: Buffer.from('%PDF-1.4\n% Demonstração fictícia, sem dados clínicos\n%%EOF\n').toString('base64') },
      },
      assessedOn: story.date({ months: -8 }),
      validUntil: story.date({ months: 16 }),
    });
    if (!await isDemoOrganization(ctx)) return;
    for (const worker of story.relationships.filter(row => row.personId !== analyst.personId && row.legalEntityId === analyst.legalEntityId && !row.draft && !row.end && row.start <= story.anchor).slice(0, 2)) {
      await writeQuotaEligibility(ctx, { personId: worker.personId, legalEntityId: worker.legalEntityId, status: 'pending', assessedOn: story.anchor });
    }
    for (const person of story.persons) {
      const answers = SELF_IDENTIFICATION_QUESTIONS.flatMap((question): RecordSelfIdentificationInput['answers'] => {
        const bucket = createHmac('sha256', 'fictional-composition-v1').update(`${question}:${person.key}`).digest().readUInt32BE(0);
        if (bucket % 8 === 0) return [];
        if (bucket % 8 === 1) return [{ question, answer: 'declined' }];
        const values = SELF_IDENTIFICATION_OPTIONS[question];
        const value = values[Math.floor(bucket / 8) % values.length];
        return value ? [{ question, answer: 'value', value }] : [];
      });
      if (answers.length > 0) await saveAnswers(ctx, person.id, { answers }, []);
    }
  },
};
