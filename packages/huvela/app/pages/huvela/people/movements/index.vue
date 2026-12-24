<script setup lang="ts">
/**
 * Movements, Corrections and cancellations (`/huvela/people/movements`): every Movement the
 * viewer's Grants reach, newest effective date first, filtered by state and type; each opens its
 * page. A Movement is started from the Person Record's History tab.
 */
import { computed, reactive } from 'vue';
import { MOVEMENT_STATES, MOVEMENT_TYPES, type MovementFilters, type MovementState, type MovementType, MovementTable, useMovements } from '../../../../areas/people';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.people.nav.movements' }],
  permission: 'huvela.movements.manage',
});

const { t } = useI18n();
const ALL = 'all';

interface FilterState {
  state: MovementState | typeof ALL;
  type: MovementType | typeof ALL;
}

const filter = reactive<FilterState>({ state: 'pending', type: ALL });
const filters = computed<MovementFilters>(() => ({ state: filter.state === ALL ? null : filter.state, type: filter.type === ALL ? null : filter.type }));
const movements = useMovements(filters);

const stateItems = computed<{ value: MovementState | typeof ALL; label: string }[]>(() => [
  { value: ALL, label: t('huvela.people.movements_engine.list.all_states') },
  ...MOVEMENT_STATES.map(state => ({ value: state, label: t(`huvela.people.movements_engine.states.${state}`) })),
]);
const typeItems = computed<{ value: MovementType | typeof ALL; label: string }[]>(() => [
  { value: ALL, label: t('huvela.people.movements_engine.list.all_types') },
  ...MOVEMENT_TYPES.map(type => ({ value: type, label: t(`huvela.people.movements_engine.types.${type}`) })),
]);

const empty = computed(() => ({
  icon: 'i-lucide-arrow-right-left',
  title: t('huvela.people.movements_engine.list.empty_title'),
  description: t('huvela.people.movements_engine.list.empty_description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-people-movements"
    width="full"
    :title="t('huvela.people.movements_engine.list.title')"
    :description="t('huvela.people.movements_engine.list.description')"
  >
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-3 @3xl:flex-row">
        <UFormField
          :label="t('huvela.people.movements_engine.fields.state')"
          class="w-full @3xl:w-56"
        >
          <USelect
            v-model="filter.state"
            class="w-full"
            :items="stateItems"
          />
        </UFormField>
        <UFormField
          :label="t('huvela.people.movements_engine.fields.type')"
          class="w-full @3xl:w-56"
        >
          <USelect
            v-model="filter.type"
            class="w-full"
            :items="typeItems"
          />
        </UFormField>
      </div>
      <HuvelaRegion
        :query="movements"
        :empty="empty"
      >
        <template #default="{ data }">
          <div class="flex flex-col gap-2">
            <p class="text-sm text-muted">
              {{ t('huvela.people.movements_engine.list.count', { count: data.total }, data.total) }}
            </p>
            <MovementTable
              :items="data.items"
              :caption="t('huvela.people.movements_engine.list.title')"
              :linked="true"
            />
          </div>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
