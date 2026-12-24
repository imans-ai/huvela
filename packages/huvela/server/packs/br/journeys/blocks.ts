import { type JourneyBlocksPort, type PackBlock, type PackItem, journeyBlocksPort } from '../../../areas/journeys/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';

const copy = 'huvela.pack.br.journeys';
const phase = { key: 'pack_statutory', title: 'Statutory steps', titleKey: `${copy}.phase` };
const document = (documentType: string): PackItem['completion'] => ({ kind: 'document', documentType });
const action = (key: string): PackItem['completion'] => ({ kind: 'action', action: key, params: {} });
const beforeStart = { kind: 'reference', reference: 'start_date', offset: 0, unit: 'calendar', direction: 'before' } as const;
const afterEnd = { kind: 'reference', reference: 'termination_date', offset: 10, unit: 'calendar', direction: 'after' } as const;
const atCommunication = { ...beforeStart, reference: 'communicated_at' };

function item(key: string, completion: PackItem['completion'], options: Pick<PackItem, 'due'> & Partial<Pick<PackItem, 'conditions' | 'waiver'>>): PackItem {
  return {
    key: `pack_${key}`, title: key, titleKey: `${copy}.items.${key}`, phase: phase.key,
    class: 'statutory', required: true, owner: { kind: 'profile_holders', profile: 'hr_generalist' },
    dependsOn: [], conditions: [], waiver: 'never', completion, ...options,
  };
}

const employee = [
  item('primary_identifier', document('identity_document'), { due: beforeStart }),
  item('employment_contract', { kind: 'acceptance' }, { due: beforeStart }),
  item('telework_term', { kind: 'acceptance' }, { due: beforeStart, conditions: [{ kind: 'work_arrangement', values: ['remote', 'hybrid'] }] }),
  item('admission_exam', action('occupational-health.admission_exam'), { due: beforeStart }),
  // Do not choose an eSocial event or equate a sent event with acknowledgement here.
  item('admission_filing', action('payroll.admission_filing'), { due: { ...beforeStart, offset: 1 }, waiver: 'held_outside' }),
  item('collective_agreement', document('collective_agreement_evidence'), { due: beforeStart, waiver: 'held_outside' }),
  item('work_schedule', action('worktime.schedule_assigned'), { due: beforeStart, waiver: 'held_outside' }),
];
const intern = [
  item('internship_agreement', document('internship_agreement'), { due: beforeStart }),
  item('internship_plan', document('internship_plan'), { due: beforeStart }),
  item('internship_insurance', document('internship_insurance'), { due: beforeStart }),
];
const ending = [
  item('dismissal_assessment', action('journeys.dismissal_assessment'), { due: atCommunication }),
  item('termination_settlement', action('payroll.termination_settlement'), { due: afterEnd }),
  { ...item('vacation_settlement', action('time-off.settlement'), { due: afterEnd }), titleKey: 'huvela.time_off_programming.settlement.title' },
  item('document_delivery', action('journeys.document_delivery'), { due: afterEnd }),
  item('termination_filing', action('payroll.termination_filing'), { due: null, waiver: 'held_outside' }),
  item('termination_exam', action('occupational-health.termination_exam'), { due: afterEnd }),
  item('ppp', document('ppp'), { due: afterEnd, waiver: 'held_outside' }),
];

function block(items: readonly PackItem[]): PackBlock {
  return { phases: items.length === 0 ? [] : [phase], items };
}

export const brJourneyBlocks = implementPort<JourneyBlocksPort>(br, journeyBlocksPort, {
  blockFor({ kind, relationshipKind, workerCategory }) {
    if (kind === 'offboarding') {
      if (relationshipKind === 'employee') return block(ending);
      if (relationshipKind === 'intern') return block([item('completion_statement', document('completion_statement'), { due: null })]);
    }
    if (kind === 'hiring' || kind === 'onboarding') {
      if (relationshipKind === 'employee') {
        return block(workerCategory === '103'
          ? [...employee, item('apprentice_enrolment', document('apprentice_enrolment'), { due: beforeStart })]
          : employee);
      }
      if (relationshipKind === 'intern') return block(intern);
      if (relationshipKind === 'contractor') return block([employee[0]!, item('service_contract', document('service_contract'), { due: beforeStart })]);
      if (relationshipKind === 'external_worker') return block([employee[0]!, item('provider_reference', document('provider_reference'), { due: beforeStart })]);
    }
    return block([]);
  },
}, { level: 'partial', notes: [`${copy}.coverage`] });
