/**
 * Operation group `catalogue`'s part of the `learning` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { PERSONA_USER_PREFIX, grantAccess, listProfiles } from '../../../kernel/access';
import { Instant, LocalTime, TimeZone } from '../../../kernel/time';
import { learningManage, learningRecord } from './access';
import { LEARNING_ADMINISTRATOR_PROFILE } from './defaults';
import { changeSession, publishItemVersion, saveInstructor, saveItem, scheduleSession } from './index';
import { issueCertificate, recordAttendance, sealSession } from '../records';
import { enrol } from '../delivery';

const names = [
  ['plant_induction', 'Integração de segurança da fábrica'], ['height_initial', 'Trabalho em altura — formação inicial'],
  ['height_refresher', 'Trabalho em altura — reciclagem'], ['electrical', 'Segurança em instalações elétricas'],
  ['forklift', 'Operação de empilhadeira'], ['harassment', 'Prevenção do assédio'], ['conduct', 'Código de conduta'],
  ['quality', '5S e qualidade'], ['shift_leadership', 'Liderança de turno'], ['feedback', 'Feedback para lideranças'],
  ['spreadsheet', 'Planilhas para o dia a dia'], ['data_protection', 'Proteção de dados para RH'],
  ['wellbeing', 'Bem-estar no trabalho'], ['conference', 'Encontro de operações industriais'],
] as const;

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const night = await saveInstructor(ctx, { personId: story.person('person:francisco-uchoa').id, name: 'Francisco Uchôa', qualification: 'Líder de turno e instrutor interno' });
    const responsible = await saveInstructor(ctx, { personId: story.person('person:adriana-cavalcante').id, name: 'Adriana Cavalcante', qualification: 'Responsável pelo programa de operações', mayBeTechnicalResponsible: true });
    const administrator = story.persona('administrator');
    const teacher = await saveInstructor(ctx, { personId: administrator.personId, name: 'Cláudia Rocha', qualification: 'Gestora de Pessoas e instrutora interna' });
    for (const [code, title] of names) {
      const kind = code === 'spreadsheet' ? 'link' : code === 'harassment' || code === 'conduct' ? 'document' : code === 'conference' ? 'external_upload' : 'session_attendance';
      const saved = await saveItem(ctx, { code, definition: { title, discreet: code === 'harassment' || code === 'wellbeing',
        programme: code === 'forklift' ? 'Verificação do equipamento, circulação no pátio e manobras acompanhadas.' : '',
        activities: [{ key: 'main', kind, required: true }],
      } });
      const published = await publishItemVersion(ctx, { itemId: saved.id });
      if (code === 'feedback') {
        const zone = TimeZone.parse('America/Sao_Paulo');
        const day = story.date({ days: 8 });
        const session = await scheduleSession(ctx, { legalEntityId: story.legalEntity('legal-entity:taruvel-industria').id,
          itemVersionId: published.id, seats: 1, waitingList: true, instructorIds: [teacher.id],
          dates: [{ from: Instant.fromLocal(day, LocalTime.parse('09:00'), zone), to: Instant.fromLocal(day, LocalTime.parse('10:30'), zone), zone, place: 'Sala de treinamento — São Paulo' }],
        });
        await changeSession(ctx, { ...session.plan, sessionId: session.id, state: 'open' });
        await asPersona(ctx, { story, persona: 'administrator', permissions: [learningManage] }, async (as) => {
          for (const key of ['operator', 'operator-3']) {
            await enrol(as, { relationshipId: story.relationship(`relationship:${key}`).id, itemId: saved.id, sessionId: session.id });
          }
        });
      }
      if (code === 'shift_leadership') {
        const zone = TimeZone.parse('America/Manaus');
        const day = story.date({ days: -2 });
        const session = await scheduleSession(ctx, { legalEntityId: story.legalEntity('legal-entity:taruvel-industria').id,
          itemVersionId: published.id, seats: 6, instructorIds: [night.id],
          dates: [{ from: Instant.fromLocal(day, LocalTime.parse('09:00'), zone), to: Instant.fromLocal(day, LocalTime.parse('11:00'), zone), zone, place: 'Sala de treinamento — Manaus' }],
        });
        const open = await changeSession(ctx, { ...session.plan, sessionId: session.id, state: 'open' });
        const closed = await changeSession(ctx, { ...open.plan, sessionId: session.id, state: 'closed' });
        await changeSession(ctx, { ...closed.plan, sessionId: session.id, state: 'held' });
      }
      if (code !== 'forklift') continue;
      const zone = TimeZone.parse('America/Manaus');
      const day = story.date({ days: -3 });
      const dates = [{ from: Instant.fromLocal(day, LocalTime.parse('08:00'), zone), to: Instant.fromLocal(day, LocalTime.parse('10:00'), zone), zone, place: 'Pátio da Fábrica Manaus' }];
      const session = await scheduleSession(ctx, { dates, legalEntityId: story.legalEntity('legal-entity:taruvel-industria').id, itemVersionId: published.id,
        seats: 8, instructorIds: [night.id], technicalResponsibleId: responsible.id,
      });
      await asPersona(ctx, { story, persona: 'administrator', permissions: [learningManage, learningRecord] }, async (as) => {
        const profile = (await listProfiles(ctx, {})).find(row => row.key === LEARNING_ADMINISTRATOR_PROFILE);
        if (!profile) throw new Error('The Learning demo requires the Learning Administrator reference profile');
        await grantAccess(ctx, {
          userId: `${PERSONA_USER_PREFIX}administrator`, profileId: profile.id, legalEntityIds: [session.legalEntityId],
          reason: 'Administração dos treinamentos da empresa industrial',
        });
        const open = await changeSession(as, { ...session.plan, sessionId: session.id, state: 'open' });
        await recordAttendance(as, { sessionId: session.id, sessionDateId: open.plan.dates[0]!.id, rows: ['operator', 'operator-3'].map(key => ({
          relationshipId: story.relationship(`relationship:${key}`).id, mark: { state: 'present' as const },
        })) });
        const closed = await changeSession(as, { ...open.plan, sessionId: session.id, state: 'closed' });
        await changeSession(as, { ...closed.plan, sessionId: session.id, state: 'held' });
        const { recordIds } = await sealSession(as, { sessionId: session.id });
        if (recordIds[0]) await issueCertificate(as, { recordId: recordIds[0], requiredSigners: ['worker', 'technical_responsible'] });
      });
    }
  },
};
