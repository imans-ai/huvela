<script setup lang="ts">
/**
 * Governance → Audit trail (ADR 0011): who did what to which record, when and why, newest first.
 * The list grammar: search over actions and reasons, filters for actor, action (by module), Person
 * and period in a slideover, all in the URL; a row opens the event in a detail slideover. Changed
 * fields are named; values appear only for fields of no sensitive Data Class, because no other
 * value was ever stored. Rows about Persons the viewer may not see are left out. Nothing here can
 * change the trail.
 *
 * whether the Evidence Chain is intact, with its last verification, heads the page and links to the
 * verification. Beside the table, a timeline view (`?view=timeline`) shows the same page of events
 * grouped by day, with the actor, the action and the subject; it is the phone's view too.
 */
import {
  AUDIT_FILTERS, type AuditRow, ChainStatus, EventTimeline, PersonField, type TimelineEntry, actionTree, actorItems, useAuditFilters, useAuditTrail,
} from '../../../areas/governance';
import { HuvelaRegion, HuvelaTable, useHuvelaListState } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' }, { labelKey: 'huvela.governance.nav.audit' }],
  permission: 'huvela.audit.view',
});

const { t } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const list = useHuvelaListState({ filters: AUDIT_FILTERS });
const trail = useAuditTrail(list);
const facets = useAuditFilters();
const filtersOpen = ref(false);
const today = new Date();

const actorOf = (row: AuditRow) => row.actorName ?? (row.actorKind === 'user' ? row.actorId : row.actorLabel ?? t('huvela.governance.audit.machine'));
const subjectOf = (row: AuditRow) => (row.personId ? row.personName ?? t('huvela.governance.unknown_person') : t('huvela.governance.audit.no_person'));
const value = (item: string | number | boolean | null | undefined) => (item === undefined ? '' : item === null ? '∅' : String(item));
const changesOf = (row: AuditRow) => row.changes.flatMap(change => change.fields.map(field => ('from' in field || 'to' in field
  ? `${field.name}: ${value(field.from)} → ${value(field.to)}`
  : field.name)));
const fieldCount = (row: AuditRow) => row.changes.reduce((sum, change) => sum + change.fields.length, 0);

const actorOptions = computed(() => actorItems(facets.data?.actors ?? [], () => t('huvela.governance.audit.machine')));
const actionOptions = computed(() => actionTree(facets.data?.actions ?? [], module => module));

const columns = computed(() => [
  { accessorKey: 'occurredAt', header: t('huvela.governance.audit.columns.when') },
  { id: 'actor', header: t('huvela.governance.audit.columns.actor') },
  { accessorKey: 'action', header: t('huvela.governance.audit.columns.action') },
  { id: 'subject', header: t('huvela.governance.audit.columns.subject') },
  { id: 'changes', header: t('huvela.governance.audit.columns.changes') },
]);

const view = computed<'table' | 'timeline'>({
  get: () => (route.query.view === 'timeline' ? 'timeline' : 'table'),
  set: (value) => {
    void navigateTo({ query: { ...route.query, view: value === 'timeline' ? 'timeline' : undefined } }, { replace: true });
  },
});
const VIEWS = [
  { value: 'table', icon: 'i-lucide-table' },
  { value: 'timeline', icon: 'i-lucide-list-tree' },
] as const;

const entryOf = (row: AuditRow): TimelineEntry => ({
  id: row.id,
  at: row.occurredAt,
  icon: row.actorKind === 'user' ? 'i-lucide-user' : 'i-lucide-cpu',
  title: `${actorOf(row)} · ${row.action}`,
  lines: [
    `${subjectOf(row)} · ${t('huvela.governance.audit.subject_kind', { kind: row.subjectKind })}`,
    ...(row.reason ? [t('huvela.governance.audit.reason', { reason: row.reason })] : []),
  ],
  openLabel: t('huvela.governance.audit.open_named', { action: row.action, when: format.instant(row.occurredAt) }),
});
function openEntry(rows: readonly AuditRow[], id: string): void {
  const row = rows.find(item => item.id === id);
  if (row) open(row);
}

const detail = ref<AuditRow | null>(null);
const detailOpen = ref(false);
function open(row: AuditRow): void {
  detail.value = row;
  detailOpen.value = true;
}

const empty = computed(() => ({
  icon: 'i-lucide-scroll-text',
  title: t('huvela.governance.audit.empty.title'),
  description: t('huvela.governance.audit.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-governance-audit"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-scroll-text"
        :title="t('huvela.governance.nav.audit')"
        :description="t('huvela.governance.audit.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.governance.audit.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template #actions>
          <div
            role="group"
            :aria-label="t('huvela.governance.timeline.view_label')"
            class="hidden items-center gap-2 @3xl:flex"
          >
            <UButton
              v-for="option in VIEWS"
              :key="option.value"
              :label="t(`huvela.governance.timeline.${option.value}`)"
              :icon="option.icon"
              color="neutral"
              :variant="view === option.value ? 'subtle' : 'outline'"
              :aria-pressed="view === option.value"
              @click="view = option.value"
            />
          </div>
        </template>
      </ImansToolbar>
    </template>
    <div class="flex flex-col gap-4">
      <ChainStatus />
      <HuvelaRegion
        :query="trail"
        :empty="empty"
      >
        <template #default="{ data }">
          <ImansNoResults
            v-if="data.items.length === 0"
            :action-label="t('huvela.governance.list.clear_filters')"
            @clear-filters="list.clear()"
          />
          <template v-else>
            <div :class="view === 'timeline' ? undefined : '@3xl:hidden'">
              <EventTimeline
                :entries="data.items.map(entryOf)"
                :label="t('huvela.governance.timeline.audit')"
                @open="(id: string) => openEntry(data.items, id)"
              />
            </div>
            <HuvelaTable
              v-if="view === 'table'"
              class="hidden @3xl:block"
              :data="data.items"
              :caption="t('huvela.governance.nav.audit')"
            >
              <template #table>
                <UTable
                  :data="[...data.items]"
                  :columns="columns"
                  :caption="t('huvela.governance.nav.audit')"
                  :on-select="(_event: Event, row: { original: AuditRow }) => open(row.original)"
                >
                  <template #occurredAt-cell="{ row }">
                    <span class="tabular-nums">{{ format.instant(row.original.occurredAt) }}</span>
                  </template>
                  <template #actor-cell="{ row }">
                    {{ actorOf(row.original) }}
                  </template>
                  <template #action-cell="{ row }">
                    <button
                      type="button"
                      class="flex flex-col rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      :aria-label="t('huvela.governance.audit.open_named', { action: row.original.action, when: format.instant(row.original.occurredAt) })"
                      @click.stop="open(row.original)"
                    >
                      <span class="font-medium text-highlighted">{{ row.original.action }}</span>
                      <span
                        v-if="row.original.reason"
                        class="line-clamp-1 text-sm text-muted"
                      >{{ t('huvela.governance.audit.reason', { reason: row.original.reason }) }}</span>
                    </button>
                  </template>
                  <template #subject-cell="{ row }">
                    <div class="flex flex-col">
                      <span>{{ subjectOf(row.original) }}</span>
                      <span class="text-sm text-muted">{{ t('huvela.governance.audit.subject_kind', { kind: row.original.subjectKind }) }}</span>
                    </div>
                  </template>
                  <template #changes-cell="{ row }">
                    <span class="tabular-nums text-muted">{{ t('huvela.governance.audit.field_count', fieldCount(row.original)) }}</span>
                  </template>
                </UTable>
              </template>
              <template #card="{ row }">
                <button
                  type="button"
                  class="flex min-h-16 w-full flex-col gap-1 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  :aria-label="t('huvela.governance.audit.open_named', { action: row.action, when: format.instant(row.occurredAt) })"
                  @click="open(row)"
                >
                  <span class="font-medium text-highlighted">{{ row.action }}</span>
                  <span class="text-sm">{{ actorOf(row) }} · {{ subjectOf(row) }}</span>
                  <span class="text-sm text-muted tabular-nums">{{ format.instant(row.occurredAt) }}</span>
                </button>
              </template>
            </HuvelaTable>
          </template>
        </template>
      </HuvelaRegion>
    </div>
    <template #footer>
      <ImansListFooter
        v-if="trail.data && trail.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="trail.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.governance.list.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.governance.audit.filters.actor')">
          <ImansMultiSelect
            v-model="draft.actor"
            :items="actorOptions"
            :loading="facets.status === 'loading'"
          />
        </UFormField>
        <UFormField
          :label="t('huvela.governance.audit.filters.action')"
          :description="t('huvela.governance.audit.filters.action_help')"
        >
          <ImansTreeMultiSelect
            v-model="draft.action"
            :items="actionOptions"
            :default-expand-root="false"
            :loading="facets.status === 'loading'"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.audit.filters.person')">
          <PersonField
            :model-value="draft.personId ?? ''"
            @update:model-value="(id: string) => draft.personId = id || null"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.list.period')">
          <ImansDateRangePicker
            v-model="draft.period"
            clearable
            :max-date="today"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
    <USlideover
      v-model:open="detailOpen"
      :title="detail ? detail.action : ''"
      :description="detail ? format.instant(detail.occurredAt) : undefined"
    >
      <template #body>
        <dl
          v-if="detail"
          class="flex flex-col gap-4"
        >
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.audit.columns.actor') }}
            </dt>
            <dd>{{ actorOf(detail) }}</dd>
            <dd
              v-if="detail.actsAsUserId"
              class="text-sm text-muted"
            >
              {{ t('huvela.governance.audit.detail.acting_as') }}
            </dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.audit.columns.subject') }}
            </dt>
            <dd>{{ subjectOf(detail) }}</dd>
            <dd class="text-sm text-muted">
              {{ t('huvela.governance.audit.subject_kind', { kind: detail.subjectKind }) }}
            </dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.fields.reason') }}
            </dt>
            <dd>{{ detail.reason ?? '—' }}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.audit.columns.changes') }}
            </dt>
            <dd v-if="changesOf(detail).length === 0">
              —
            </dd>
            <dd v-else>
              <ul class="flex flex-col gap-1 text-sm">
                <li
                  v-for="line in changesOf(detail)"
                  :key="line"
                  class="break-words"
                >
                  {{ line }}
                </li>
              </ul>
            </dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.audit.detail.technical') }}
            </dt>
            <dd class="text-sm text-muted break-all">
              {{ t('huvela.governance.audit.detail.operation', { operation: detail.operation }) }}
            </dd>
            <dd class="text-sm text-muted break-all">
              {{ t('huvela.governance.audit.detail.correlation', { id: detail.correlationId }) }}
            </dd>
          </div>
        </dl>
      </template>
    </USlideover>
  </ImansPage>
</template>
