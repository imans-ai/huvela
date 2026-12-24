<script setup lang="ts">
/** Home card "Important": the important announcements the reader sees, pinned or recent. */
import { computed } from 'vue';
import type { HomeLine } from './types';

const props = withDefaults(defineProps<{ data?: { items: HomeLine[] } | null }>(), { data: null });
const { t } = useI18n();
const items = computed(() => props.data?.items ?? []);
</script>

<template>
  <UCard>
    <ImansSectionHeader :title="t('huvela.intranet.feed.home.important')" />
    <ul class="mt-3 flex flex-col gap-1">
      <li
        v-for="item in items"
        :key="item.id"
      >
        <NuxtLink
          :to="`/huvela/feed/${item.id}`"
          class="flex min-h-11 items-center gap-2 text-sm"
        >
          <UIcon
            :name="item.pinned ? 'i-lucide-pin' : 'i-lucide-megaphone'"
            class="shrink-0 text-warning"
          />
          <span class="font-medium">{{ item.title }}</span>
          <span
            v-if="item.issuer"
            class="text-muted"
          >· {{ item.issuer }}</span>
        </NuxtLink>
      </li>
    </ul>
  </UCard>
</template>
