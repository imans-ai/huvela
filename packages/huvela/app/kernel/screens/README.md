# Client conventions

How every Huvela screen is written. The working examples are Home (`app/pages/huvela/index.vue`
and `app/kernel/nav/`), the For me, My team and Settings landing pages, and this folder. Read the
App Shell's page contract first (`node_modules/@imans/shell/README.md`; the design rules are
`DESIGN.md` and `docs/pages/` in the App Shell's repository). CI enforces them through `@imans/eslint-plugin-design`.

## Where code goes

- **A page** (`app/pages/huvela/...`) is thin. It declares `definePageMeta({ layout: 'shell',
  breadcrumb, permission })` (plus `section` under a drill-down section), renders `ImansPage` as its
  first element, calls one composable of the module it shows, and renders App Shell components.
  It imports only client entry points: this folder (`app/kernel/screens`) and the module's.
- **A module's client entry** (`app/kernel/<module>/index.ts`, `app/areas/<area>/index.ts`)
  exports named composables (`useHomeCards()`, `useMyRequests()`), its components and, for the
  app to collect, what `ClientEntry` lists (Home cards today). Files under it are imported only
  through the entry. Client code never imports `server/`: the entry declares the response types
  it reads, mirroring its routes.
- **Pure logic** (mapping, sorting, joining) goes in a `.ts` file with no Nuxt or Vue runtime
  import, tested by Vitest under `test/client/`. Screens have no component tests.

## Reading: `useHuvelaQuery` and `HuvelaRegion`

```ts
// app/areas/time-off/index.ts
export function useMyRequests() {
  return useHuvelaQuery<{ items: RequestRow[] }, RequestRow[]>('/api/huvela/ui/time-off/my-requests', {
    select: response => response.items,
    isEmpty: items => items.length === 0,
  });
}
```

```vue
<HuvelaRegion :query="requests" :empty="{ icon: 'i-lucide-plane', title: t('…'), description: t('…') }">
  <template #default="{ data: rows }">…</template>
</HuvelaRegion>
```

`HuvelaRegion` renders every state, so a page cannot ship only the happy path:

| State | When | Shown |
| --- | --- | --- |
| `loading` | the request is in flight | skeleton rows (or `#skeleton`) |
| `empty` | `isEmpty(data)` | the page's `empty` copy: what will appear and how to add it |
| `error` | any other failure | the translated message and a retry; an internal error shows its correlation id |
| `not-found` | 404 (`not_found`) | the page's `notFound` copy, or the shell's |
| `no-access` | 403 (`no_permission`, `no_access`) | "You do not have access to this" |
| `ready` | data | the default slot |

The route wrapper's error body carries the copy key (`huvela.errors.<code>`), so a page never
writes an error message of its own. `no-results` (filters matched nothing) is the list's own
status: compute it in the page from the filters and the data.

## "Nothing here for you"

The Host filters navigation by Permission only. A user who holds a section's Permission but has
nothing in it (a viewer who manages nobody opens My team; a section none of whose rows applies)
sees `HuvelaNothingForYou`, with copy that says why the page is empty and what would make something
appear. It is not an error and not the no-access state. Landing pages get it from
`HuvelaSectionLanding`; a lens page shows it when its lens query says the viewer has nothing
(no reports today), instead of an empty list.

## Changing: `useHuvelaCommand` and forms

```ts
const save = useHuvelaCommand<RenameInput, NoteView>('PATCH', () => `/api/huvela/ui/example/notes/${id}`);
const saved = await save.run(state, { expectedVersion: note.version });
if (!saved) return; // save.message is translated; save.fields names refused inputs
```

A form is an `ImansFormSlideover` (a modal is only ever a yes/no) with a `UForm` validated on the
client by a zod schema of the same shape as the route's. On submit it calls `run`; on failure it
shows `message` in an `ImansFormError` and marks `fields`. Send `expectedVersion` for an edit of a
versioned record (a conflict says "someone else changed this record") and an `idempotencyKey`
(one per opened form) for a creating command.

The working example is `app/kernel/structure/LegalEntityForm.vue` (with its siblings
`EstablishmentForm.vue` and `WorkLocationForm.vue`): `useImansForm` for state, schema and dirty
tracking, two `useHuvelaCommand`s (create with an idempotency key, edit with the version it was
opened on), the form reset each time the slideover opens, and `showFailure` (`failure.ts`) putting
a refusal on the fields it names or in the `ImansFormError` strip. A picker that hides itself while
there is one choice is `StructurePicker` in the same folder.

## Lists

A list of records is a table (`UTable`) on a specialist page and a list of large rows on a For me
page, which must work on a phone: no tables, actions at least `min-h-16` tall, one column under
`@3xl`. A landing page is `HuvelaSectionLanding`. Use container variants (`@3xl:`), never `sm:` or
`xl:`, because the page's width is not the viewport's.

### The list grammar

Every list page of records has the same parts, so a user who learnt one list knows them all:

- **Toolbar.** `ImansToolbar` with `v-model:search` (synced to `?q=`), the Filters button with
  `:filter-count`, and the page's primary action.
- **Filters.** An `ImansFilterSlideover`: `ImansMultiSelect` for codes and states,
  `ImansTreeMultiSelect` for units, `ImansDateRangePicker` (`clearable`) for a period, `USwitch`
  for an on/off. Its Clear restores the defaults. Never an always-open filter card, an "Apply"
  button on the page, or a text field for a date.
- **States and footer.** The list inside `HuvelaRegion`; `ImansNoResults` (with "Clear filters")
  when the search or the filters match nothing; `ImansListFooter` in `ImansPage`'s `#footer` with
  the count and paging. `ImansBulkActionBar` replaces the footer while rows are ticked, where a
  page has a bulk action.
- **Rows.** A row click opens the record: its page where one exists, otherwise a slideover.
  Lifecycle actions go in a row menu (`UDropdownMenu` on an `ImansIconButton` whose label names the
  row), each confirmed through `useImansConfirm` with the record's name in the copy.
- **Phone.** The table through `HuvelaTable`; the slideovers take the full width.

The state is one call:

```ts
const list = useHuvelaListState({
  filters: { state: { kind: 'values' }, actor: { kind: 'values', param: 'by' }, period: { kind: 'period' } },
  defaults: { state: ['open'] },
});
const rows = useHuvelaList<ListPage<RequestRow>>('/api/huvela/ui/governance/requests', list);
```

`list` gives `q`, `filters` (for `v-model:filters`), `defaults` (the slideover's `empty-filters`),
`filterCount`, `narrowed`, `page`, `pageSize`, `pageSizes`, `clear()` and `query`, all synced to the
URL, so a filtered list is a link. Values equal to their default stay out of the URL. The read gets
`q`, each filter by its key (a comma list for `values`, a period as `from` and `to`, inclusive),
`page` and `pageSize`, and answers a `ListPage` (`{ items, total, page, pageSize }`); on the
server, `listParams`, `listOf`, `periodParams` and `pageOf` of the `http` kernel shape it. The region
is `empty` when the list holds its defaults and has no rows (clearing would bring the same defaults
back); after a search or a filter changed by the viewer, no rows is `ready` with no items, for
`ImansNoResults`. Paging is by page number, because the footer jumps to a page.

### Tables on a phone

A table never hides columns behind a sideways scroll. On a specialist page use `HuvelaTable`
(`./HuvelaTable.vue`) instead of a bare `UTable`: it renders the `UTable` from `@3xl` and, below it, one
block per record drawn by the page's `#card="{ row }"` slot. Pass it `:data`, `:columns` and `:caption`
as to `UTable` and keep the `#<column>-cell` slots; the card slot shows the same facts as the table's
columns (name first, the rest as short labelled lines, actions at the end, tap targets of the default
size). The people list does the same with its own markup because its narrow rows are links. A code or
an id is never the main text of a row or a card; where an administrator needs it, show it as a
secondary line marked with its name ("Code: office_days").

## Copy

- Every string goes through `t()`. Keys are `huvela.<module>.<screen|entity|enum>.<key>`, in the
  module's own file `i18n/locales/<locale>/<module>.json`, in `pt-br`, `en` and `es` (parity is
  checked in CI). In `en` and `es`, Brazilian statutory terms keep the Portuguese in parentheses.
- Components take translated strings (`:title="t('…')"`), never keys.
- A nav row's label is its `labelKey`; its optional one-line description on a landing page is the
  copy at `<labelKey>_description`.

## When a page deserves more than a list and a form

**The bar.** A plain list or table is right for finding and editing records. A page where the user
places, plans, compares, reorders or approves something, or that answers "where does this sit",
"who else is affected", "what changes if I do this" or "what state is this process in", gets a
picture and a real interaction: a graph, a timeline, a board, a chart.

**The rules.**

- **Use a primitive from `app/kernel/visual` before writing a new one.** The libraries behind them
  (Vue Flow, dagre, TanStack Charts, vue-draggable-plus) are imported only there (ADR 1000; the
  boundary lint refuses them elsewhere). A new primitive is generic: no domain words, copy as props.
  Nuxt UI and VueUse may be used anywhere on the client.
- **Direct manipulation never writes by itself.** A drag, a drop or a click opens or fills the form,
  or shows the consequence. The command behind the form still validates, versions and audits, so
  effective dating, approvals and Period Impacts stay intact.
- **Show the consequence before the commit**: who else moves, which periods reopen, which approvals
  start, before the user confirms.
- **A date read "as of" is a control, not a field.** The picture redraws as the date moves; the
  page says which date it shows.
- **Every picture has a list or table twin** with the same facts, reachable from the page, for the
  keyboard, screen readers and export.
- **The phone is designed, not shrunk.** Decide what the page does at 390 px (often the twin, or one
  lane at a time) instead of scaling the desktop picture down.
- **Keep to the area's "no" list**: what the area decided not to show or do stays out of the
  picture, however easy the library makes it.
- **Hidden is a state, not a gap.** Visibility is decided on the server; a restricted person or a
  suppressed value is drawn as a placeholder with its reason, never left out.
- **Colour never carries meaning alone** (add a label, an icon or a pattern), and reduced motion is
  honoured: no animated layout or panning when the user asks for less motion.

**The primitives so far.**

- `GraphCanvas`: a node-and-edge canvas that is mostly read. The page gives `nodes`, solid and
  dashed `edges`, and a `#node` slot; the canvas lays them out, pans, zooms, folds branches into a
  "+n" badge that asks the page for children (`expand`), focuses a node with its path to the root,
  walks with the arrow keys and offers the list twin in a `#list` slot behind a toggle. With
  `draggable`, dropping one node on another emits `drop` and the node snaps back: the page opens
  its form. Under `@3xl` the page shows the twin or a focus card instead of the canvas.
- `AsOfScrubber`: the control for a Reading Date. A calendar and a slider with a tick wherever the
  data changes, `PageUp` and `PageDown` between ticks, `t` for today. It emits a date; the page
  reads again and keeps the last picture on screen while the next one loads.

**Charts.** `UChart` is used only through the `ChartFrame` primitive, which applies the App Shell's
Dataviz rules: one y-axis (two measures are two charts), a tooltip, an info popover saying what is
measured, the period and what is left out, a data-table twin, and the empty, loading and error
states. An app's own projections use a neutral dashed style. What `UChart` cannot draw is written
in HTML or SVG here, never with a second chart library.

**Definition of done for a page:** a keyboard path through every interaction, the list twin, phone
behaviour, reduced motion, the three locales, demo data that makes the picture mean something,
and desktop and phone (390 px) screenshots in the pull request.

## Home cards

A module adds a card to Home in two halves under one id `<module>.<card>`:

```ts
// server/composition/tasks.ts — who sees it and what it shows (server/kernel/nav)
registerHomeCard(defineHomeCard({ id: 'tasks.mine', permission: 'huvela.self.use', visible, data }));

// app/kernel/tasks/index.ts — how it looks (this folder)
export const homeCards = [defineHomeCard({ id: 'tasks.mine', component: MyTasksCard })];
```

The component receives the server's `data` prop and renders one `UCard` with an
`ImansSectionHeader`; controls inside a card are `size="sm"`. Home is one request: keep `data`
small and let the card link to the module's page for the rest.
