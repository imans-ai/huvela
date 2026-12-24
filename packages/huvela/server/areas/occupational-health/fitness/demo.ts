/**
 * Operation group `fitness`'s part of the `occupational-health` area's demo: `null`, or `{
 * seed(ctx, story) }` adding this group's facts through entry points, with ids derived from story
 * keys. The area's `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { LocalDate } from '../../../kernel/time';
import { MANAGE } from '../exams/store';
import { importResults } from './operations';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(loader, story) {
    const site = story.establishments.find(row => row.key === 'establishment:manaus');
    if (!site) return;
    const date = LocalDate.addDays(story.anchor, -15);
    const workers = story.relationships.filter(row => row.establishmentId === site.id && !row.draft && !row.end && row.start < date).slice(0, 2);
    if (!workers.length) return;
    // The exams seed grants the administrator exam management over this Legal Entity.
    const ctx = await asPersona(loader, { story, persona: 'administrator', permissions: [MANAGE, 'huvela.health_occupational.read'] }, async as => as);
    if (!ctx) return;
    await importResults(ctx, { results: workers.map((worker, index) => ({ relationshipId: worker.id, purpose: 'periodic', performedOn: date, determinedOn: date,
      providerReference: `DEMO-EXAM-${index + 1}`, official: 'apto', scope: { functionCode: 'operacao' }, procedures: [],
      physician: { name: 'Dra. Iara Vale (demonstração)', council: 'CRM fictício', registration: 'DEMO-EXAM', jurisdiction: 'AM' },
      certificate: { clinical: true, writeOnly: true, file: { name: 'aso-demonstracao.html', generated: 'text/html', bytes: new TextEncoder().encode('<p>Certificado fictício para demonstração. Sem informações clínicas.</p>') } },
    })) });
  },
};
