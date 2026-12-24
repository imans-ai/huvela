<script setup lang="ts">
import { computed } from 'vue';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

type Stats = { state: 'suppressed' } | { state: 'released'; adoption: { numerator: number; denominator: number }; updates: { numerator: number; denominator: number }; stale: number };
const props = defineProps<{ cycleId: string }>();
const { t } = useI18n();
const stats = useHuvelaQuery<Stats>('/api/huvela/ui/goals/programme', { query: computed(() => ({ cycleId: props.cycleId })) });
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t('huvela.goals_programme.title')"
      :level="3"
    />
    <HuvelaRegion :query="stats">
      <template #default="{ data }">
        <p
          v-if="data.state === 'suppressed'"
          class="text-sm text-muted"
        >
          {{ t('huvela.goals_programme.suppressed') }}
        </p>
        <ul
          v-else
          class="flex flex-col gap-2"
        >
          <li>{{ t('huvela.goals_programme.adoption', data.adoption) }}</li>
          <li>{{ t('huvela.goals_programme.updates', data.updates) }}</li>
          <li>{{ t('huvela.goals_programme.stale', data.stale) }}</li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
</template>
