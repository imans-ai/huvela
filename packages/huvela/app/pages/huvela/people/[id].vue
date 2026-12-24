<script setup lang="ts">
/**
 * The Person Record frame (`/huvela/people/[id]`): a header with the everyday name, the formal name
 * when it differs, the Person Code and the badges groups contribute, then the tabs the viewer may
 * open. The record query lists the tab ids its registered rules allow; the frame shows a registered
 * tab (`registerRecordTab`) only when the query lists it, in the tabs' order. The open tab is in
 * the URL (`?tab=`).
 *
 * Contract of a tab component: prop `record` (the record query's result: `person`, `tabs`, `self`,
 * `classes`); event `changed` when it changed something the header shows, so the frame reads the
 * record again. A Person outside the viewer's population is the no-access state.
 *
 * The record can be read as of another day: a viewer who may open the History tab gets the "as of"
 * scrubber in the header (`RecordAsOf`), and the date is kept in `?asOf=`. On another day the
 * header shows the facts in force on it instead of today's badges, a tab registered with
 * `followsAsOf` receives the prop `asOf`, and any other tab says it is shown as of today.
 */
import { computed } from 'vue';
import { PersonAvatar } from '../../../kernel/people-port';
import { HuvelaRegion } from '../../../kernel/screens';
import {
  AsOfTodayNote, MOVEMENTS_HISTORY_TAB, RecordAsOf, followsAsOf, readAsOf, recordTabs, usePersonRecord, withAsOf,
} from '../../../areas/people';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.people.nav.people', to: '/huvela/people' }, { labelKey: 'huvela.people.breadcrumbs.person', dynamic: true }],
  permission: 'huvela.people.view',
});

const { t } = useI18n();
const route = useRoute();
const personId = computed(() => String(route.params.id));
const record = usePersonRecord(personId);

const tabs = computed(() => {
  const allowed = new Set(record.data?.tabs ?? []);
  return recordTabs().filter(tab => allowed.has(tab.id));
});
const tabItems = computed(() => tabs.value.map(tab => ({ label: t(tab.labelKey), value: tab.id, slot: tab.id })));
const active = computed<string>({
  get: () => {
    const asked = route.query.tab;
    const id = Array.isArray(asked) ? asked[0] : asked;
    return tabs.value.some(tab => tab.id === id) ? String(id) : tabs.value[0]?.id ?? '';
  },
  set: value => void navigateTo({ query: { ...route.query, tab: value } }, { replace: true }),
});
const activeTab = computed(() => tabs.value.find(tab => tab.id === active.value) ?? null);

/** The reader's date. */
const today = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/** The record is read on a date only by a viewer who may open its history, which the date reads. */
const dated = computed(() => (record.data?.tabs ?? []).includes(MOVEMENTS_HISTORY_TAB));
const asOf = computed<string | null>({
  get: () => (dated.value ? readAsOf(route.query.asOf, today) : null),
  set: value => void navigateTo({ query: withAsOf(route.query, value, today) }, { replace: true }),
});
const tabProps = computed(() => (activeTab.value && followsAsOf(activeTab.value) ? { asOf: asOf.value } : {}));
const todayOnly = computed(() => asOf.value !== null && activeTab.value !== null && !followsAsOf(activeTab.value));

const notFound = computed(() => ({
  icon: 'i-lucide-user-x',
  title: t('huvela.people.identity_persons.record.not_found.title'),
  description: t('huvela.people.identity_persons.record.not_found.description'),
  actionLabel: t('huvela.people.identity_persons.record.not_found.action'),
  actionTo: '/huvela/people',
}));
</script>

<template>
  <ImansPage
    id="huvela-people-id"
    width="wide"
    :title="record.data?.person.displayName"
  >
    <HuvelaRegion
      :query="record"
      :not-found="notFound"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <header class="flex flex-wrap items-center gap-4">
            <PersonAvatar
              :person-id="data.person.id"
              :name="data.person.displayName"
              size="xl"
              aria-hidden="true"
            />
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <h2 class="truncate font-heading text-xl font-medium text-highlighted">
                {{ data.person.displayName }}
              </h2>
              <p
                v-if="data.person.formalName && data.person.formalName !== data.person.displayName"
                class="text-muted"
              >
                {{ data.person.formalName }}
              </p>
              <div class="flex flex-wrap items-center gap-2">
                <UBadge
                  v-if="data.person.personCode"
                  :label="data.person.personCode"
                  color="neutral"
                  variant="outline"
                  class="tabular-nums"
                />
                <UBadge
                  v-for="badge in asOf ? [] : data.person.badges"
                  :key="badge.labelKey"
                  :label="t(badge.labelKey, { ...badge.params })"
                  :color="badge.color"
                  variant="subtle"
                />
                <UBadge
                  v-if="data.self"
                  :label="t('huvela.people.identity_persons.record.you')"
                  color="info"
                  variant="subtle"
                />
              </div>
            </div>
          </header>
          <RecordAsOf
            v-if="dated"
            v-model="asOf"
            :person-id="data.person.id"
            :today="today"
          />
          <UTabs
            v-if="tabItems.length > 1"
            v-model="active"
            :items="tabItems"
            :content="false"
            variant="link"
            class="w-full overflow-x-auto"
          />
          <AsOfTodayNote
            v-if="todayOnly && asOf"
            :as-of="asOf"
          />
          <component
            :is="activeTab.component"
            v-if="activeTab"
            :key="activeTab.id"
            v-bind="tabProps"
            :record="data"
            @changed="record.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
