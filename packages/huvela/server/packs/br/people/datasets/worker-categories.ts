/**
 * The `br` Country Pack's Statutory Dataset `people.worker-categories`.
 *
 * eSocial Tabela 01, Categorias de Trabalhadores, with the categories each admission event accepts
 * (REGRA_COMPATIB_CATEG_EVENTO: S-2200 for workers with an employment or statutory bond, S-2300
 * for the others).
 *
 * Taken from the official layout pages of the eSocial (gov.br) on 2026-11-14; codes, descriptions
 * and dates exactly as published, never typed from memory. A later layout revision is a new
 * version, never an edit of this one. Not legal advice.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import { br } from '../../pack';
import type { WorkerCategoriesContent } from '../domain/tables';

const CONTENT: WorkerCategoriesContent = {
  table: '01',
  rows: [
    { code: '101', group: 'Empregado e Trabalhador Temporário', description: 'Empregado - Geral, inclusive o empregado público da administração direta ou indireta contratado pela CLT', validFrom: '2014-01-01', validTo: null },
    { code: '102', group: 'Empregado e Trabalhador Temporário', description: 'Empregado - Trabalhador rural por pequeno prazo da Lei 11.718/2008', validFrom: '2014-01-01', validTo: null },
    { code: '103', group: 'Empregado e Trabalhador Temporário', description: 'Empregado - Aprendiz', validFrom: '2014-01-01', validTo: null },
    { code: '104', group: 'Empregado e Trabalhador Temporário', description: 'Empregado - Doméstico', validFrom: '2014-01-01', validTo: null },
    { code: '105', group: 'Empregado e Trabalhador Temporário', description: 'Empregado - Contrato a termo firmado nos termos da Lei 9.601/1998', validFrom: '2014-01-01', validTo: null },
    { code: '106', group: 'Empregado e Trabalhador Temporário', description: 'Trabalhador temporário - Contrato nos termos da Lei 6.019/1974', validFrom: '2014-01-01', validTo: null },
    { code: '107', group: 'Empregado e Trabalhador Temporário', description: 'Empregado - Contrato de trabalho Verde e Amarelo - sem acordo para antecipação mensal da multa rescisória do FGTS', validFrom: '2020-01-01', validTo: '2022-12-31' },
    { code: '108', group: 'Empregado e Trabalhador Temporário', description: 'Empregado - Contrato de trabalho Verde e Amarelo - com acordo para antecipação mensal da multa rescisória do FGTS', validFrom: '2020-01-01', validTo: '2022-12-31' },
    { code: '111', group: 'Empregado e Trabalhador Temporário', description: 'Empregado - Contrato de trabalho intermitente', validFrom: '2014-01-01', validTo: null },
    { code: '201', group: 'Avulso', description: 'Trabalhador avulso portuário', validFrom: '2014-01-01', validTo: null },
    { code: '202', group: 'Avulso', description: 'Trabalhador avulso não portuário', validFrom: '2014-01-01', validTo: null },
    { code: '301', group: 'Agente Público', description: 'Servidor público titular de cargo efetivo, magistrado, ministro de Tribunal de Contas, conselheiro de Tribunal de Contas e membro do Ministério Público', validFrom: '2014-01-01', validTo: null },
    { code: '302', group: 'Agente Público', description: 'Servidor público ocupante de cargo exclusivo em comissão', validFrom: '2014-01-01', validTo: null },
    { code: '303', group: 'Agente Público', description: 'Exercente de mandato eletivo', validFrom: '2014-01-01', validTo: null },
    { code: '304', group: 'Agente Público', description: 'Servidor público exercente de mandato eletivo, inclusive com exercício de cargo em comissão', validFrom: '2014-01-01', validTo: null },
    { code: '305', group: 'Agente Público', description: 'Servidor público indicado para conselho ou órgão deliberativo, na condição de representante do governo, órgão ou entidade da administração pública', validFrom: '2014-01-01', validTo: null },
    { code: '306', group: 'Agente Público', description: 'Servidor público contratado por tempo determinado, sujeito a regime administrativo especial definido em lei própria', validFrom: '2014-01-01', validTo: null },
    { code: '307', group: 'Agente Público', description: 'Militar dos Estados e Distrito Federal', validFrom: '2014-01-01', validTo: null },
    { code: '308', group: 'Agente Público', description: 'Conscrito', validFrom: '2014-01-01', validTo: '2023-04-25' },
    { code: '309', group: 'Agente Público', description: 'Agente público - Outros', validFrom: '2014-01-01', validTo: null },
    { code: '310', group: 'Agente Público', description: 'Servidor público eventual', validFrom: '2014-01-01', validTo: null },
    { code: '311', group: 'Agente Público', description: 'Ministros, juízes, procuradores, promotores ou oficiais de justiça à disposição da Justiça Eleitoral', validFrom: '2014-01-01', validTo: null },
    { code: '312', group: 'Agente Público', description: 'Auxiliar local', validFrom: '2014-01-01', validTo: null },
    { code: '313', group: 'Agente Público', description: 'Servidor público exercente de atividade de instrutoria, curso ou concurso, convocado para pareceres técnicos, depoimentos, aditância no exterior ou demais atividades vinculadas ao regime próprio', validFrom: '2014-01-01', validTo: null },
    { code: '314', group: 'Agente Público', description: 'Militar das Forças Armadas', validFrom: '2014-01-01', validTo: null },
    { code: '401', group: 'Cessão', description: 'Dirigente sindical - Informação prestada pelo sindicato', validFrom: '2014-01-01', validTo: null },
    { code: '410', group: 'Cessão', description: 'Trabalhador cedido/exercício em outro órgão/juiz auxiliar - Informação prestada pelo cessionário/destino', validFrom: '2014-01-01', validTo: null },
    { code: '501', group: 'Segurado Especial', description: 'Dirigente sindical - Segurado especial', validFrom: '2014-01-01', validTo: null },
    { code: '701', group: 'Contribuinte Individual', description: 'Contribuinte individual - Autônomo em geral, exceto se enquadrado em uma das demais categorias de contribuinte individual', validFrom: '2014-01-01', validTo: null },
    { code: '711', group: 'Contribuinte Individual', description: 'Contribuinte individual - Transportador autônomo de passageiros', validFrom: '2014-01-01', validTo: null },
    { code: '712', group: 'Contribuinte Individual', description: 'Contribuinte individual - Transportador autônomo de carga', validFrom: '2014-01-01', validTo: null },
    { code: '721', group: 'Contribuinte Individual', description: 'Contribuinte individual - Diretor não empregado, com FGTS', validFrom: '2014-01-01', validTo: null },
    { code: '722', group: 'Contribuinte Individual', description: 'Contribuinte individual - Diretor não empregado, sem FGTS', validFrom: '2014-01-01', validTo: null },
    { code: '723', group: 'Contribuinte Individual', description: 'Contribuinte individual - Empresário, sócio e membro de conselho de administração ou fiscal', validFrom: '2014-01-01', validTo: null },
    { code: '731', group: 'Contribuinte Individual', description: 'Contribuinte individual - Cooperado que presta serviços por intermédio de cooperativa de trabalho', validFrom: '2014-01-01', validTo: null },
    { code: '734', group: 'Contribuinte Individual', description: 'Contribuinte individual - Transportador cooperado que presta serviços por intermédio de cooperativa de trabalho', validFrom: '2014-01-01', validTo: null },
    { code: '738', group: 'Contribuinte Individual', description: 'Contribuinte individual - Cooperado filiado a cooperativa de produção', validFrom: '2014-01-01', validTo: null },
    { code: '741', group: 'Contribuinte Individual', description: 'Contribuinte individual - Microempreendedor individual', validFrom: '2014-01-01', validTo: null },
    { code: '751', group: 'Contribuinte Individual', description: 'Contribuinte individual - Magistrado classista temporário da Justiça do Trabalho ou da Justiça Eleitoral que seja aposentado de qualquer regime previdenciário', validFrom: '2014-01-01', validTo: null },
    { code: '761', group: 'Contribuinte Individual', description: 'Contribuinte individual - Associado eleito para direção de cooperativa, associação ou entidade de classe de qualquer natureza ou finalidade, bem como o síndico ou administrador eleito para exercer atividade de direção condominial, desde que recebam remuneração', validFrom: '2014-01-01', validTo: null },
    { code: '771', group: 'Contribuinte Individual', description: 'Contribuinte individual - Membro de conselho tutelar, nos termos da Lei 8.069/1990', validFrom: '2014-01-01', validTo: null },
    { code: '781', group: 'Contribuinte Individual', description: 'Ministro de confissão religiosa ou membro de vida consagrada, de congregação ou de ordem religiosa', validFrom: '2014-01-01', validTo: null },
    { code: '901', group: 'Bolsista', description: 'Estagiário', validFrom: '2014-01-01', validTo: null },
    { code: '902', group: 'Bolsista', description: 'Médico residente, residente em área profissional de saúde ou médico em curso de formação', validFrom: '2014-01-01', validTo: null },
    { code: '903', group: 'Bolsista', description: 'Bolsista', validFrom: '2014-01-01', validTo: null },
    { code: '904', group: 'Bolsista', description: 'Participante de curso de formação, como etapa de concurso público, sem vínculo de emprego/estatutário', validFrom: '2014-01-01', validTo: null },
    { code: '906', group: 'Bolsista', description: 'Beneficiário do Programa Nacional de Prestação de Serviço Civil Voluntário', validFrom: '2022-01-28', validTo: null },
  ],
  admissionEvents: {
    'S-2200': ['101', '102', '103', '104', '105', '106', '107', '108', '111', '301', '302', '303', '306', '307', '309', '310', '312', '314'],
    'S-2300': ['201', '202', '304', '305', '308', '311', '313', '401', '410', '501', '701', '711', '712', '721', '722', '723', '731', '734', '738', '741', '751', '761', '771', '781', '901', '902', '903', '904', '906'],
  },
};

export const brWorkerCategories = defineStatutoryDataset<WorkerCategoriesContent>(br, {
  key: 'people.worker-categories',
  labelKey: 'huvela.pack.br.people.datasets.worker_categories',
  versions: [
    {
      version: 'S-1.3-2026-10-20',
      validFrom: '2014-01-01',
      validTo: null,
      publishedAt: '2026-10-20',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'eSocial, leiautes versão S-1.3 (consolidada até a NT 07/2026 rev. 20/10/2026), Anexo I, Tabelas, Tabela 01 - Categorias de Trabalhadores; obtido em 2026-11-14', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-07-2026-rev-20-10-2026/tabelas.html#01' },
        { title: 'eSocial, leiautes versão S-1.3 (consolidada até a NT 07/2026 rev. 20/10/2026), Regras de validação, REGRA_COMPATIB_CATEG_EVENTO (categorias de S-2200 e de S-2300); obtido em 2026-11-14', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-07-2026-rev-20-10-2026/regras.html' },
      ],
      hash: 'sha256:e473c299fdfe5c8e9f7d2241e66f736b97b2af568a6b22162a6612c6eb4a543d',
      content: CONTENT,
    },
  ],
});
