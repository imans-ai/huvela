<script setup lang="ts">
/**
 * Home's "For you now" block: the few things that need the viewer now, from every module that
 * registered a source, dated ones first. Each is a link to where it is acted on.
 */
import { useTimeFormat } from '../time';
import { type ForYouData, textOf } from './for-you';

defineProps<{ data: ForYouData }>();

const { t } = useI18n();
const format = useTimeFormat();
const translate = (key: string, params?: Record<string, unknown>) => (params ? t(key, params) : t(key));
</script>

<template>
  <UCard>
    <ImansSectionHeader
      :title="t('huvela.nav.for_you.title')"
      :description="data.items.length > 0 ? t('huvela.nav.for_you.description', { count: data.items.length }) : t('huvela.nav.for_you.nothing')"
    />
    <ul
      v-if="data.items.length > 0"
      role="list"
      class="flex flex-col gap-2"
    >
      <li
        v-for="item in data.items"
        :key="`${item.source}:${item.href}:${item.due ?? ''}`"
      >
        <NuxtLink
          :to="item.href"
          class="flex min-h-12 items-center gap-3 rounded-md px-2 py-2 hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
        >
          <span class="min-w-0 flex-1 truncate text-sm text-highlighted">
            {{ textOf(item.title, translate) }}
          </span>
          <UBadge
            v-if="item.due"
            :label="t('huvela.nav.for_you.due', { date: format.date(item.due) })"
            color="neutral"
            variant="subtle"
          />
        </NuxtLink>
      </li>
    </ul>
    <UAlert
      v-if="data.incomplete"
      class="mt-3"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :description="t('huvela.nav.for_you.incomplete')"
    />
  </UCard>
</template>
