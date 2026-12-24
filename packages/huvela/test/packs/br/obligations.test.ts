import { describe, expect, it } from 'vitest';
import { brLayoutDataset, brObligationFilings } from '../../../server/packs/br/obligations';
import { LocalDate } from '../../../server/kernel/time';

describe('Brazilian Fact Notices', () => {
  const day = LocalDate.parse('2026-11-03');
  const builder = brObligationFilings.implementation;
  const common = {
    factDate: day, relationshipKind: 'employee', registrationNumber: '12',
    legalEntity: { name: 'Fictional employer', country: 'BR', taxId: 'DEMO' },
    person: { legalName: 'Fictional worker', birthDate: LocalDate.parse('1988-09-02'), identifiers: { cpf: 'DEMO-CPF' } },
    groups: { contract_terms: { workerCategory: '101', contractType: 'indefinite' } },
    basePay: { amount: '3200.00', currency: 'BRL', payUnit: 'monthly' },
    params: { reasonCode: 'DEMO-END' },
  };

  it('keeps the specialist gate and the layout limitations explicit', () => {
    expect(brLayoutDataset.dataset.versions[0]).toMatchObject({ incomplete: 'huvela.pack.br.obligations.notes.layout_incomplete' });
  });

  it('records S-2200 admission identity and employment data separately', () => {
    const notice = builder.build({ ...common, eventType: 'S-2200' });
    expect(notice?.missing).toEqual([]);
    expect(notice?.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'worker.cpf', dataClass: 'personal_identity', value: 'DEMO-CPF' }),
      expect.objectContaining({ field: 'admission.date', value: '2026-11-03' }),
      expect.objectContaining({ field: 'contract.salary', dataClass: 'compensation', value: '3200.00' }),
    ]));
  });

  it('keeps a contract alteration separate from personal data', () => {
    const notice = builder.build({ ...common, eventType: 'S-2206' });
    expect(notice?.fields).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'change.date', value: '2026-11-03' })]));
    expect(builder.predecessors('S-2206')).toContain('S-2200');
  });

  it('leaves remuneration to the processor on S-2299', () => {
    const notice = builder.build({ ...common, eventType: 'S-2299' });
    expect(notice?.fields).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'termination.reason', value: 'DEMO-END' })]));
    expect(notice?.fields.map(field => field.field)).not.toContain('contract.salary');
    expect(notice?.notes).toContain('huvela.pack.br.obligations.notes.remuneration_by_processor');
  });
});
