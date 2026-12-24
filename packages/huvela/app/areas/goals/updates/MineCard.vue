<script setup lang="ts">
/**
 * Home card `goals.mine`: how many updates the viewer owes in this slot and how many of their goals
 * are Stale, with a link to My goals. Counts only, never a title; the server hides the card when
 * there is nothing to act on.
 */
import { computed } from 'vue';
import type { MineCardData } from './model';

const props = withDefaults(defineProps<{ data?: MineCardData | null }>(), { data: null });
const { t } = useI18n();
const KEY = 'huvela.goals.updates.home';
const counts = computed(() => props.data ?? { updatesDue: 0, stale: 0 });
</script>

<template>
  <UCard>
    <ImansSectionHeader :title="t(`${KEY}.mine_title`)">
      <template #actions>
        <UButton
          :label="t(`${KEY}.mine_open`)"
          icon="i-lucide-target"
          color="neutral"
          variant="outline"
          to="/huvela/me/goals"
        />
      </template>
    </ImansSectionHeader>
    <ul
      role="list"
      class="mt-3 flex flex-col gap-1 text-sm"
    >
      <li v-if="counts.updatesDue > 0">
        {{ t(`${KEY}.updates_due`, { count: counts.updatesDue }, counts.updatesDue) }}
      </li>
      <li v-if="counts.stale > 0">
        {{ t(`${KEY}.stale`, { count: counts.stale }, counts.stale) }}
      </li>
    </ul>
  </UCard>
</template>
