<script setup lang="ts">
/**
 * A list of Movements: who, what, from when, and its state; the specialist list links each to its
 * page, "My requests" shows the actions its requester has. A table from `@3xl`, one block per
 * Movement below.
 */
import { computed } from 'vue';
import { HuvelaTable } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { type MovementListItem, STATE_COLORS } from './types';

defineProps<{ items: readonly MovementListItem[]; caption: string; linked: boolean }>();
defineSlots<{ actions?(props: { row: MovementListItem }): unknown }>();

const { t } = useI18n();
const format = useTimeFormat();

const typeLabel = (row: MovementListItem) => (row.correctsMovementId
  ? t('huvela.people.movements_engine.correction_of', { type: t(`huvela.people.movements_engine.types.${row.type}`) })
  : t(`huvela.people.movements_engine.types.${row.type}`));
const stateLabel = (row: MovementListItem) => t(`huvela.people.movements_engine.states.${row.state}`);
const page = (row: MovementListItem) => `/huvela/people/movements/${row.id}`;

const columns = computed(() => [
  { accessorKey: 'personName', header: t('huvela.people.movements_engine.fields.person') },
  { accessorKey: 'type', header: t('huvela.people.movements_engine.fields.type') },
  { accessorKey: 'effectiveDate', header: t('huvela.people.movements_engine.fields.effective_date') },
  { accessorKey: 'legalEntityName', header: t('huvela.people.movements_engine.fields.legal_entity') },
  { accessorKey: 'state', header: t('huvela.people.movements_engine.fields.state') },
  { id: 'actions', header: t('huvela.people.movements_engine.fields.actions') },
]);
</script>

<template>
  <HuvelaTable
    :data="items"
    :caption="caption"
  >
    <template #table>
      <UTable
        :data="[...items]"
        :columns="columns"
        :caption="caption"
      >
        <template #personName-cell="{ row }">
          <ULink
            v-if="linked"
            :to="page(row.original)"
            class="font-medium text-highlighted"
          >
            {{ row.original.personName }}
          </ULink>
          <span v-else>{{ row.original.personName }}</span>
        </template>
        <template #type-cell="{ row }">
          {{ typeLabel(row.original) }}
        </template>
        <template #effectiveDate-cell="{ row }">
          {{ format.date(row.original.effectiveDate) }}
        </template>
        <template #state-cell="{ row }">
          <UBadge
            :label="stateLabel(row.original)"
            :color="STATE_COLORS[row.original.state]"
            variant="subtle"
          />
        </template>
        <template #actions-cell="{ row }">
          <slot
            name="actions"
            :row="row.original"
          />
        </template>
      </UTable>
    </template>
    <template #card="{ row }">
      <div class="flex flex-col gap-1 py-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <ULink
            v-if="linked"
            :to="page(row)"
            class="font-medium text-highlighted"
          >
            {{ row.personName }}
          </ULink>
          <span
            v-else
            class="font-medium text-highlighted"
          >{{ row.personName }}</span>
          <UBadge
            :label="stateLabel(row)"
            :color="STATE_COLORS[row.state]"
            variant="subtle"
          />
        </div>
        <p class="text-sm">
          {{ typeLabel(row) }} · {{ format.date(row.effectiveDate) }}
        </p>
        <p class="text-sm text-muted">
          {{ row.legalEntityName }}
        </p>
        <div class="pt-1">
          <slot
            name="actions"
            :row="row"
          />
        </div>
      </div>
    </template>
  </HuvelaTable>
</template>
