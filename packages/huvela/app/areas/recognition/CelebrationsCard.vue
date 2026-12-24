<script setup lang="ts">
/** Home card "Celebrations this week": birthdays and work anniversaries of the viewer's colleagues, Monday to Sunday. */
import { computed } from 'vue';
import CelebrationList from './CelebrationList.vue';
import type { CelebrationsView } from './types';

const props = withDefaults(defineProps<{ data?: CelebrationsView | null }>(), { data: null });
const { t } = useI18n();
const items = computed(() => props.data?.items ?? []);
</script>

<template>
  <UCard>
    <ImansSectionHeader :title="t('huvela.recognition.home.title')">
      <template #actions>
        <UButton
          :label="t('huvela.recognition.home.open')"
          icon="i-lucide-hand-heart"
          color="neutral"
          variant="outline"
          to="/huvela/recognition"
        />
      </template>
    </ImansSectionHeader>
    <p
      v-if="items.length === 0"
      class="mt-3 text-sm text-muted"
    >
      {{ t('huvela.recognition.home.none') }}
    </p>
    <CelebrationList
      v-else
      class="mt-3"
      :items="items"
    />
  </UCard>
</template>
