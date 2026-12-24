import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { MANAGE_LIBRARY } from './access';
import { publishLibraryVersion, saveFolder, saveLibraryItem } from './commands';

/** A one-page fictional form; offsets are byte offsets into the generated PDF. */
function form(name: string, label: string) {
  const content = `BT /F1 16 Tf 50 756 Td (${label}) Tj 0 -36 Td (Data: __________________) Tj 0 -24 Td (Observacoes: _________________________) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let bytes = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = bytes.length;
    bytes += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  const xref = bytes.length;
  bytes += `xref\n0 6\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { name: `${name}.pdf`, content: Buffer.from(bytes).toString('base64') };
}

const subjects = [
  ['pessoas', 'Pessoas', ['Solicitação de atualização cadastral', 'Checklist de integração']],
  ['seguranca', 'Segurança', ['Manutenção preventiva', 'Segurança na operação de empilhadeira', 'Inspeção do posto de trabalho']],
  ['financas', 'Finanças', ['Reembolso de despesas', 'Pedido de adiantamento', 'Conferência de comprovantes']],
  ['marca', 'Marca', ['Briefing de comunicação', 'Lista de revisão editorial']],
] as const;

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory) {
    const steward = story.persona('employee');
    const legalEntityId = story.relationship(steward.relationshipKey).legalEntityId;
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.intranet.view', MANAGE_LIBRARY, 'huvela.audiences.use', 'huvela.policies.publish'] }, async (actor) => {
      for (const [code, name, titles] of subjects) {
        const { id: folderId } = await saveFolder(actor, { newId: story.id(`intranet:library:${code}`), name });
        const common = { folderId, legalEntityId, stewardPersonId: steward.personId };
        for (const [index, title] of titles.entries()) {
          const revised = code === 'seguranca' && index === 0;
          const ref = `${code}-${index}`;
          const item = await saveLibraryItem(actor, {
            ...common, newId: story.id(`intranet:library:item:${ref}`), kind: 'document', title, summary: `Formulário interno: ${title}.`, file: form(ref, 'Grupo Taruvel - Formulario interno'),
            ...(revised ? { reviewBy: story.date({ days: -3 }) } : {}),
            ...(code === 'financas' && index === 1 ? { audience: { persons: [story.persona('manager').personId] } } : {}),
          });
          const published = await publishLibraryVersion(actor, { id: item.id }, { expectedVersion: item.version });
          if (revised) {
            const update = await saveLibraryItem(actor, { id: item.id, file: form(`${ref}-v2`, 'Grupo Taruvel - Inspecao preventiva') }, { expectedVersion: published.version });
            await publishLibraryVersion(actor, { id: item.id, changeNote: 'Atualizamos os campos da inspeção.' }, { expectedVersion: update.version });
          }
        }
        if (code === 'pessoas') {
          const item = await saveLibraryItem(actor, { ...common, newId: story.id('intranet:library:item:policy'), kind: 'policy_reference', title: 'Código de conduta', policyId: story.id('documents:policy:code-of-conduct') });
          await publishLibraryVersion(actor, { id: item.id }, { expectedVersion: item.version });
        }
        if (code === 'marca') {
          const item = await saveLibraryItem(actor, { ...common, newId: story.id('intranet:library:item:external'), kind: 'link', title: 'Guia visual do Grupo Taruvel', url: 'https://example.com/guia-taruvel' });
          await publishLibraryVersion(actor, { id: item.id }, { expectedVersion: item.version });
        }
      }
    });
  },
};
