/**
 * The `br` Country Pack's Statutory Dataset `org.cbo`: occupations of the Classificação Brasileira
 * de Ocupações (CBO 2002, approved by Portaria MTE nº 397 of 9 October 2002), six-digit code and
 * title as the Ministry of Labour publishes them on cbo.mte.gov.br.
 *
 * **Incomplete.** The CBO has some 2,700 occupations; its downloadable files sit behind a
 * captcha, so this version ships only the occupations confirmed one by one through the official
 * title search on 2026-11-14 (the demo Jobs' occupations and their neighbours). A code outside it
 * is refused, never guessed; the Country packs page marks the version incomplete. Completing it
 * means downloading "Estrutura CBO (CSV)" from the official downloads page by hand and publishing
 * a new version. Not legal advice.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import { br } from '../../pack';
import type { CboContent } from '../domain/cbo';

const CONTENT: CboContent = {
  rows: [
    { code: '121010', title: 'Diretor geral de empresa e organizações (exceto do terceiro setor)' },
    { code: '123105', title: 'Diretor administrativo' },
    { code: '123110', title: 'Diretor administrativo e financeiro' },
    { code: '123305', title: 'Diretor comercial' },
    { code: '142105', title: 'Gerente administrativo' },
    { code: '142210', title: 'Gerente de departamento pessoal' },
    { code: '142335', title: 'Analista de pesquisa de mercado' },
    { code: '212405', title: 'Analista de desenvolvimento de sistemas' },
    { code: '252205', title: 'Auditor (contadores e afins)' },
    { code: '252210', title: 'Contador' },
    { code: '252405', title: 'Analista de recursos humanos' },
    { code: '317120', title: 'Desenvolvedor de aplicativos' },
    { code: '354145', title: 'Vendedor pracista' },
    { code: '354705', title: 'Representante comercial autônomo' },
    { code: '391205', title: 'Inspetor de qualidade' },
    { code: '391210', title: 'Técnico de garantia da qualidade' },
    { code: '410105', title: 'Supervisor administrativo' },
    { code: '411010', title: 'Assistente administrativo' },
    { code: '411030', title: 'Auxiliar de pessoal' },
    { code: '520105', title: 'Supervisor de vendas de serviços' },
    { code: '520110', title: 'Supervisor de vendas de produtos' },
    { code: '730105', title: 'Supervisor de montagem e instalação eletroeletrônica' },
    { code: '782220', title: 'Operador de empilhadeira' },
    { code: '784205', title: 'Alimentador de linha de produção' },
    { code: '911305', title: 'Mecânico de manutenção de máquinas, em geral' },
  ],
};

export const brCbo = defineStatutoryDataset<CboContent>(br, {
  key: 'org.cbo',
  labelKey: 'huvela.pack.br.org.datasets.cbo',
  versions: [
    {
      version: '2026-11-14',
      validFrom: '2002-10-09',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'Ministério do Trabalho e Emprego, Classificação Brasileira de Ocupações, busca por título (ocupações confirmadas uma a uma); obtido em 2026-11-14', url: 'https://cbo.mte.gov.br/cbosite/pages/pesquisas/BuscaPorTitulo.jsf' },
        { title: 'Portaria nº 397, de 9 de outubro de 2002, que aprova a CBO/2002', url: 'https://cbo.mte.gov.br/cbosite/pages/legislacao.jsf' },
      ],
      incomplete: 'huvela.pack.br.org.datasets.cbo_incomplete',
      hash: 'sha256:b57d8431a49c4d8fe20c290786e58df0154034d92ab8977ea00ac9cae8f8865c',
      content: CONTENT,
    },
  ],
});
