<div align="center">

<a href="https://huvela.dev"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/huvela-dark.svg">
  <img src="docs/assets/huvela-light.svg" alt="Huvela" width="280">
</picture></a>

**Open-source HR and payroll administration.**<br>
From the job opening to the last payslip, in one self-hosted app.

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-f53240)](LICENSE)
[![CI](https://github.com/imans-ai/huvela/actions/workflows/ci.yml/badge.svg)](https://github.com/imans-ai/huvela/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/imans-ai/huvela?color=f53240)](https://github.com/imans-ai/huvela/releases)
[![Status: early release](https://img.shields.io/badge/status-early%20release-orange)](#project-status)

[Website](https://huvela.dev) · [Live demo](https://demo.huvela.dev) · [Self-hosting](docs/guides/self-hosting.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Português](README.pt-BR.md)

</div>

![Huvela: the structure of a fictional company, on a chosen date](docs/assets/screenshot-structure.png)

> [!IMPORTANT]
> **This is an early release, and it still needs a lot of work.** The domain model, the rules and the
> data layer are ahead of the interface: many screens are rough, some are not finished, and
> navigation, visual polish, accessibility and mobile layouts are what we are working on right now.
> Try it, explore the demo and tell us what is wrong. Do not run a real payroll on it yet.
> See [Project status](#project-status).

## Why Huvela

HR data usually lives in five systems and a folder of spreadsheets, and the rules that matter (who may
see a salary, which contract was in force on a date, why a payslip changed) live in someone's head.
Huvela puts the whole employment lifecycle on one record, and treats those rules as part of the product.

- **History is never overwritten.** Every fact about a person has dates. A correction and a change are
  different operations, and you can ask what was true on any day.
- **Access follows the data, not the page.** Pay, health, identity and performance data are separate
  classes, each with its own grants. Sensitive reads are logged.
- **Country rules are packs.** Brazil ships first. A generic pack covers other countries, and the core
  contains no country's law.
- **Anonymous means anonymous.** Climate surveys enforce minimum groups and suppress results that
  would identify someone.
- **Yours to run.** One Node.js process and one PostgreSQL database. No telemetry.

## What it covers

| Area | What you can do |
| --- | --- |
| **People and structure** | Personnel records, legal entities, units, jobs and positions, movements, org chart, directory, spreadsheet import |
| **Time and leave** | Vacation and leave, balances, time clock, work schedules, hour bank, time sheet closing |
| **Pay and benefits** | Salaries and recurring items, benefits, payroll runs prepared for your payroll provider, statements, statutory deadlines |
| **Hiring and journeys** | Requisitions, candidates, scorecards, offers, onboarding, offboarding, equipment and access |
| **Development** | Goals, performance reviews, competencies, learning, career and succession |
| **Safety and health** | Exposure, required training, exams, protective equipment, incidents, psychosocial assessment |
| **Employee experience** | Self-service portal, service desk, announcements, climate surveys, recognition |
| **Insight** | HR, executive and manager boards, explorer, saved views, official figures |

The interface is available in Portuguese (Brazil), English and Spanish.

<table>
<tr>
<td width="50%"><img src="docs/assets/screenshot-people.png" alt="The people list"></td>
<td width="50%"><img src="docs/assets/screenshot-payroll.png" alt="Payroll runs"></td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/screenshot-org-chart.png" alt="The org chart"></td>
<td width="50%"><img src="docs/assets/screenshot-time-off.png" alt="Time off"></td>
</tr>
</table>

## Quick start

You need [Node.js](https://nodejs.org) 22 or newer and [pnpm](https://pnpm.io) 10. No database to
install: development uses an embedded PostgreSQL.

```sh
git clone https://github.com/imans-ai/huvela.git
cd huvela
pnpm install
pnpm dev
```

Open <http://127.0.0.1:18780> and sign in with one of the development accounts printed in the terminal.
The first time you open Huvela it loads **Grupo Taruvel**, a fictional group of companies with a full
story from hiring to exit, so every screen has something to show.

To run it on a server, with Docker or without, read [Self-hosting](docs/guides/self-hosting.md).

## Project status

Huvela is at **0.1**: public so that you can read it, run it and shape it. Releases may change data
structures and settings, and we say so in the [changelog](CHANGELOG.md).

- **Interface: work in progress.** This is where most of our effort is going. Expect inconsistent
  screens, missing states and pages marked as not available yet.
- **Payroll is prepared, not calculated for you.** Huvela gathers and checks the inputs, hands them
  over and imports the results. It does not transmit filings to any authority.
- **Not legal advice.** The Brazil pack cites its sources and lists the points that still need a
  specialist's review. Confirm them with yours.

[Known limitations](docs/guides/known-limitations.md) has the full list, including the ones that matter
for security. [Roadmap](ROADMAP.md) says what comes next.

## How it is built

Vue 3, Nuxt 4, TypeScript, Nuxt UI, Drizzle ORM and PostgreSQL.

| Path | What it holds |
| --- | --- |
| `packages/huvela` | The app: a Nuxt layer with pages, server, database schema and tests |
| `packages/huvela/server/kernel` | What every area shares: access, audit, effective dating, approvals, documents, privacy, analytics |
| `packages/huvela/server/areas` | One folder per area of HR, each behind one entry point |
| `packages/huvela/server/packs` | Country packs: `br` and `generic` |
| `apps/standalone` | The standalone product, which mounts the layer on a Host |
| `vendor` | The Imans Host, App Kit and App Shell, as pinned packages |
| `docs/adr` | Architecture decisions, with the alternatives we rejected |

Start with the [glossary](GLOSSARY.md), which defines the words used in the code, and the
[foundation guide](docs/foundation.md).

## Contributing

Issues are very welcome, above all from people who work in HR, payroll or labour law. Read
[CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request: it is short, and it explains how
changes reach this repository.

- **Found a bug or have an idea?** [Open an issue](https://github.com/imans-ai/huvela/issues/new/choose).
- **Have a question?** Ask in [Discussions](https://github.com/imans-ai/huvela/discussions).
- **Found a vulnerability?** Report it privately: [SECURITY.md](SECURITY.md).

## License

Huvela is licensed under [AGPL-3.0-only](LICENSE). You can use it in your company, study it and change
it. If you offer a modified version to others over a network, you must publish your changes. Packages in
`vendor/` carry their own licenses.

Huvela is made by [Imans](https://imans.ai), which also offers it hosted, with AI agents and
integrations. The Huvela name and logo are trademarks of Imans and are not covered by the code's license.
