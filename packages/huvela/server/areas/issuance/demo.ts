/**
 * The `issuance` area's facts in the shared demo story: `null`, or a seed `{ dependsOn, seed(ctx,
 * story) }`. Read by `server/demo/seeds.ts`; never in the production bundle.
 */
import { asPersona, type DemoSeed } from '../../demo';
import { PERSONA_USER_PREFIX, createProfile, endGrant, grantAccess, listProfiles } from '../../kernel/access';
import { DEVICES_MANAGE, enrolDevice, issuePinCode, setPin } from '../../kernel/devices';
import { seedAcceptedRequest } from '../../kernel/documents';
import { withActor } from '../../kernel/http';
import { relationshipsIn } from '../people';
import { CONFIRM_RECEIPT_CAPABILITY, ceremony, confirm, confirmIssuance, dueFor, kioskIssuances, perform, printout, received } from './index';
import { storeroom } from './notices';
import type { Selection } from './ports';

export const demo: DemoSeed = {
  dependsOn: ['safety', 'assets', 'documents', 'access'],
  async seed(ctx, story) {
    const site = story.establishments.find(r => r.key === 'establishment:manaus');
    if (!site) return;
    const employee = story.persona('employee').relationshipId;
    const eligible = story.relationships.filter(r => r.establishmentId === site.id && !r.draft && r.start <= story.anchor && (!r.end || r.end >= story.anchor));
    const workers = [...eligible.filter(r => r.id !== employee).slice(0, 2), ...eligible.filter(r => r.id === employee)];
    const profiles = await listProfiles(ctx, {});
    const profile = profiles.find(row => row.key === storeroom);
    const custodian = profiles.find(row => row.key === 'assets.asset_custodian');
    if (!profile || !custodian) throw new Error('The Issuance demo requires the Storeroom and Asset Custodian reference profiles');
    const officeHolders = [['administrator', 'CL-0004'], ['payroll_analyst', 'NB-0008']] as const;
    const officeEntities = officeHolders.map(([key]) => story.relationships.find(row => row.id === story.persona(key).relationshipId)?.legalEntityId);
    await grantAccess(ctx, {
      userId: `${PERSONA_USER_PREFIX}hr_generalist`, profileId: custodian.id,
      legalEntityIds: [...new Set(officeEntities.filter(id => id !== undefined))],
      reason: 'Atendimento fictício no balcão de entregas do escritório.',
      justification: 'A demonstração cobre entregas para as equipes do escritório.',
    });
    await grantAccess(ctx, {
      userId: `${PERSONA_USER_PREFIX}administrator`, profileId: profile.id, legalEntityIds: [site.legalEntityId],
      reason: 'Atendimento fictício no almoxarifado de Manaus.',
    });
    await grantAccess(ctx, {
      userId: `${PERSONA_USER_PREFIX}administrator`, profileId: custodian.id, legalEntityIds: [site.legalEntityId],
      reason: 'Entrega fictícia de bens e termos de responsabilidade em Manaus.',
    });
    await asPersona(ctx, { story, persona: 'hr_generalist', permissions: ['huvela.issuance.perform', 'huvela.assets.manage', 'huvela.documents.manage'] }, async (clerk) => {
      for (const [persona, tag] of officeHolders) {
        const { relationshipId } = story.persona(persona);
        const due = await dueFor(clerk, { relationshipId });
        const line = due.lines.find(item => item.source === 'assets' && item.reason === 'requested' && item.options.some(option => option.label === tag));
        const option = line?.options.find(item => item.label === tag);
        if (!line || !option) continue;
        await perform(clerk, { relationshipId, place: 'Recepção do RH — Sede São Paulo', selections: [{ source: line.source, key: line.key, optionId: option.id, quantity: 1, condition: 'good' }] });
      }
    });
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.issuance.perform', 'huvela.issuance.confirm_on_behalf', 'huvela.safety.equipment_issue', 'huvela.assets.manage', 'huvela.documents.manage'] }, async (clerk) => {
      for (const worker of workers) {
        const due = await dueFor(clerk, { relationshipId: worker.id });
        const picks = due.lines.filter(r => r.source === 'safety' && ['safety_boots', 'protective_gloves'].includes(r.key));
        const selections: (Selection & { source: string })[] = picks.flatMap(r => r.options[0] ? [{ source: r.source, key: r.key, optionId: r.options[0].id, quantity: 1, guidance: 'Confira o ajuste antes do turno e procure o almoxarifado para substituir itens danificados.', exceptionReason: 'Material fictício de demonstração, sem certificado real.' }] : []);
        if (worker.id === employee) {
          for (const line of due.lines.filter(r => r.source === 'assets' && r.reason === 'kit')) {
            const option = line.options.find(r => r.label === 'CR-MAO-0002');
            if (line.kind !== 'uniform' && !option) continue;
            selections.push({ source: line.source, key: line.key, optionId: option?.id, quantity: line.quantity ?? 1, condition: 'good' });
          }
        }
        if (!selections.length) continue;
        const sitting = await perform(clerk, { relationshipId: worker.id, selections, place: 'Almoxarifado de Manaus' });
        if (worker === workers[1]) {
          const paper = await printout(clerk, { issuanceId: sitting.id, locale: 'pt-br' });
          for (const item of paper.statements) await seedAcceptedRequest(ctx, { requestId: item.request.id });
        }
        if (worker.id === employee) await asPersona(ctx, { story, persona: 'employee', permissions: ['huvela.self.use'] }, async (as) => {
          const receipts = await received(as, { relationshipId: employee });
          const gloves = receipts.sittings.find(r => r.id === sitting.id)?.lines.find(r => r.label.includes('Luvas'));
          if (!gloves) return;
          const disputedLines = [{ lineId: gloves.id, account: 'Não recebi o segundo par de luvas.' }];
          const display = await ceremony(as, { issuanceIds: [sitting.id], disputedLines, locale: 'pt-br' });
          await confirm(as, { issuanceIds: [sitting.id], disputedLines, hash: display.hash, locale: display.locale, confirmed: true });
        });
      }
    });
    const relationships = await relationshipsIn(ctx, { reader: 'organization', legalEntityIds: [site.legalEntityId], on: story.anchor });
    const actor = { kind: 'user', userId: `${PERSONA_USER_PREFIX}administrator`, name: 'Administração Taruvel' } as const;
    const permissions = ['huvela.access.manage', 'huvela.issuance.perform', 'huvela.safety.equipment_issue', 'huvela.assets.manage', 'huvela.documents.manage', DEVICES_MANAGE] as const;
    const clerk = withActor(ctx, actor, permissions);
    // Use another worker so the existing pending, paper and phone examples remain visible.
    for (const worker of eligible.filter(item => !workers.includes(item))) {
      const registration = relationships.find(item => item.id === worker.id);
      if (!registration?.registrationNumber) continue;
      const due = await dueFor(clerk, { relationshipId: worker.id });
      const ppe = due.lines.find(item => item.source === 'safety' && item.options.length > 0);
      if (!ppe) continue;
      const uniform = due.lines.find(item => item.source === 'assets' && item.kind === 'uniform');
      const sitting = await perform(clerk, { relationshipId: worker.id, place: 'Almoxarifado de Manaus', selections: [
        { source: ppe.source, key: ppe.key, optionId: ppe.options[0]?.id, quantity: 1, guidance: 'Confira o ajuste antes do turno.', exceptionReason: 'Material fictício de demonstração, sem certificado real.' },
        ...(uniform ? [{ source: uniform.source, key: uniform.key, quantity: uniform.quantity ?? 1, condition: 'good' }] : []),
      ] });
      const { device } = await enrolDevice(clerk, { name: 'Quiosque do almoxarifado', establishmentId: site.id, kind: 'kiosk', capabilities: [CONFIRM_RECEIPT_CAPABILITY] });
      const kiosk = withActor(ctx, { kind: 'machine', principalId: `device:${device.id}`, label: device.name }, []);
      const pinProfile = await createProfile(clerk, { name: 'Cadastro de PINs do almoxarifado', capabilities: [DEVICES_MANAGE], dataClasses: ['directory'] });
      const grant = await grantAccess(ctx, { userId: actor.userId, profileId: pinProfile.id, legalEntityIds: [site.legalEntityId], reason: 'Preparação do quiosque fictício.' });
      const { code: oneTimeCode } = await issuePinCode(withActor(ctx, actor, permissions), { personId: registration.personId });
      await endGrant(clerk, { id: grant.id, reason: 'Preparação concluída.' });
      const credentials = { code: registration.registrationNumber, pin: '480715', locale: 'pt-br' };
      const pin = await setPin(kiosk, { ...credentials, oneTimeCode });
      if (pin.outcome === 'refused') throw new Error(`Fictional issuance PIN refused: ${pin.reason}`);
      const shown = await kioskIssuances(kiosk, credentials);
      const receipt = shown.outcome === 'identified' ? shown.sittings.find(item => item.id === sitting.id) : undefined;
      if (!receipt) throw new Error('Fictional kiosk Issuance not found');
      if (receipt.canConfirm) await confirmIssuance(kiosk, { ...credentials, issuanceId: sitting.id, hash: receipt.hash, confirmed: true });
      break;
    }
  },
};
