<script setup lang="ts">
/**
 * Governance → Access log (ADR 0011): who read, downloaded or exported whose sensitive data,
 * allowed by which Grant or rule, and why. The log says who looked at whose data, so reading it
 * needs a reason and is itself written to the access log: the viewer states it in a slideover
 * before anything is shown. The reason stays on this page and never in the URL, so a shared link
 * asks for its own. The list grammar: search, filters for reader, Data Class, kind of access,
 * Person and period, all in the URL; a row opens the entry in a detail slideover.
 *
 * whether the Evidence Chain is intact, with its last verification, heads the page and links to the
 * verification. Beside the table, a timeline view (`?view=timeline`) shows the same page of
 * readings grouped by day; it is the phone's view too.
 */
import {
  ACCESS_KINDS, ACCESS_LOG_FILTERS, type AccessLogRow, AccessLogResults, ChainStatus, DATA_CLASSES, PersonField, ReasonForm, actorItems, useAccessLogFilters,
} from '../../../areas/governance';
import { useHuvelaListState } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' }, { labelKey: 'huvela.governance.nav.access_log' }],
  permission: 'huvela.audit.view',
});

const { t } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const list = useHuvelaListState({ filters: ACCESS_LOG_FILTERS });
const facets = useAccessLogFilters();
const reason = ref('');
const reasonOpen = ref(false);
const filtersOpen = ref(false);
const total = ref(0);
const today = new Date();

async function giveReason(given: string): Promise<string | null> {
  reason.value = given;
  return null;
}

const actorOptions = computed(() => actorItems(facets.data?.actors ?? [], () => t('huvela.governance.audit.machine')));
const classOptions = computed(() => DATA_CLASSES.map(value => ({ value, label: t(`huvela.access.classes.${value}`) })));
const accessOptions = computed(() => ACCESS_KINDS.map(value => ({ value, label: t(`huvela.governance.access_kinds.${value}`) })));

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

const detail = ref<AccessLogRow | null>(null);
const detailOpen = ref(false);
function open(row: AccessLogRow): void {
  detail.value = row;
  detailOpen.value = true;
}
const readerOf = (row: AccessLogRow) => row.actorName ?? (row.actorKind === 'machine' ? t('huvela.governance.audit.machine') : row.actorId);
</script>

<template>
  <ImansPage
    id="huvela-governance-access-log"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-eye"
        :title="t('huvela.governance.nav.access_log')"
        :description="t('huvela.governance.access_log.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.governance.access_log.search')"
        :filter-count="list.filterCount.value"
        :hidden="reason === ''"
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
          <UButton
            :label="t('huvela.governance.access_log.change_reason')"
            icon="i-lucide-message-square-text"
            color="neutral"
            variant="outline"
            @click="reasonOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <div class="flex flex-col gap-4">
      <ChainStatus />
      <template v-if="reason !== ''">
        <p class="text-sm text-muted">
          {{ t('huvela.governance.access_log.reading_because', { reason }) }}
        </p>
        <AccessLogResults
          v-model:total="total"
          :list="list"
          :reason="reason"
          :view="view"
          @open="open"
        />
      </template>
      <ImansEmptyState
        v-else
        icon="i-lucide-eye"
        :heading-level="2"
        :title="t('huvela.governance.access_log.ask.title')"
        :description="t('huvela.governance.access_log.ask.description')"
        :action-label="t('huvela.governance.access_log.read')"
        action-icon="i-lucide-message-square-text"
        @action="reasonOpen = true"
      />
    </div>
    <template #footer>
      <ImansListFooter
        v-if="reason !== '' && total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ReasonForm
      v-model:open="reasonOpen"
      :title="t('huvela.governance.access_log.reason')"
      :intro="t('huvela.governance.access_log.reason_help')"
      :submit-label="t('huvela.governance.access_log.read')"
      required
      :action="giveReason"
    />
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.governance.list.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.governance.access_log.reader')">
          <ImansMultiSelect
            v-model="draft.actor"
            :items="actorOptions"
            :loading="facets.status === 'loading'"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.access_log.columns.data')">
          <ImansMultiSelect
            v-model="draft.dataClass"
            :items="classOptions"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.access_log.filters.access')">
          <ImansMultiSelect
            v-model="draft.access"
            :items="accessOptions"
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
      :title="detail ? readerOf(detail) : ''"
      :description="detail ? format.instant(detail.occurredAt) : undefined"
    >
      <template #body>
        <dl
          v-if="detail"
          class="flex flex-col gap-4"
        >
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.access_log.columns.persons') }}
            </dt>
            <dd v-if="detail.personIds && detail.personIds.length > 0">
              {{ detail.personNames.map(name => name ?? t('huvela.governance.unknown_person')).join(', ') }}
            </dd>
            <dd v-else>
              {{ t('huvela.governance.access_log.subjects', { count: detail.subjectCount }) }}
            </dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.access_log.columns.data') }}
            </dt>
            <dd>{{ t(`huvela.governance.access_kinds.${detail.access}`) }} · {{ t(`huvela.access.classes.${detail.dataClass}`) }}</dd>
            <dd class="text-sm text-muted break-all">
              {{ t('huvela.governance.access_log.entry_point', { entry: detail.entryPoint }) }}
            </dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.access_log.columns.allowed_by') }}
            </dt>
            <dd>{{ detail.grantId ? t('huvela.governance.access_log.by_grant') : t('huvela.governance.access_log.by_rule', { rule: detail.rule ?? '' }) }}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">
              {{ t('huvela.governance.access_log.columns.reason') }}
            </dt>
            <dd>{{ detail.reason ?? '—' }}</dd>
          </div>
        </dl>
      </template>
    </USlideover>
  </ImansPage>
</template>
