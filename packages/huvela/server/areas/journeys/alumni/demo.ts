/**
 * Operation group `alumni`'s part of the `journeys` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import type { DemoStory } from '../../../demo';
import { requestAcceptanceFor, seedAcceptedRequest, storeDocumentFor } from '../../../kernel/documents';
import type { CommandContext } from '../../../kernel/http';
import { ALUMNI_TERMS } from './kinds';
import { saveMembership } from './membership';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const worker = story.relationship(story.cases.terminated);
    if (!worker.end) return;
    const anchors = { personId: worker.personId, legalEntityId: worker.legalEntityId, relationshipId: worker.id };
    const terms = await storeDocumentFor(ctx, {
      id: story.id('journeys:alumni:terms'), ...anchors, type: ALUMNI_TERMS, title: 'Termos de participação em alumni', dataClass: 'employment',
      file: {
        name: 'termos.html', generated: 'text/html',
        bytes: new TextEncoder().encode('<p>Aceito receber notícias e oportunidades do Grupo Taruvel. Posso retirar meu consentimento a qualquer momento.</p><p>Termos fictícios para demonstração.</p>'),
      },
    });
    const request = await requestAcceptanceFor(ctx, { documentId: terms.id, personId: worker.personId, level: 'simple_signature' });
    const acceptanceId = await seedAcceptedRequest(ctx, { requestId: request.id });
    await saveMembership(ctx, { ...anchors, acceptanceId, confirmedOn: story.anchor, email: 'alumni.taruvel@example.test', interests: ['news', 'openings'] });
  },
};
