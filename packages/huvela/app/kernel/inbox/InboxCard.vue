<script setup lang="ts">
/**
 * Home's Inbox card: how many items wait for the viewer, how many are overdue, and the first few in
 * Inbox order, each a link to where it is acted on. The full list is the Inbox page.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../time';
import { type InboxCardData, KIND_ICONS, dueColor, dueText, itemTitle } from './forms';

const props = withDefaults(defineProps<{ data?: InboxCardData | null }>(), { data: null });

const { t } = useI18n();
const format = useTimeFormat();
const translate = (key: string, params?: Record<string, unknown>) => (params ? t(key, params) : t(key));
const total = computed(() => props.data?.total ?? 0);
const overdue = computed(() => props.data?.overdue ?? 0);
const items = computed(() => props.data?.items ?? []);
const due = (item: InboxCardData['items'][number]) => dueText(item, translate, date => format.date(date));
</script>

<template>
  <UCard>
    <ImansSectionHeader
      :title="t('huvela.inbox.home.title')"
      :description="total > 0 ? t('huvela.inbox.home.waiting', { count: total }) : t('huvela.inbox.home.nothing')"
    >
      <template #actions>
        <UButton
          :label="t('huvela.inbox.home.open')"
          icon="i-lucide-inbox"
          color="neutral"
          variant="outline"
          to="/huvela/inbox"
        />
      </template>
    </ImansSectionHeader>
    <p
      v-if="overdue > 0"
      class="mt-2 text-sm text-error"
    >
      {{ t('huvela.inbox.home.overdue', { count: overdue }) }}
    </p>
    <ul
      v-if="items.length > 0"
      role="list"
      class="mt-3 flex flex-col gap-2"
    >
      <li
        v-for="item in items"
        :key="item.id"
      >
        <NuxtLink
          :to="item.link"
          class="flex min-h-12 items-center gap-3 rounded-md px-2 py-2 hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
        >
          <UIcon
            :name="KIND_ICONS[item.kind]"
            class="size-5 shrink-0 text-muted"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 truncate text-sm text-highlighted">
            <span class="sr-only">{{ t(`huvela.inbox.kinds.${item.kind}`) }}: </span>{{ itemTitle(item, translate) }}
          </span>
          <UBadge
            v-if="item.dueOn"
            :label="due(item)"
            :color="dueColor(item.due)"
            variant="subtle"
          />
        </NuxtLink>
      </li>
    </ul>
  </UCard>
</template>
