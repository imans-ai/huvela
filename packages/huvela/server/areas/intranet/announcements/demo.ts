/**
 * Operation group `announcements`'s part of the `intranet` area's demo: the owner's Follow-up List
 * made visible.
 *
 * - "Regras de segurança da linha de produção", an important safety rule of Taruvel Indústria for
 *   the Manaus plant, requiring a read confirmation within five business days, linking the plant's
 *   Policy Document and marked for common areas, published three days ago. On the production
 *   coordinator's team (the manager persona) every state is present: confirmed, opened and not
 *   confirmed, not opened yet (the employee persona), three operators told in person in one
 *   session of which one disputed it, two without a sign-in, and the operator on sick leave shown
 *   as "follow-up paused" where time off is present.
 * - "Nova rotina de bloqueio e etiquetagem", for the four people of Maintenance: under ten
 *   addressed, so its list has pending and confirmed only.
 * - "Show opened detail" is off for the Lisbon Legal Entity.
 *
 * The plant's operators sign in with fictional Host Users (`demo-cast:<relationship key>`), linked
 * through the access kernel's own command, so that opening and confirming go through the group's
 * entry points as those people, at the moment each happened (`at`). Ids derive from story keys
 * (`intranet:announcement:…`). Over a people port without the cast (a test loading a few seeds)
 * nobody is addressed: the announcements stay drafts and nothing else is written.
 */
import { and, eq } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { type DemoStory, at } from '../../../demo';
import { PERSONA_USER_PREFIX, accessContext, linkPerson } from '../../../kernel/access';
import { acceptanceStates } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, withActor } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { approvedBefore } from '../publications/demo';
import { findPublication, writeAnnouncement, writePublication } from '../publications/announcements';
import { intranetToday } from '../publications/kinds';
import { disputeAttestation, recordAttestation } from './attestations';
import { confirmReading, openAnnouncement } from './reading';
import { confirmationBlock } from './requests';
import { setFollowUpDetail } from './settings';
import { intranetAttestation } from './schema';

const CAST_USER_PREFIX = 'demo-cast:';
const body = (...paragraphs: string[]) => paragraphs.map(text => `<p>${text}</p>`).join('');
const READER: readonly PermissionCode[] = ['huvela.intranet.view', 'huvela.self.use'];

/** The production coordinator's reports who sign in (the employee persona, `operator`, signs in as the persona). */
const SIGNED_IN = ['shift-leader-day', 'shift-leader-night', 'operator-2', 'operator-3', 'operator-4', 'operator-5', 'operator-rehired', 'operator-night', 'operator-on-sick-leave', 'apprentice'] as const;
/** The maintenance people who sign in. */
const MAINTENANCE = ['maintenance-coordinator', 'maintenance-technician-acting', 'maintenance-technician', 'maintenance-technician-2'] as const;

function nameOf(story: DemoStory, personId: Id): string {
  const person = story.persons.find(item => item.id === personId);
  return person ? `${(person.socialName ?? person.civilName).given} ${(person.socialName ?? person.civilName).family}` : 'Pessoa';
}

/** The policy, when the documents seed stored it. */
async function existingPolicy(ctx: CommandContext, policyId: Id): Promise<Id | null> {
  try {
    await acceptanceStates(ctx, { policyId, personIds: [] });
    return policyId;
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'not_found') return null;
    throw error;
  }
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const issuerId = story.id('intranet:issuer:industria');
    const administrator = story.persona('administrator');
    const admin = withActor(ctx, { kind: 'user', userId: `${PERSONA_USER_PREFIX}administrator`, name: nameOf(story, administrator.personId) }, ['huvela.access.manage', 'huvela.intranet.configure']);

    /** A cast member's own context: their fictional Host User, seen and linked once. */
    const users = new Map<string, string>();
    async function sign(key: string): Promise<string> {
      const known = users.get(key);
      if (known) return known;
      const relationship = story.relationship(`relationship:${key}`);
      const userId = `${CAST_USER_PREFIX}${key}`;
      await accessContext(withActor(ctx, { kind: 'user', userId, name: nameOf(story, relationship.personId) }, []));
      await linkPerson(admin, { userId, personId: relationship.personId, reason: 'Acesso fictício da demonstração' });
      users.set(key, userId);
      return userId;
    }
    const as = (past: CommandContext, key: string, permissions: readonly PermissionCode[] = READER) => {
      const relationship = story.relationship(`relationship:${key}`);
      return withActor(past, { kind: 'user', userId: users.get(key)!, name: nameOf(story, relationship.personId) }, permissions);
    };
    const persona = (past: CommandContext, code: 'manager' | 'employee', permissions: readonly PermissionCode[]) => {
      const found = story.persona(code);
      return withActor(past, { kind: 'user', userId: `${PERSONA_USER_PREFIX}${code}`, name: nameOf(story, found.personId) }, permissions);
    };

    // The plant's safety rule, published three days ago.
    const rule = story.id('intranet:announcement:regras-linha');
    const policyId = await existingPolicy(ctx, story.id('documents:policy:plant-safety'));
    const published = await at(ctx, story.date({ days: -3 }), async (past) => {
      await writeAnnouncement(past, {
        newId: rule,
        authorPersonId: story.persona('hr_generalist').personId,
        issuerId,
        category: 'safety',
        priority: 'important',
        audience: { groups: [[{ kind: 'establishment', values: [story.establishment('establishment:manaus').id] }]] },
        authoritativeLocale: 'pt-br',
        variants: [{
          locale: 'pt-br',
          title: 'Regras de segurança da linha de produção',
          bodyHtml: body(
            'A partir desta semana, o uso de protetor auricular e óculos de segurança é obrigatório em toda a linha de produção.',
            'A circulação de pedestres segue as faixas amarelas; empilhadeiras têm preferência nos cruzamentos.',
            'As regras completas estão na política “Regras de segurança da fábrica”.',
          ),
        }],
        readConfirmation: { required: true, dueDays: 5 },
        policyId,
        commonArea: true,
      }, { check: false });
      await approvedBefore(past, rule);
      const row = await findPublication(past, rule);
      if (await confirmationBlock(past, row, intranetToday(past))) return false;
      await writePublication(past, row, {}, { warnings: false });
      return true;
    });
    if (!published) return;

    for (const key of SIGNED_IN) await sign(key);
    const version = 1;
    // Two days ago: some opened it; a day later, some of them confirmed.
    await at(ctx, story.date({ days: -2 }), async (past) => {
      for (const key of ['shift-leader-day', 'operator-2', 'operator-3', 'operator-4', 'operator-5'] as const) {
        await openAnnouncement(as(past, key), { id: rule, locale: 'pt-br', noticeShown: true });
      }
    });
    await at(ctx, story.date({ days: -1 }), async (past) => {
      for (const key of ['shift-leader-day', 'operator-3', 'operator-5'] as const) {
        await confirmReading(as(past, key), { publicationId: rule, version, variant: 'pt-br', locale: 'pt-br' });
      }
      // The coordinator told three people on the night shift in person, at the shift change.
      const coordinator = persona(past, 'manager', ['huvela.intranet.view', 'huvela.intranet.attest', 'huvela.team.use']);
      await recordAttestation(coordinator, {
        publicationId: rule,
        heldOn: story.date({ days: -1 }),
        place: 'Troca de turno, linha 2',
        locale: 'pt-br',
        personIds: ['shift-leader-night', 'operator-night', 'operator-rehired'].map(key => story.relationship(`relationship:${key}`).personId),
      });
    });
    // One of them was not there and disputes it.
    const rehired = story.relationship('relationship:operator-rehired').personId;
    const [disputed] = await ctx.tx.select().from(intranetAttestation)
      .where(and(eq(intranetAttestation.organizationId, ctx.organization.id), eq(intranetAttestation.publicationId, rule), eq(intranetAttestation.personId, rehired)));
    if (disputed) {
      await disputeAttestation(as(ctx, 'operator-rehired'), { id: disputed.id, text: 'Eu estava de folga na troca de turno; ninguém falou comigo.' }, { expectedVersion: disputed.version });
    }

    // Maintenance's lockout routine: four people, so its list has pending and confirmed only.
    for (const key of MAINTENANCE) await sign(key);
    const lockout = story.id('intranet:announcement:bloqueio');
    await at(ctx, story.date({ days: -2 }), async (past) => {
      await writeAnnouncement(past, {
        newId: lockout,
        authorPersonId: story.persona('hr_generalist').personId,
        issuerId,
        category: 'safety',
        priority: 'normal',
        audience: { groups: [[{ kind: 'unit', values: [story.unit('unit:maintenance').id], descendants: false }]] },
        authoritativeLocale: 'pt-br',
        variants: [{
          locale: 'pt-br',
          title: 'Nova rotina de bloqueio e etiquetagem',
          bodyHtml: body('Antes de qualquer manutenção, a máquina é desligada, bloqueada e etiquetada pelo próprio técnico.', 'A chave do cadeado fica com quem fez o bloqueio até o fim do serviço.'),
        }],
        readConfirmation: { required: true, dueDays: 3 },
      }, { check: false });
      await approvedBefore(past, lockout);
      const row = await findPublication(past, lockout);
      if (await confirmationBlock(past, row, intranetToday(past))) return;
      await writePublication(past, row, {}, { warnings: false });
      await openAnnouncement(as(past, 'maintenance-technician'), { id: lockout, locale: 'pt-br', noticeShown: true });
      await confirmReading(as(past, 'maintenance-technician'), { publicationId: lockout, version: 1, variant: 'pt-br', locale: 'pt-br' });
    });

    // Lisbon keeps the opened detail off.
    await setFollowUpDetail(admin, { legalEntityId: story.legalEntity('legal-entity:taruvel-europa').id, shown: false }, { expectedVersion: 0 });
  },
};
