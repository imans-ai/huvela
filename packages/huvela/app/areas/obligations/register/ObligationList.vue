<script setup lang="ts">
/**
 * The register's list: one row per Obligation by due date, with its name and counterparty (the
 * event type as secondary information), who or what it is about, the Legal Entity, the due date
 * with its urgency, where it stands with its evidence, and who delivers it. A table from `@3xl`, one
 * card per Obligation below it. A Person the viewer's rule does not reach reads "hidden", never
 * blank.
 */
import { computed } from 'vue';
import { HuvelaTable } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { type ObligationRow, counterpartyText, obligationTitle, progressBadge, subjectText, urgencyBadge } from './types';

const props = defineProps<{
  rows: readonly ObligationRow[];
  /** The names of the Legal Entities, by id. */
  entityNames: Readonly<Record<string, string>>;
}>();

const { t } = useI18n();
const format = useTimeFormat();

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.obligations.register.columns.obligation') },
  { id: 'subject', header: t('huvela.obligations.register.columns.subject') },
  { accessorKey: 'legalEntityId', header: t('huvela.obligations.register.columns.legal_entity') },
  { accessorKey: 'dueOn', header: t('huvela.obligations.register.columns.due') },
  { accessorKey: 'state', header: t('huvela.obligations.register.columns.progress') },
  { accessorKey: 'deliverer', header: t('huvela.obligations.register.columns.deliverer') },
]);
const entity = (row: ObligationRow) => props.entityNames[row.legalEntityId] ?? t('huvela.obligations.register.row.legal_entity');
const link = (row: ObligationRow) => `/huvela/obligations/${row.id}`;
</script>

<template>
  <HuvelaTable
    :data="rows"
    :caption="t('huvela.obligations.register.caption')"
  >
    <template #table>
      <UTable
        :data="[...rows]"
        :columns="columns"
        :caption="t('huvela.obligations.register.caption')"
      >
        <template #name-cell="{ row }">
          <div class="flex min-w-0 flex-col gap-1">
            <NuxtLink
              :to="link(row.original)"
              class="font-medium text-highlighted hover:underline"
            >
              {{ obligationTitle(row.original, t) }}
            </NuxtLink>
            <span class="text-xs text-muted">
              {{ counterpartyText(row.original, t) }}<template v-if="row.original.eventType"> · {{ t('huvela.obligations.register.row.event_type', { code: row.original.eventType }) }}</template>
            </span>
          </div>
        </template>
        <template #subject-cell="{ row }">
          <span :class="row.original.personId && !row.original.personName ? 'text-muted' : ''">{{ subjectText(row.original, t) }}</span>
        </template>
        <template #legalEntityId-cell="{ row }">
          {{ entity(row.original) }}
        </template>
        <template #dueOn-cell="{ row }">
          <div class="flex flex-col items-start gap-1">
            <span>{{ format.date(row.original.dueOn) }}</span>
            <UBadge
              :label="t(`huvela.obligations.register.urgency.${urgencyBadge(row.original.urgency).key}`)"
              :color="urgencyBadge(row.original.urgency).color"
              :icon="urgencyBadge(row.original.urgency).icon"
              variant="subtle"
            />
          </div>
        </template>
        <template #state-cell="{ row }">
          <UBadge
            :label="t(`huvela.obligations.register.progress.${progressBadge(row.original).key}`)"
            :color="progressBadge(row.original).color"
            :icon="progressBadge(row.original).icon"
            variant="subtle"
          />
        </template>
        <template #deliverer-cell="{ row }">
          {{ t(`huvela.obligations.register.deliverers.${row.original.deliverer}`) }}
        </template>
      </UTable>
    </template>
    <template #card="{ row }">
      <article class="flex flex-col gap-2 py-3">
        <NuxtLink
          :to="link(row)"
          class="font-medium text-highlighted hover:underline"
        >
          {{ obligationTitle(row, t) }}
        </NuxtLink>
        <span class="text-sm text-muted">{{ subjectText(row, t) }} · {{ entity(row) }}</span>
        <span class="text-sm text-muted">{{ t('huvela.obligations.register.row.due', { date: format.date(row.dueOn) }) }} · {{ t(`huvela.obligations.register.deliverers.${row.deliverer}`) }}</span>
        <div class="flex flex-wrap gap-2">
          <UBadge
            :label="t(`huvela.obligations.register.urgency.${urgencyBadge(row.urgency).key}`)"
            :color="urgencyBadge(row.urgency).color"
            :icon="urgencyBadge(row.urgency).icon"
            variant="subtle"
          />
          <UBadge
            :label="t(`huvela.obligations.register.progress.${progressBadge(row).key}`)"
            :color="progressBadge(row).color"
            :icon="progressBadge(row).icon"
            variant="subtle"
          />
        </div>
      </article>
    </template>
  </HuvelaTable>
</template>
