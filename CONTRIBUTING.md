# Contributing to Huvela

Thank you for helping. You do not need to write code: a clear bug report, or a payroll rule we got
wrong with its legal source, is worth as much as a patch.

## Where to go

| You want to | Do this |
| --- | --- |
| Report a bug | [Bug report](https://github.com/imans-ai/huvela/issues/new?template=bug_report.yml) |
| Correct a labour, payroll or privacy rule | [Country rule](https://github.com/imans-ai/huvela/issues/new?template=country_rule.yml), with the source |
| Suggest a feature | [Feature request](https://github.com/imans-ai/huvela/issues/new?template=feature_request.yml) |
| Ask how something works | [Discussions](https://github.com/imans-ai/huvela/discussions) |
| Report a vulnerability | **Privately**, as [SECURITY.md](SECURITY.md) says |

Write issues in English, Portuguese or Spanish. Code, commits and pull requests are in English.

**Never paste real personal data.** No names, tax IDs, payslips, medical data or screenshots of real
people. Use the fictional demo company to reproduce the problem.

## Reporting a bug well

1. Search [open and closed issues](https://github.com/imans-ai/huvela/issues?q=is%3Aissue) first.
2. Reproduce it on the latest release, with the demo data if you can.
3. One problem per issue. Give the steps, what you expected and what happened.

The interface is under heavy work. Reports about a screen that is confusing, broken on a phone or hard to
use with a keyboard or screen reader are welcome. For general visual polish, check the
[roadmap](ROADMAP.md) first: we may be redoing that screen already.

## What happens to your issue

| Label | Meaning |
| --- | --- |
| `needs-triage` | We have not looked at it yet |
| `needs-info` | We asked you something. With no answer for 30 days we close it; answer later and we reopen |
| `accepted` | We agree, and it is open to anyone |
| `good first issue` | Accepted, small, and explained well enough to start |
| `planned` | We are doing it ourselves |
| `wontfix` | We will not do it, and we say why |

## Sending a pull request

**Open an issue first**, unless the change is small and obvious (a typo, a broken link, a clear one-line
bug). We do not want you to spend a weekend on something we cannot take.

1. Pick an issue labelled `accepted` or `good first issue` and comment that you are on it.
2. Fork, branch, and make one change per pull request. Small ones get reviewed first.
3. Add or change a test for any rule you touch.
4. Fill in the pull request template. For a visible change, add before and after screenshots.
5. Sign the CLA when the bot asks (once; see below).

We aim to give a first answer within a week.

### How your change lands

This repository receives **one commit per release**. We develop in a working repository and publish each
version here, so the history you see is the list of releases. For your pull request that means:

1. We review it here, with you, as usual.
2. When it is approved we apply it to the working repository, with you as the author.
3. We label the pull request `landed` and close it. GitHub shows it as *closed*, not *merged*. That is
   expected.
4. It ships in the next release. The release commit carries your `Co-authored-by` line, so it counts on
   your profile, and the changelog credits you.

Base your branch on `main`. If a release lands while your pull request is open, we handle the rebase.

### The contributor license agreement

You keep the copyright of what you write. The [CLA](CLA.md) gives Imans a licence to use it, including in
the hosted product, and Huvela itself stays under the AGPL. Without it we could not mount the same code in
both places.

- You sign once, by posting a comment on your first pull request. The bot gives you the sentence.
- **Trivial changes need no signature.** A maintainer marks them as `trivial`.
- **If you would rather not sign, that is fine.** Tell us, or leave it: we close an unsigned pull request
  after 14 days. We may then fix the problem ourselves, with our own code and without using yours.

### Using AI tools

You may. You answer for every line: read it, understand it and test it before you send it. We close pull
requests whose author cannot explain them.

## Working on the code

```sh
pnpm install
pnpm dev            # http://127.0.0.1:18780, embedded PostgreSQL, demo data
```

To use the database driver a deployment uses:

```sh
docker compose up -d
export NUXT_DATABASE_URL='postgres://huvela:huvela@127.0.0.1:5437/huvela'
pnpm dev
```

To delete the local data and start again, stop the server and remove `.data/` in `apps/standalone`.

### Checks

CI runs all of these on your pull request. The build and the typecheck need about 12 GB of memory, so it
is fine to leave them to CI and run only the tests of what you changed.

```sh
pnpm --filter @imans/huvela exec vitest run <file>   # the tests of what you changed
pnpm lint
pnpm i18n:check                                      # same keys in pt-br, en and es
pnpm test
pnpm typecheck
pnpm build
```

### Rules of the code

1. **Use the words of the [glossary](GLOSSARY.md)** in code, tests and text.
2. **The server decides.** Identity and Organization come from the session, never from a request body.
   Every table has `organization_id`, and every query filters by it.
3. **One entry point per module.** Other modules import a module's `index.ts` and nothing deeper. Lint
   checks it ([ADR 0010](docs/adr/0010-module-layout.md)).
4. **Rules are pure functions with tests** in the module's `domain/` folder. A new rule starts as a new case.
5. **Country rules go in a country pack** and cite the law. Nothing in the core names a country.
6. **Every text is translated**: add the key to `pt-br`, `en` and `es`.
7. **Comments say why**, in terms a stranger can follow.
8. **Never edit a migration that shipped.** Add one ([how](packages/huvela/drizzle/README.md)).
9. **Do not edit `vendor/`.** The Host, App Kit and App Shell come from other Imans projects. If the
   problem is there, open an issue here and we take it.
10. **[Conventional Commits](https://www.conventionalcommits.org)**: `fix(time-off): ...`, `feat(payroll): ...`.

A decision that is hard to reverse deserves an architecture decision record. See `docs/adr/` for the
format, and propose it in an issue first.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
