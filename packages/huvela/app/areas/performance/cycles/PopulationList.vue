<script setup lang="ts">
/**
 * Who a cycle's eligibility rule takes on its reference date, before the launch: the counts, then
 * each person included with their warnings (no user account: the self form is not available; no
 * Reviewing Manager) and each person left out with the reason. Names only; nothing about the people
 * is shown that the launch would not record.
 *
 * @example
 * <PopulationList :preview="preview" />
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import type { PopulationPreview } from './types';

const props = defineProps<{ preview: PopulationPreview }>();

const { t } = useI18n();
const format = useTimeFormat();

const sections = computed(() => [
  { label: t('huvela.performance.population.included', { count: props.preview.counts.included }), value: 'included' },
  { label: t('huvela.performance.population.excluded', { count: props.preview.counts.excluded }), value: 'excluded' },
]);
</script>

<template>
  <div class="flex flex-col gap-4">
    <p class="text-sm text-default">
      {{ t('huvela.performance.population.summary', { count: preview.counts.included, date: format.date(preview.referenceDate) }) }}
    </p>
    <ul
      role="list"
      class="flex flex-wrap gap-2"
    >
      <li v-if="preview.counts.noUserAccount > 0">
        <UBadge
          color="neutral"
          variant="subtle"
          icon="i-lucide-user-x"
          :label="t('huvela.performance.population.no_user_account', { count: preview.counts.noUserAccount })"
        />
      </li>
      <li v-if="preview.counts.noReviewingManager > 0">
        <UBadge
          color="warning"
          variant="subtle"
          icon="i-lucide-flag"
          :label="t('huvela.performance.population.no_reviewing_manager', { count: preview.counts.noReviewingManager })"
        />
      </li>
    </ul>
    <UAccordion
      type="multiple"
      :items="sections"
    >
      <template #body="{ item }">
        <ul
          v-if="item.value === 'included'"
          role="list"
          class="flex flex-col gap-2"
        >
          <li
            v-for="entry in preview.included"
            :key="entry.relationshipId"
            class="flex flex-wrap items-center gap-2"
          >
            <span class="text-sm text-default">{{ entry.displayName }}</span>
            <UBadge
              v-for="warning in entry.warnings"
              :key="warning"
              color="neutral"
              variant="subtle"
              :label="t(`huvela.performance.population.warnings.${warning}`)"
            />
          </li>
        </ul>
        <ul
          v-else
          role="list"
          class="flex flex-col gap-2"
        >
          <li
            v-for="entry in preview.excluded"
            :key="entry.relationshipId"
            class="text-sm text-default"
          >
            {{ entry.displayName }} · {{ t(`huvela.performance.population.reasons.${entry.reason}`) }}
          </li>
        </ul>
      </template>
    </UAccordion>
  </div>
</template>
