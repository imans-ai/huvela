/**
 * The `custom-fields` kernel module's facts in the shared demo story, on the example entity (an
 * Employment Relationship): an effective-dated "office days per week" field, whose values for the
 * office staff went from five days to three six months ago (with one Correction), and a relocation
 * allowance, of the sensitive `compensation` class, for the two people who moved to the Manaus
 * plant. Fields are defined through the entry point; values are written through the module's own
 * write path with the story's anchors, because the demo loader has no Grant to pass the access
 * check with and the cast is not the people port in every context that loads the story. Read by
 * `server/demo/seeds.ts`; never in the production bundle.
 */
import type { DemoSeed } from '../../demo';
import { createCustomField, relationshipEntity } from '.';
import { fieldByKey } from './fields';
import { writeValue } from './values';

export const demo: DemoSeed = {
  dependsOn: ['structure'],
  async seed(ctx, story) {
    await createCustomField(ctx, {
      entity: relationshipEntity.key,
      key: 'office_days',
      type: 'number',
      dataClass: 'employment',
      labels: { 'pt-br': 'Dias no escritório por semana', 'en': 'Office days per week', 'es': 'Días en la oficina por semana' },
      effectiveDated: true,
    });
    await createCustomField(ctx, {
      entity: relationshipEntity.key,
      key: 'relocation_allowance',
      type: 'number',
      dataClass: 'compensation',
      labels: { 'pt-br': 'Ajuda de custo de mudança (R$)', 'en': 'Relocation allowance (BRL)', 'es': 'Ayuda por traslado (BRL)' },
      effectiveDated: false,
    });
    const officeDays = await fieldByKey(ctx, relationshipEntity.key, 'office_days');
    const allowance = await fieldByKey(ctx, relationshipEntity.key, 'relocation_allowance');
    const anchorsOf = (relationship: (typeof story.relationships)[number]) => ({
      personId: relationship.personId,
      relationshipId: relationship.id,
      legalEntityId: relationship.legalEntityId,
    });

    const office = story.relationships.filter(relationship => relationship.schedule === 'office' && relationship.end === null).slice(0, 8);
    for (const relationship of office) {
      const anchors = anchorsOf(relationship);
      await writeValue(ctx, { field: officeDays, recordId: relationship.id, anchors, value: '5', from: story.date({ years: -2 }) });
      await writeValue(ctx, { field: officeDays, recordId: relationship.id, anchors, value: '3', from: story.date({ months: -6 }) });
    }
    const corrected = office[0];
    if (corrected) {
      await writeValue(ctx, {
        field: officeDays,
        recordId: corrected.id,
        anchors: anchorsOf(corrected),
        value: '2',
        from: story.date({ months: -6 }),
        correction: true,
        reason: 'Acordo de trabalho híbrido registrado com o número errado de dias.',
      });
    }

    const moved = story.relationships.filter(relationship => relationship.schedule !== 'office' && relationship.end === null).slice(0, 2);
    for (const [index, relationship] of moved.entries()) {
      await writeValue(ctx, { field: allowance, recordId: relationship.id, anchors: anchorsOf(relationship), value: index === 0 ? '8500.00' : '6200.50' });
    }
  },
};
