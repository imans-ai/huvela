<script setup lang="ts">
/**
 * The org chart (`/huvela/directory/org-chart`), for everyone with the Permission: a canvas of
 * units (the default) or of people (`?view=people`, reporting lines), read as of a date (`?date=`),
 * centred on a unit (`?unit=`) or a colleague (`?person=`), or on the top; boxes expand in place,
 * "Open" re-centres. Dotted-line Managers are a toggle (`?dotted=1`). The tree of units stays as
 * the list twin behind the toggle. On a phone: search for a colleague, then a focus card with its
 * parent above and its children below.
 */
import { computed, ref } from 'vue';
import { OrgChart, PersonPicker } from '../../../areas/people';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.people.nav.directory', to: '/huvela/directory' }, { labelKey: 'huvela.people.breadcrumbs.org_chart' }],
  permission: 'huvela.directory.view',
});

const { t } = useI18n();
const route = useRoute();

function queryValue(key: string): string | null {
  const raw = route.query[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value ? String(value) : null;
}

/** Changes the address; `replace` keeps a stream of changes (the date scrubber) out of the history. */
function updateQuery(patch: Record<string, string | undefined>, options: { replace?: boolean } = {}): void {
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries({ ...route.query, ...patch })) {
    if (typeof value === 'string' && value !== '') next[key] = value;
  }
  void navigateTo({ query: next }, { replace: options.replace === true });
}

const rootUnitId = computed(() => queryValue('unit'));
const personId = computed(() => queryValue('person'));
const dottedLines = computed({
  get: () => queryValue('dotted') === '1',
  set: (value: boolean) => updateQuery({ dotted: value ? '1' : undefined }),
});

const view = computed<'units' | 'people'>({
  get: () => (queryValue('view') === 'people' ? 'people' : 'units'),
  set: value => updateQuery({ view: value === 'people' ? 'people' : undefined }),
});
const date = computed({
  get: () => queryValue('date') ?? '',
  set: (value: string) => updateQuery({ date: value || undefined }, { replace: true }),
});

const picked = ref<string | null>(null);
function focusPerson(id: string | null) {
  if (id) updateQuery({ person: id, unit: undefined });
}
const navigate = (unitId: string) => updateQuery({ unit: unitId, person: undefined });
</script>

<template>
  <ImansPage
    id="huvela-directory-org-chart"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #filters>
          <div class="w-full @3xl:w-80">
            <PersonPicker
              v-model="picked"
              :label="t('huvela.people.directory.chart.find')"
              :placeholder="t('huvela.people.directory.chart.find')"
              @update:model-value="focusPerson"
            />
          </div>
          <div
            role="group"
            :aria-label="t('huvela.people.directory.chart.view.label')"
            class="flex items-center gap-2"
          >
            <UButton
              :label="t('huvela.people.directory.chart.view.units')"
              icon="i-lucide-building-2"
              color="neutral"
              :variant="view === 'units' ? 'subtle' : 'outline'"
              :aria-pressed="view === 'units'"
              @click="view = 'units'"
            />
            <UButton
              :label="t('huvela.people.directory.chart.view.people')"
              icon="i-lucide-users"
              color="neutral"
              :variant="view === 'people' ? 'subtle' : 'outline'"
              :aria-pressed="view === 'people'"
              @click="view = 'people'"
            />
          </div>
          <USwitch
            v-model="dottedLines"
            :label="t('huvela.people.directory.chart.dotted_toggle')"
          />
        </template>
        <template #actions>
          <UButton
            v-if="rootUnitId || personId"
            :label="t('huvela.people.directory.chart.top')"
            icon="i-lucide-house"
            color="neutral"
            variant="outline"
            @click="updateQuery({ unit: undefined, person: undefined })"
          />
        </template>
      </ImansToolbar>
    </template>
    <OrgChart
      v-model:date="date"
      :view="view"
      :root-unit-id="rootUnitId"
      :person-id="personId"
      :dotted-lines="dottedLines"
      @navigate="navigate"
    />
  </ImansPage>
</template>
