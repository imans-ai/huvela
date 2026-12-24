<div align="center">

<a href="https://huvela.dev"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/huvela-dark.svg">
  <img src="docs/assets/huvela-light.svg" alt="Huvela" width="280">
</picture></a>

**Sistema open source de RH e departamento pessoal.**<br>
Da abertura da vaga ao último holerite, em um só sistema, no seu servidor.

[Site](https://huvela.dev) · [Demonstração](https://demo.huvela.dev) · [Instalação](docs/guides/self-hosting.md) · [Roadmap](ROADMAP.md) · [Como contribuir](CONTRIBUTING.md) · [English](README.md)

</div>

![Huvela: a estrutura de uma empresa fictícia, na data escolhida](docs/assets/screenshot-structure.png)

> [!IMPORTANT]
> **Esta é uma versão inicial e ainda tem bastante trabalho pela frente.** O modelo de dados e as
> regras estão mais avançados que a interface: muitas telas ainda estão cruas, algumas não estão
> prontas, e é em navegação, acabamento visual, acessibilidade e celular que estamos trabalhando agora.
> Teste, explore a demonstração e conte o que está errado. Ainda não rode uma folha de verdade nele.

## O que ele cobre

| Área | O que dá para fazer |
| --- | --- |
| **Pessoas e estrutura** | Prontuário, empresas e filiais, unidades, cargos e posições, movimentações, organograma, importação de planilhas |
| **Jornada e ausências** | Férias e afastamentos, saldos, ponto, escalas, banco de horas, fechamento |
| **Remuneração e benefícios** | Salários e itens recorrentes, benefícios, preparação da folha para o seu contador ou sistema, holerites, prazos legais |
| **Recrutamento e jornadas** | Vagas, candidatos, avaliações, propostas, admissão, desligamento, equipamentos e acessos |
| **Desenvolvimento** | Metas, avaliação de desempenho, competências, treinamentos, carreira e sucessão |
| **Saúde e segurança** | Exposição a riscos, treinamentos obrigatórios, exames, EPI, ocorrências, avaliação psicossocial |
| **Experiência** | Portal do colaborador, central de serviços, comunicados, pesquisa de clima, reconhecimento |
| **Indicadores** | Painéis de RH, diretoria e gestores, explorador e números oficiais |

## Como rodar

Você precisa do [Node.js](https://nodejs.org) 22 ou mais novo e do [pnpm](https://pnpm.io) 10. Não é
preciso instalar banco de dados para testar.

```sh
git clone https://github.com/imans-ai/huvela.git
cd huvela
pnpm install
pnpm dev
```

Abra <http://127.0.0.1:18780> e entre com uma das contas que aparecem no terminal. No primeiro acesso o
Huvela carrega o **Grupo Taruvel**, um grupo de empresas fictício, para você ver tudo funcionando.

## O que saber antes de usar

- **A interface está em construção.** É onde está a maior parte do nosso esforço hoje.
- **O Huvela prepara a folha, não a calcula.** Ele reúne e confere os dados, entrega e importa o
  resultado. Não envia nada ao eSocial nem a outro órgão.
- **Não é orientação jurídica.** As regras brasileiras citam a fonte e apontam o que ainda precisa da
  revisão de um especialista. Confirme com o seu.

Veja também as [limitações conhecidas](docs/guides/known-limitations.md) (em inglês).

## Contribuir

Issues são muito bem-vindas, **também em português**, principalmente de quem trabalha com RH, DP ou
direito do trabalho: [abra uma issue](https://github.com/imans-ai/huvela/issues/new/choose). O código, os
commits e os pull requests são em inglês. Leia o [CONTRIBUTING](CONTRIBUTING.md) antes de enviar código.

## Licença

[AGPL-3.0-only](LICENSE). O Huvela é feito pela [Imans](https://imans.ai), que também o oferece
hospedado, com agentes de IA e integrações.
