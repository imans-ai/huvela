/**
 * The `br` Country Pack's Statutory Dataset `people.termination-motives`.
 *
 * eSocial Tabela 19, Motivos de Desligamento, with the categories each motive applies to as the
 * table states them. Read by terminations and the chain codes.
 *
 * Taken from the official layout pages of the eSocial (gov.br) on 2026-11-14; codes, descriptions
 * and dates exactly as published, never typed from memory. A later layout revision is a new
 * version, never an edit of this one. Not legal advice.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import { br } from '../../pack';
import type { TerminationMotivesContent } from '../domain/tables';

const CONTENT: TerminationMotivesContent = {
  table: '19',
  rows: [
    { code: '01', description: 'Rescisão com justa causa, por iniciativa do empregador', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '02', description: 'Rescisão sem justa causa, por iniciativa do empregador', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '03', description: 'Rescisão antecipada do contrato a termo por iniciativa do empregador', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '04', description: 'Rescisão antecipada do contrato a termo por iniciativa do empregado', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '05', description: 'Rescisão por culpa recíproca', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '06', description: 'Rescisão por término do contrato a termo', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '07', description: 'Rescisão do contrato de trabalho por iniciativa do empregado', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '08', description: 'Rescisão do contrato de trabalho por interesse do(a) empregado(a), nas hipóteses previstas nos arts. 394 e 483, § 1º, da CLT', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '09', description: 'Rescisão por opção do empregado em virtude de falecimento do empregador individual ou empregador doméstico', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '10', description: 'Rescisão por falecimento do empregado', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '11', description: 'Transferência de empregado para empresa do mesmo grupo empresarial que tenha assumido os encargos trabalhistas, sem que tenha havido rescisão do contrato de trabalho', validFrom: '2014-01-01', validTo: null, categories: 'Todos, exceto [104]' },
    { code: '12', description: 'Transferência de empregado da empresa consorciada para o consórcio que tenha assumido os encargos trabalhistas, e vice-versa, sem que tenha havido rescisão do contrato de trabalho', validFrom: '2014-01-01', validTo: null, categories: 'Todos, exceto [104]' },
    { code: '13', description: 'Transferência de empregado de empresa ou consórcio, para outra empresa ou consórcio que tenha assumido os encargos trabalhistas por motivo de sucessão (fusão, cisão ou incorporação), sem que tenha havido rescisão do contrato de trabalho', validFrom: '2014-01-01', validTo: null, categories: 'Todos, exceto [104]' },
    { code: '14', description: 'Rescisão do contrato de trabalho por encerramento da empresa, de seus estabelecimentos ou supressão de parte de suas atividades ou falecimento do empregador individual ou empregador doméstico sem continuação da atividade', validFrom: '2014-01-01', validTo: '2024-01-21', categories: 'Todos' },
    { code: '15', description: 'Rescisão do contrato de aprendizagem por desempenho insuficiente, inadaptação ou ausência injustificada do aprendiz à escola que implique perda do ano letivo', validFrom: '2014-01-01', validTo: '2021-07-18', categories: 'Todos, exceto [104]' },
    { code: '16', description: 'Declaração de nulidade do contrato de trabalho por infringência ao inciso II do art. 37 da Constituição Federal, quando mantido o direito ao salário', validFrom: '2014-01-01', validTo: null, categories: 'Todos, exceto [104]' },
    { code: '17', description: 'Rescisão indireta do contrato de trabalho', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '18', description: 'Aposentadoria compulsória', validFrom: '2014-01-01', validTo: '2021-07-18', categories: 'Todos, exceto [104]' },
    { code: '19', description: 'Aposentadoria por idade', validFrom: '2014-01-01', validTo: '2021-07-18', categories: '[301, 302, 303, 306, 307, 309]' },
    { code: '20', description: 'Aposentadoria por idade e tempo de contribuição', validFrom: '2014-01-01', validTo: '2021-07-18', categories: '[301, 302, 303, 306, 307, 309]' },
    { code: '21', description: 'Reforma militar', validFrom: '2014-01-01', validTo: '2021-07-18', categories: '[301, 302, 303, 306, 307, 309]' },
    { code: '21', description: 'Reforma militar', validFrom: '2021-07-19', validTo: null, categories: '[307, 314]' },
    { code: '22', description: 'Reserva militar', validFrom: '2014-01-01', validTo: '2021-07-18', categories: '[301, 302, 303, 306, 307, 309]' },
    { code: '22', description: 'Reserva militar', validFrom: '2021-07-19', validTo: null, categories: '[307, 314]' },
    { code: '23', description: 'Exoneração', validFrom: '2014-01-01', validTo: '2021-07-18', categories: '[301, 302, 303, 306, 307, 309]' },
    { code: '23', description: 'Exoneração', validFrom: '2021-07-19', validTo: null, categories: '[301, 302, 303, 306, 307, 309, 310, 312, 314]' },
    { code: '24', description: 'Demissão', validFrom: '2014-01-01', validTo: '2021-07-18', categories: '[301, 302, 303, 306, 307, 309]' },
    { code: '24', description: 'Demissão', validFrom: '2021-07-19', validTo: null, categories: '[301, 302, 303, 306, 307, 309, 310, 312, 314]' },
    { code: '25', description: 'Vacância de cargo efetivo', validFrom: '2014-01-01', validTo: '2021-07-18', categories: '[301, 302, 303, 306, 307, 309]' },
    { code: '25', description: 'Vacância de cargo efetivo', validFrom: '2021-07-19', validTo: null, categories: '[301, 307, 314]' },
    { code: '26', description: 'Rescisão do contrato de trabalho por paralisação temporária ou definitiva da empresa, estabelecimento ou parte das atividades motivada por atos de autoridade municipal, estadual ou federal', validFrom: '2014-01-01', validTo: null, categories: 'Todos, exceto [104]' },
    { code: '27', description: 'Rescisão por motivo de força maior', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '28', description: 'Término da cessão/requisição', validFrom: '2014-01-01', validTo: '2021-07-18', categories: 'Todos, exceto [104]' },
    { code: '29', description: 'Redistribuição', validFrom: '2014-01-01', validTo: '2021-07-18', categories: 'Todos, exceto [104]' },
    { code: '29', description: 'Redistribuição ou Reforma Administrativa', validFrom: '2021-07-19', validTo: null, categories: '[301, 303, 306, 307, 309, 314]' },
    { code: '30', description: 'Mudança de regime trabalhista', validFrom: '2014-01-01', validTo: null, categories: 'Todos, exceto [104]' },
    { code: '31', description: 'Reversão de reintegração', validFrom: '2014-01-01', validTo: '2024-09-17', categories: 'Todos, exceto [104]' },
    { code: '32', description: 'Extravio de militar', validFrom: '2014-01-01', validTo: '2021-07-18', categories: 'Todos, exceto [104]' },
    { code: '32', description: 'Extravio de militar', validFrom: '2021-07-19', validTo: null, categories: '[307, 314]' },
    { code: '33', description: 'Rescisão por acordo entre as partes (art. 484-A da CLT)', validFrom: '2017-11-11', validTo: null, categories: 'Todos' },
    { code: '34', description: 'Transferência de titularidade do empregado doméstico para outro representante da mesma unidade familiar', validFrom: '2015-10-01', validTo: null, categories: '[104]' },
    { code: '35', description: 'Extinção do contrato de trabalho intermitente', validFrom: '2018-01-08', validTo: '2018-06-30', categories: 'Todos, exceto [104]' },
    { code: '36', description: 'Mudança de CPF', validFrom: '2019-01-21', validTo: null, categories: 'Todos' },
    { code: '37', description: 'Remoção, em caso de alteração do órgão declarante', validFrom: '2021-05-10', validTo: null, categories: '[301, 306, 307, 309, 314]' },
    { code: '38', description: 'Aposentadoria, exceto por invalidez', validFrom: '2021-05-10', validTo: null, categories: '[101, 301, 302, 303, 306, 307, 309, 310, 312, 314]' },
    { code: '39', description: 'Aposentadoria de servidor estatutário, por invalidez', validFrom: '2021-05-10', validTo: null, categories: '[301, 306, 309]' },
    { code: '40', description: 'Término de exercício de mandato', validFrom: '2021-05-10', validTo: null, categories: '[301, 302, 303, 306, 307, 309, 310, 312, 314]' },
    { code: '41', description: 'Rescisão do contrato de aprendizagem por desempenho insuficiente ou inadaptação do aprendiz', validFrom: '2021-05-10', validTo: null, categories: '[103]' },
    { code: '42', description: 'Rescisão do contrato de aprendizagem por ausência injustificada do aprendiz à escola que implique perda do ano letivo', validFrom: '2021-05-10', validTo: null, categories: '[103]' },
    { code: '43', description: 'Transferência de empregado de empresa considerada inapta por inexistência de fato', validFrom: '2014-01-01', validTo: null, categories: 'Todos, exceto [104]' },
    { code: '44', description: 'Agrupamento contratual', validFrom: '2014-01-01', validTo: null, categories: 'Todos' },
    { code: '45', description: 'Exclusão de militar das Forças Armadas do serviço ativo, com efeitos financeiros', validFrom: '2014-01-01', validTo: null, categories: '[314]' },
    { code: '46', description: 'Exclusão de militar das Forças Armadas do serviço ativo, sem efeitos financeiros', validFrom: '2014-01-01', validTo: null, categories: '[314]' },
    { code: '47', description: 'Rescisão do contrato de trabalho por encerramento da empresa, de seus estabelecimentos ou supressão de parte de suas atividades', validFrom: '2014-01-01', validTo: null, categories: 'Todos, exceto [104]' },
    { code: '48', description: 'Falecimento do empregador individual sem continuação da atividade', validFrom: '2014-01-01', validTo: null, categories: 'Todos, exceto [104]' },
    { code: '49', description: 'Falecimento do empregador doméstico sem continuação da atividade', validFrom: '2014-01-01', validTo: null, categories: '[104]' },
  ],
};

export const brTerminationMotives = defineStatutoryDataset<TerminationMotivesContent>(br, {
  key: 'people.termination-motives',
  labelKey: 'huvela.pack.br.people.datasets.termination_motives',
  versions: [
    {
      version: 'S-1.3-2026-10-20',
      validFrom: '2014-01-01',
      validTo: null,
      publishedAt: '2026-10-20',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'eSocial, leiautes versão S-1.3 (consolidada até a NT 07/2026 rev. 20/10/2026), Anexo I, Tabelas, Tabela 19 - Motivos de Desligamento; obtido em 2026-11-14', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-07-2026-rev-20-10-2026/tabelas.html#19' },
      ],
      hash: 'sha256:07211a2a273ccb4fa9f20c21e0a59bbcb89cde9bc75e2cbfa848a5cfdc5face8',
      content: CONTENT,
    },
  ],
});
