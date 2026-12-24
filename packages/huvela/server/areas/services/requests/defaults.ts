/**
 * Reference defaults of operation group `requests` of the `services` area: `null`, or `{ items }`
 * as in a module's `defaults.ts`, each item key starting with the group's name. Joined by the
 * area's `defaults.ts`.
 */
import { createTemplateFor, templatesOfType } from '../../../kernel/documents';
import { defineDefaults } from '../../../kernel/seeding';
import { insertDefaultService, insertDesks } from '../desk/defaults';
import { findDeskService } from '../offer/desk-services';
import type { ServiceTerms } from '../offer/domain/desk-service';

const labels = { 'pt-br': 'Declaração de vínculo', 'en': 'Employment certificate', 'es': 'Certificado laboral' };
const body = {
  'pt-br': 'Declaramos que {{ person.name }} possui um vínculo com {{ issuer.name }}, iniciado em {{ employment.start_date }}.\n\nDeclaração nº {{ request.document_number }}. Para confirmar a emissão, entre em contato com o RH.',
  'en': 'This certifies that {{ person.name }} has an employment relationship with {{ issuer.name }} that began on {{ employment.start_date }}.\n\nLetter no. {{ request.document_number }}. Contact HR to verify this letter.',
  'es': 'Certificamos que {{ person.name }} tiene una relación laboral con {{ issuer.name }} iniciada el {{ employment.start_date }}.\n\nDocumento n.º {{ request.document_number }}. Contacta con Recursos Humanos para verificarlo.',
};

export const defaults = defineDefaults([{
  key: 'requests.employment_letters',
  version: 1,
  async insert(ctx) {
    if (await findDeskService(ctx, 'services.employment_letter')) return;
    await insertDesks(ctx);
    const existing = await templatesOfType(ctx, { type: 'generated_letter' });
    const letterTemplates: NonNullable<ServiceTerms['letterTemplates']> = {};
    for (const locale of ['pt-br', 'en', 'es'] as const) {
      const code = `services_employment_letter_${locale.replace('-', '_')}`;
      const prior = existing.find(template => template.code === code);
      if (prior) {
        letterTemplates[locale] = { templateId: prior.templateId, versionId: prior.versionId };
      }
      else {
        const title = labels[locale];
        const template = await createTemplateFor(ctx, { code, name: title, title, body: body[locale], dataClass: 'employment' });
        letterTemplates[locale] = { templateId: template.id, versionId: template.current!.id };
      }
    }
    await insertDefaultService(ctx, {
      code: 'employment_letter', desk: 'hr', category: 'other', labels, summaries: {},
      terms: {
        issue: 'automatic', letterTemplates, openers: ['self', 'agent_on_behalf'],
        form: [{ id: 'details', type: 'text', required: false, text: { 'pt-br': 'Observação', 'en': 'Note', 'es': 'Nota' } }],
      },
    });
  },
}]);
