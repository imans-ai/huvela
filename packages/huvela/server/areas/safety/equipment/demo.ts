/**
 * Operation group `equipment`'s part of the `safety` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { LocalDate } from '../../../kernel/time';
import { saveRule } from '../requirements/commands';
import { recordIssue, saveItem, saveSizeProfile } from './issues';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const site = story.establishments.find(row => row.key === 'establishment:manaus');
    const from = LocalDate.addDays(story.anchor, -1);
    const worker = site && story.relationships.find(row => row.establishmentId === site.id && !row.draft && row.start <= from && (!row.end || row.end >= from));
    if (!site || !worker) return;
    for (const [type, model] of [['safety_boots', 'Botas fictícias'], ['protective_gloves', 'Luvas fictícias']] as const) {
      await saveRule(ctx, { code: `demo-issuance-${type}`, kind: 'equipment', target: type, from, predicates: [{ kind: 'establishment', values: [site.id] }] });
      await saveItem(ctx, { legalEntityId: site.legalEntityId, type, details: { manufacturer: 'Taruvel Demonstração', model, durable: false, sizes: [], certificate: null } });
    }
    const item = await saveItem(ctx, { legalEntityId: site.legalEntityId, type: 'harness', details: {
      manufacturer: 'Taruvel Demonstração', model: 'Cinturão fictício', sizes: ['M', 'G'], durable: true, serial: 'DEMO-001', certificate: null,
    } });
    // The exposure seed grants this persona the Safety Professional profile for Indústria.
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.safety.equipment_issue'] }, async (as) => {
      await saveSizeProfile(as, { relationshipId: worker.id, date: from, sizes: { harness: 'M' } });
      await recordIssue(as, { relationshipId: worker.id, itemId: item.id, size: 'M', quantity: 1, issuedOn: from, reason: 'first', guidance: 'Inspecionar o cinturão e seguir a orientação da equipe de segurança.', exceptionReason: 'Cadastro fictício de demonstração, sem certificado real.' });
    });
  },
};
