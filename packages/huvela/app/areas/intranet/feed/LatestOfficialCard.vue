<script setup lang="ts">
/** Home card "Latest official": the three newest announcements the reader sees, with a link to the Official list. */
import { computed } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import type { HomeLine } from './types';

const props = withDefaults(defineProps<{ data?: { items: HomeLine[] } | null }>(), { data: null });
const { t } = useI18n();
const format = useTimeFormat();
const items = computed(() => props.data?.items ?? []);
</script>

<template>
  <UCard>
    <ImansSectionHeader :title="t('huvela.intranet.feed.home.latest_official')">
      <template #actions>
        <UButton
          :label="t('huvela.intranet.feed.home.open')"
          icon="i-lucide-newspaper"
          color="neutral"
          variant="outline"
          to="/huvela/feed?tab=official"
        />
      </template>
    </ImansSectionHeader>
    <p
      v-if="items.length === 0"
      class="mt-3 text-sm text-muted"
    >
      {{ t('huvela.intranet.feed.home.none') }}
    </p>
    <ul class="mt-3 flex flex-col gap-1">
      <li
        v-for="item in items"
        :key="item.id"
      >
        <NuxtLink
          :to="`/huvela/feed/${item.id}`"
          class="flex min-h-11 flex-col justify-center text-sm"
        >
          <span class="font-medium">{{ item.title }}</span>
          <span class="text-muted">{{ [item.issuer, format.instant(item.publishedAt, { dateStyle: 'medium' })].filter(Boolean).join(' · ') }}</span>
        </NuxtLink>
      </li>
    </ul>
  </UCard>
</template>
