# 1000 — Platform libraries an Imans OSS App may use, and where Huvela imports them

Status: accepted, 2026-11-15

## Context

The rule was that `packages/huvela` may import only `@imans/app-kit` and the App Shell, but the lint only denied a few Host and driver packages, so any other package could slip in. Several pages need more than lists and forms: the org chart is a graph, the approval stage track and the Person Record history are lanes on a time axis, Home cards and workforce pages draw charts, and planning pages reorder things by dragging. The App Shell has none of these components yet. An explicit list of the third-party libraries an app may use beyond the App Kit and the App Shell was needed.

The App Shell and the App Kit are a base that grows with the apps: an app may use a small set of platform libraries now, write generic components on them, and hand those components back to the App Shell.

## Decision

**The platform libraries.** An Imans OSS App may use, besides the App Kit and the App Shell:

- Vue and Nuxt, with Nuxt's virtual modules (`vue`, `nuxt`, `#imports`, `#app`, `#components`);
- Nuxt UI (`@nuxt/ui`, `^4.12`), including `UChart`, which 4.12 builds on TanStack Charts;
- VueUse (`@vueuse/core`, with `@vueuse/nuxt` installed by the App Shell), in the range the App Shell uses, so one copy serves the layer and the App Shell;
- `zod` and `@internationalized/date` (one copy shared with Nuxt UI);
- for visual primitives only: Vue Flow (`@vue-flow/*`, the core package `@vue-flow/core` until a primitive needs an add-on), `@dagrejs/dagre` for graph layout, `@tanstack/charts` (the peer `UChart` needs) and `vue-draggable-plus` for sortable lists and boards.

**Where Huvela imports them.** The boundary lint (`scripts/eslint/huvela-layout.mjs`, rule `huvela/boundaries`) holds client code (`packages/huvela/app/**`) to an allowlist and refuses everything else with a message that points here:

- `CLIENT_PACKAGES`, allowed in any client file: `@imans/app-kit`, `@imans/shell`, `vue`, `nuxt`, `#imports`, `#app`, `#components`, `@nuxt/ui`, `@vueuse/core`, `zod`, `@internationalized/date`.
- `VISUAL_PACKAGES`, allowed only under `app/kernel/visual/`: `@vue-flow/*`, `@dagrejs/dagre`, `@tanstack/charts`, `vue-draggable-plus`.

Server code keeps its own rules (pure code imports only `zod`; the whole layer is denied the Host, its auth library and database drivers). The lists are exported by the lint module, and `packages/huvela/test/lint/layout-rules.test.ts` checks that this ADR names every entry.

**`app/kernel/visual` is a client-only kernel module**, a kind ADR 0010 does not describe: it has `app/kernel/visual/index.ts` and its locale file, and no server folder, composition file or Manifest fragment (`app/kernel/screens` is the same kind). It holds generic visual primitives (a graph canvas, an "as of" scrubber, a lane timeline, a stage track, a chart frame and the like). A primitive holds no Huvela domain words and takes its copy as props. Pages and areas use the primitives through the module's entry point; they never import the libraries above themselves. Once two pages use a primitive, it is proposed to the App Shell's repository, and Huvela moves to the App Shell's component when it ships.

**Charts.** `UChart` is the one chart component, used only through the visual module's chart frame, which applies the Dataviz rules of the App Shell's design rules. What `UChart` cannot draw is written in-house in HTML or SVG; no second chart library is added.

**Adding a library** is an amendment to this ADR (a dated section) together with the lint lists, the package declaration and, when the App Shell or the Host also depends on it, the matching catalog change in the Host repository first.

**Still open:** a decimal library. The kernel's exact arithmetic (`server/kernel/quantities`) needs none today.

## Alternatives considered

- **Wait for the App Shell to ship these components.** The pages that need them come first; the components are better designed against two real pages and handed back than designed in the abstract.
- **Let any client file import the libraries.** Each page would wrap Vue Flow or the chart library its own way, and moving to an App Shell component later would touch every page.
- **A deny list of unwanted packages**, as before. It cannot keep a new dependency out: nobody lists a package before it arrives.
- **Unovis or another chart library beside `UChart`.** Two chart stacks with two ways of applying the Dataviz tokens; `UChart` comes with Nuxt UI and follows its theme.

## Consequences

- `packages/huvela` declares `@tanstack/charts`, `@vueuse/core`, `@vueuse/nuxt`, `@vue-flow/core`, `@dagrejs/dagre` and `vue-draggable-plus`; the workspace catalog has `@nuxt/ui` `^4.12`. The catalog in the Host's repository follows with the same bump.
- The project's contributor rules name the platform libraries through this ADR.
- The request for an explicit list is resolved for UI libraries and stays open for a decimal library.
- `packages/huvela/app/kernel/screens/README.md` ("When a page deserves more than a list and a form") holds the rules for the pages that use the primitives.
