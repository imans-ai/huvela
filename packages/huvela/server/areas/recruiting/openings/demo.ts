/**
 * Operation group `openings`'s part of the `recruiting` area's demo (items 3 to 9), written through
 * the group's own write paths: an Opening on each authorised requisition, with its hiring team, its
 * stages copied from a Pipeline Template and its Selection Criteria. The HR generalist leads the
 * selections; the manager persona is the hiring manager of the operators and an interviewer for the
 * quality analyst; the employee persona interviews operators. The finance manager's replacement is
 * a confidential Opening whose team is the administrator and the HR generalist, so the manager
 * persona never sees that it exists.
 *
 * A requisition the requisitions part could not get authorised (a persona not in force) gets no
 * Opening.
 */
import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { DEMO_TEMPLATES } from '../configuration/demo';
import { DEMO_REQUISITIONS } from '../requisitions/demo';
import { findRequisition } from '../requisitions/requisitions';
import type { MemberLine } from './domain/model';
import { type CriterionInput, findOpening, writeCriteria, writeOpening } from './openings';
import { postingsForOpening, publishPosting, savePostingDraft } from './postings';

interface DemoOpening {
  readonly key: string;
  readonly requisition: string;
  readonly template: string;
  readonly confidential?: boolean;
  readonly lead: string;
  readonly team: readonly { readonly relationship: string; readonly role: MemberLine['role'] }[];
  readonly criteria: readonly CriterionInput[];
}

const OPENINGS: readonly DemoOpening[] = [
  {
    key: 'recruiting:opening-people', requisition: DEMO_REQUISITIONS.people, template: DEMO_TEMPLATES.specialist,
    lead: 'hr-analyst', team: [{ relationship: 'people-manager', role: 'hiring_manager' }],
    criteria: [{ name: 'Experiência com a integração de novos colegas', kind: 'assessed' }],
  },
  {
    key: 'recruiting:opening-operators',
    requisition: DEMO_REQUISITIONS.operators,
    template: DEMO_TEMPLATES.operational,
    lead: 'hr-analyst',
    team: [
      { relationship: 'production-coordinator', role: 'hiring_manager' },
      { relationship: 'shift-leader-day', role: 'interviewer' },
      { relationship: 'operator', role: 'interviewer' },
    ],
    criteria: [
      { name: 'Experiência em linha de produção', kind: 'requirement', monthsInActivity: 6, description: 'Seis meses em linha de montagem ou envase.' },
      { name: 'Disponibilidade para turnos', kind: 'requirement' },
      { name: 'Atenção à segurança', kind: 'assessed', description: 'Segue procedimentos e aponta riscos.' },
    ],
  },
  {
    key: 'recruiting:opening-quality',
    requisition: DEMO_REQUISITIONS.quality,
    template: DEMO_TEMPLATES.specialist,
    lead: 'hr-analyst',
    team: [
      { relationship: 'plant-manager', role: 'hiring_manager' },
      { relationship: 'production-coordinator', role: 'interviewer' },
      { relationship: 'quality-analyst', role: 'interviewer' },
      { relationship: 'people-manager', role: 'interviewer' },
    ],
    criteria: [
      { name: 'Formação técnica em química, alimentos ou qualidade', kind: 'requirement' },
      { name: 'Análise de causa raiz', kind: 'assessed', description: 'Conduz um 5 porquês ou um Ishikawa sem apoio.' },
      { name: 'Comunicação com a produção', kind: 'assessed' },
    ],
  },
  {
    key: 'recruiting:opening-lisbon',
    requisition: DEMO_REQUISITIONS.lisbon,
    template: DEMO_TEMPLATES.specialist,
    lead: 'hr-analyst',
    team: [{ relationship: 'europe-manager', role: 'hiring_manager' }, { relationship: 'europe-representative', role: 'interviewer' }],
    criteria: [
      { name: 'Inglês fluente', kind: 'requirement' },
      { name: 'Negociação', kind: 'assessed', description: 'Conduz uma negociação de preço com um cliente industrial.' },
    ],
  },
  {
    key: 'recruiting:opening-shift-leader',
    requisition: DEMO_REQUISITIONS.shiftLeader,
    template: DEMO_TEMPLATES.internal,
    lead: 'hr-analyst',
    team: [{ relationship: 'production-coordinator', role: 'hiring_manager' }, { relationship: 'shift-leader-night', role: 'interviewer' }],
    criteria: [
      { name: 'Liderança de equipe', kind: 'assessed' },
      { name: 'Conhecimento da linha', kind: 'assessed' },
    ],
  },
  {
    key: 'recruiting:opening-finance',
    requisition: DEMO_REQUISITIONS.finance,
    template: DEMO_TEMPLATES.specialist,
    confidential: true,
    lead: 'people-manager',
    team: [{ relationship: 'hr-analyst', role: 'recruiter' }, { relationship: 'corporate-director', role: 'hiring_manager' }],
    criteria: [
      { name: 'Experiência em controladoria de indústria', kind: 'assessed' },
      { name: 'Graduação em contabilidade, economia ou administração', kind: 'requirement' },
    ],
  },
];

const personOf = (story: DemoStory, slug: string): Id => story.relationship(`relationship:${slug}`).personId;

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    for (const item of OPENINGS) {
      const id = story.id(item.key);
      if (await findOpening(ctx, id).catch(() => null)) continue;
      const requisition = await findRequisition(ctx, story.id(item.requisition)).catch(() => null);
      if (!requisition || requisition.state !== 'authorised') continue;
      const lead = personOf(story, item.lead);
      const opened = await writeOpening(ctx, {
        newId: id,
        requisitionId: requisition.id,
        templateId: story.id(item.template),
        confidential: item.confidential ?? false,
        ...(item.key === 'recruiting:opening-quality' ? { identityHiddenUntil: 'interview' as const } : {}),
        ...(item.key === 'recruiting:opening-operators' ? { affirmativeMode: 'preferential' as const, targetGroups: ['accessibility'] } : {}),
        leadPersonId: lead,
        members: [{ personId: lead, role: 'recruiter', lead: true }, ...item.team.map(member => ({ personId: personOf(story, member.relationship), role: member.role, lead: false }))],
      });
      await writeCriteria(ctx, opened, item.criteria);
    }
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.recruiting.manage'] }, async (as) => {
      for (const item of [
        { key: 'recruiting:opening-shift-leader', audience: 'internal', title: 'Liderança de turno', description: 'Acompanhe a passagem de turno e apoie a equipe da linha de produção.' },
        { key: 'recruiting:opening-operators', audience: 'public', title: 'Operação de linha de produção', description: 'Trabalhe na linha de envase em Manaus, com acompanhamento no início das atividades.' },
      ] as const) {
        const opening = await findOpening(as, story.id(item.key)).catch(() => null);
        if (!opening || opening.state !== 'open') continue;
        if ((await postingsForOpening(as, { openingId: opening.id })).some(row => row.audience === item.audience)) continue;
        const draft = await savePostingDraft(as, { openingId: opening.id, audience: item.audience, content: {
          title: item.title, description: item.description, locale: 'pt-br', noticeVersion: 'taruvel-recrutamento-1',
        } });
        await publishPosting(as, { id: draft.id, confirmations: draft.checklist });
      }
    });
  },
};
