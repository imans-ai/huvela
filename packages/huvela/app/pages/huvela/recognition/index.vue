<script setup lang="ts">
/**
 * The recognition wall (`/huvela/recognition`): Recognitions that every recipient allowed on the
 * wall, newest first, with filters by Company Value, period, unit, Establishment and "involving me"
 * in a slideover, all in the URL; this week's Celebrations beside it; and the give dialog. No
 * reactions, comments, counts, rankings or "most recognised", and no statistics per person, manager
 * or unit. One column on a phone: Celebrations first, then the wall, with "Show more".
 */
import { computed, ref } from 'vue';
import {
  CelebrationList, GiveRecognitionSlideover, RecognitionCard, useCelebrations, useWall, valueName, weekAround,
} from '../../../areas/recognition';
import { HuvelaRegion, type ListFilterSpec, useHuvelaListState } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recognition.nav.wall' }],
  permission: 'huvela.recognition.use',
});

const { t, locale } = useI18n();
const session = useImansSession();
const FILTERS = {
  valueCode: { kind: 'value' },
  unitId: { kind: 'value' },
  establishmentId: { kind: 'value' },
  period: { kind: 'period' },
  involvingMe: { kind: 'flag' },
} as const satisfies ListFilterSpec;
const list = useHuvelaListState({ filters: FILTERS });
const wall = useWall(() => list.query.value, () => list.narrowed.value);
const week = weekAround(new Date());
const celebrations = useCelebrations(week);
const filtersOpen = ref(false);
const giving = ref(false);
const today = new Date();
const canConfigure = computed(() => session.can('huvela.recognition.configure'));

const options = computed(() => wall.first.data?.options ?? null);
/** A select item cannot carry an empty value: "any" stands for no filter. */
const ANY = 'any';
const anyItem = computed(() => ({ value: ANY, label: t('huvela.recognition.wall.any') }));
const valueItems = computed(() => (options.value?.values ?? []).map(value => ({ value: value.code, label: valueName(value, locale.value, t) })));
const unitItems = computed(() => (options.value?.units ?? []).map(unit => ({ value: unit.id, label: `${'— '.repeat(unit.depth)}${unit.name}` })));
const siteItems = computed(() => (options.value?.establishments ?? []).map(site => ({ value: site.id, label: site.name })));

const empty = computed(() => ({
  icon: 'i-lucide-hand-heart',
  title: t('huvela.recognition.wall.empty.title'),
  description: t('huvela.recognition.wall.empty.description'),
}));

async function changed() {
  await wall.first.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-recognition"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-hand-heart"
        :title="t('huvela.recognition.nav.wall')"
        :description="t('huvela.recognition.wall.description')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        spacing="cards"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template #actions>
          <UButton
            v-if="canConfigure"
            icon="i-lucide-settings"
            color="neutral"
            variant="outline"
            :label="t('huvela.recognition.wall.settings')"
            to="/huvela/settings/engagement#recognition"
          />
          <UButton
            icon="i-lucide-hand-heart"
            :label="t('huvela.recognition.wall.give')"
            :disabled="wall.first.data?.viewerLinked === false"
            @click="giving = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <div class="flex flex-col gap-8 @3xl:flex-row-reverse @3xl:items-start">
      <aside
        class="flex flex-col gap-3 @3xl:w-72 @3xl:shrink-0"
        :aria-label="t('huvela.recognition.celebrations.title')"
      >
        <ImansSectionHeader
          :title="t('huvela.recognition.celebrations.title')"
          :level="2"
        />
        <HuvelaRegion
          :query="celebrations"
          :empty="{ icon: 'i-lucide-party-popper', title: t('huvela.recognition.celebrations.empty.title'), description: t('huvela.recognition.celebrations.empty.description') }"
        >
          <template #default="{ data }">
            <CelebrationList :items="data.items" />
          </template>
        </HuvelaRegion>
      </aside>
      <section
        class="flex min-w-0 flex-1 flex-col gap-3"
        :aria-label="t('huvela.recognition.wall.list')"
      >
        <HuvelaRegion
          :query="wall.first"
          :empty="empty"
        >
          <template #default="{ data }">
            <ImansEmptyState
              v-if="!data.enabled"
              icon="i-lucide-lock"
              :heading-level="2"
              :title="t('huvela.recognition.wall.off.title')"
              :description="t('huvela.recognition.wall.off.description')"
            />
            <ImansNoResults
              v-else-if="wall.items.length === 0"
              :action-label="t('huvela.recognition.wall.clear_filters')"
              @clear-filters="list.clear()"
            />
            <template v-else>
              <ul class="flex flex-col divide-y divide-default">
                <li
                  v-for="card in wall.items"
                  :key="card.id"
                >
                  <RecognitionCard
                    :card="card"
                    @changed="changed"
                  />
                </li>
              </ul>
              <UButton
                v-if="wall.hasMore"
                class="self-start"
                color="neutral"
                variant="outline"
                icon="i-lucide-chevrons-down"
                :loading="wall.loading"
                :label="t('huvela.recognition.wall.more')"
                @click="wall.loadMore()"
              />
            </template>
          </template>
        </HuvelaRegion>
      </section>
    </div>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.recognition.wall.filters')"
    >
      <template #default="{ draft }">
        <UFormField
          v-if="valueItems.length > 0"
          :label="t('huvela.recognition.wall.filter_value')"
        >
          <USelect
            :model-value="draft.valueCode ?? ANY"
            :items="[anyItem, ...valueItems]"
            class="w-full"
            @update:model-value="(value: string) => draft.valueCode = value === ANY ? null : value"
          />
        </UFormField>
        <UFormField :label="t('huvela.recognition.wall.filter_period')">
          <ImansDateRangePicker
            v-model="draft.period"
            clearable
            :max-date="today"
          />
        </UFormField>
        <UFormField
          v-if="unitItems.length > 0"
          :label="t('huvela.recognition.wall.filter_unit')"
        >
          <USelect
            :model-value="draft.unitId ?? ANY"
            :items="[anyItem, ...unitItems]"
            class="w-full"
            @update:model-value="(value: string) => draft.unitId = value === ANY ? null : value"
          />
        </UFormField>
        <UFormField
          v-if="siteItems.length > 1"
          :label="t('huvela.recognition.wall.filter_establishment')"
        >
          <USelect
            :model-value="draft.establishmentId ?? ANY"
            :items="[anyItem, ...siteItems]"
            class="w-full"
            @update:model-value="(value: string) => draft.establishmentId = value === ANY ? null : value"
          />
        </UFormField>
        <USwitch
          v-model="draft.involvingMe"
          :label="t('huvela.recognition.wall.filter_involving_me')"
        />
      </template>
    </ImansFilterSlideover>
    <GiveRecognitionSlideover
      v-model:open="giving"
      :values="options?.values ?? []"
      @given="changed"
    />
  </ImansPage>
</template>
