import { describe, expect, it } from 'vitest';
import type { AgreementApplicability, DecisionView, EstablishmentApplicability } from '../../app/kernel/rules/agreements-types';
import { APPLICABILITY_CELL_ICONS, APPLICABILITY_CELL_STATES, applicabilityGrid, cellHash, cellState, gridCell, parseCellHash } from '../../app/kernel/rules/applicability-grid';

/**
 * Applicability by Establishment as a grid: one cell for every Establishment and agreement, each
 * with a state (never blank), and the hash a phone's list follows to open a cell.
 */
function decision(partial: Partial<DecisionView>): DecisionView {
  return {
    id: 'd', subjectId: 's', agreementId: 'a', target: 'establishment', legalEntityId: 'le', establishmentId: 'e', relationshipId: null, personId: null, personName: null,
    state: 'confirmed', outcome: 'applies', proposed: 'applies', reasons: [], trigger: 'proposal', decidedAt: null, from: '2026-01-01', to: null, restated: false,
    ...partial,
  };
}

function agreement(id: string, title: string, made: DecisionView | null): AgreementApplicability {
  return { agreementId: id, title, instrument: 'cct', validFrom: '2026-01-01', validTo: null, status: 'in_force', decision: made };
}

function establishment(id: string, name: string, agreements: AgreementApplicability[], relationships: DecisionView[] = []): EstablishmentApplicability {
  return { id, name, legalEntityId: 'le', legalEntityName: 'Alfa', agreements, relationships };
}

describe('cell states', () => {
  it('shows the confirmed outcome, the proposal waiting for a person, or no proposal', () => {
    expect(cellState(decision({ outcome: 'uncertain' }))).toBe('uncertain');
    expect(cellState(decision({ outcome: 'does_not_apply' }))).toBe('does_not_apply');
    expect(cellState(decision({ outcome: 'conflict' }))).toBe('conflict');
    expect(cellState(decision({ state: 'proposed', outcome: 'uncertain', proposed: 'does_not_apply' }))).toBe('waiting_does_not_apply');
    expect(cellState(null)).toBe('not_proposed');
  });

  it('gives every state an icon', () => {
    expect(Object.keys(APPLICABILITY_CELL_ICONS).sort()).toEqual([...APPLICABILITY_CELL_STATES].sort());
  });
});

describe('the grid', () => {
  const admin = 'agreement:admin';
  const metal = 'agreement:metal';
  const overview = {
    establishments: [
      establishment('e:sp', 'São Paulo', [agreement(admin, 'CCT Administrativos', decision({ outcome: 'applies' }))]),
      establishment('e:mao', 'Manaus', [
        agreement(admin, 'CCT Administrativos', decision({ outcome: 'does_not_apply' })),
        agreement(metal, 'CCT Metalúrgicos', decision({ outcome: 'uncertain' })),
      ]),
      establishment('e:only-people', 'Somente pessoas', [], [decision({ target: 'relationship' })]),
    ],
  };
  const grid = applicabilityGrid(overview);

  it('has Establishments with agreements as rows and each agreement once as a column', () => {
    expect(grid.rows.map(row => row.key)).toEqual(['e:sp', 'e:mao']);
    expect(grid.columns.map(column => [column.key, column.title])).toEqual([[admin, 'CCT Administrativos'], [metal, 'CCT Metalúrgicos']]);
  });

  it('fills every cell, an agreement that does not cover the Establishment included', () => {
    expect(grid.cells.map(cell => [cell.row, cell.column, cell.state])).toEqual([
      ['e:sp', admin, 'applies'], ['e:sp', metal, 'out_of_scope'], ['e:mao', admin, 'does_not_apply'], ['e:mao', metal, 'uncertain'],
    ]);
    expect(gridCell(grid, 'e:sp', metal)).toMatchObject({ agreement: null, decision: null });
    expect(gridCell(grid, 'e:mao', metal)?.decision?.outcome).toBe('uncertain');
    expect(gridCell(grid, 'e:nowhere', metal)).toBeNull();
  });

  it('opens a cell from its hash and refuses any other hash', () => {
    const cell = { row: 'e:sp', column: admin };
    expect(cellHash(cell)).toBe('#decision:e%3Asp:agreement%3Aadmin');
    expect(parseCellHash(cellHash(cell))).toEqual(cell);
    expect(parseCellHash('#other')).toBeNull();
    expect(parseCellHash('#decision:onlyrow')).toBeNull();
    expect(parseCellHash('#decision:%E0%A4%A:x')).toBeNull();
  });
});
