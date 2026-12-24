/**
 * Operation group `requirements/completeness`'s part of the `people` area's demo. Completeness is
 * computed, never stored: the documents group's part sets up what it shows (the story's pre-hire
 * failing completeness for confirmation, the "incomplete records" worklist, the flags on "My
 * team").
 *
 * What this part stores is one Requirement Exemption: the story's pre-hire analyst is exempted, for
 * the confirmation, from the first document they still owe, with HR's reason and a follow-up date a
 * week after the start, so the Employment tab shows an exemption beside the findings. It goes
 * through the group's own write path (the loader holds no Grant). Read by the area's `demo.ts`;
 * never in the production bundle.
 */
import type { DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';
import { LocalDate } from '../../../../kernel/time';
import { findRelationship } from '../../relationships/core/rows';
import { requirementsToday } from '../documents/kinds';
import { recordExemption } from './exemptions';
import { CONFIRMATION, computedFindings } from './findings';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const relationship = await findRelationship(ctx, story.relationship(story.cases.preHireAnalyst).id).catch(() => null);
    if (!relationship || relationship.recordState === 'cancelled') return;
    const today = requirementsToday(ctx);
    const date = LocalDate.max(relationship.startDate, today);
    const findings = (await computedFindings(ctx, { relationshipIds: [relationship.id], purpose: CONFIRMATION, date })).get(relationship.id) ?? [];
    const finding = findings.find(item => item.requirement.key.startsWith('document:'));
    if (!finding) return;
    await recordExemption(ctx, relationship, {
      requirementKey: finding.requirement.key,
      purpose: CONFIRMATION,
      reason: 'A pessoa está em mudança de cidade e entrega o documento na primeira semana; combinado com a coordenação do RH.',
      followUpBy: LocalDate.addDays(date, 7),
    });
  },
};
