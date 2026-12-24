<script setup lang="ts">
/**
 * Everything a relationship holds on a date, from every registered Holdings source (equipment,
 * approvals waiting on the person, Tasks, Grants, Unit headships...), each with the action its
 * owner proposes. Nothing is reassigned from here: the action happens in the owning module. A
 * source that did not answer is said so, never read as "holds nothing".
 */
import { useTimeFormat } from '../../../kernel/time';
import { HuvelaRegion } from '../../../kernel/screens';
import { useHoldings } from './queries';

const props = defineProps<{ relationshipId: string; date: string }>();
const { t } = useI18n();
const format = useTimeFormat();
const held = useHoldings(() => ({ relationshipId: props.relationshipId, date: props.date }));
</script>

<template>
  <HuvelaRegion
    :query="held"
    :empty="{ icon: 'i-lucide-package-open', title: t('huvela.journeys.engine.holdings.empty_title'), description: t('huvela.journeys.engine.holdings.empty_description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-3">
        <ul
          v-if="data.holdings.length > 0"
          role="list"
          class="flex flex-col divide-y divide-default"
        >
          <li
            v-for="holding in data.holdings"
            :key="`${holding.source}:${holding.ref}:${holding.label}`"
            class="flex min-h-16 flex-col gap-1 py-2"
          >
            <span class="font-medium text-highlighted">{{ holding.label }}</span>
            <span class="text-sm text-muted">
              {{ t(`huvela.journeys.engine.holdings.actions.${holding.proposedAction}`) }}
              <template v-if="holding.due">
                · {{ t('huvela.journeys.engine.view.due', { date: format.date(holding.due) }) }}
              </template>
            </span>
          </li>
        </ul>
        <p
          v-else
          class="text-sm text-muted"
        >
          {{ t('huvela.journeys.engine.holdings.nothing') }}
        </p>
        <p
          v-for="source in data.sources.filter((entry) => !entry.answered)"
          :key="source.kind"
          class="text-sm text-warning"
        >
          {{ t('huvela.journeys.engine.holdings.unanswered', { owner: source.owner }) }}
        </p>
      </div>
    </template>
  </HuvelaRegion>
</template>
