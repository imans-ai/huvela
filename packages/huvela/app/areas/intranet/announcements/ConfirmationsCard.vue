<script setup lang="ts">
/**
 * Home card "Needs your confirmation" (first on a phone): the reader's first pending Read
 * Confirmation Requests by due date, each with the notice its request carries, and the way to the
 * rest under My confirmations.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import ConfirmationNotice from './ConfirmationNotice.vue';
import type { ConfirmationLine } from './types';

const props = withDefaults(defineProps<{ data?: { items: ConfirmationLine[]; total: number } | null }>(), { data: null });
const { t } = useI18n();
const format = useTimeFormat();
const items = computed(() => props.data?.items ?? []);
const more = computed(() => Math.max((props.data?.total ?? 0) - items.value.length, 0));
</script>

<template>
  <UCard>
    <ImansSectionHeader :title="t('huvela.intranet.announcements.home.title')" />
    <ul class="mt-3 flex flex-col gap-3">
      <li
        v-for="item in items"
        :key="item.id"
        class="flex flex-col gap-1"
      >
        <NuxtLink
          :to="`/huvela/feed/${item.id}?notice=1`"
          class="flex min-h-11 flex-col justify-center text-sm"
        >
          <span class="font-medium">{{ item.title }}</span>
          <span class="text-muted">
            {{ t('huvela.intranet.announcements.home.due', { date: format.date(item.dueOn) }) }}<template v-if="item.issuer">
              · {{ item.issuer }}
            </template>
          </span>
        </NuxtLink>
        <ConfirmationNotice
          :shared="item.shared"
          :policy-linked="item.policyLinked"
          compact
        />
      </li>
    </ul>
    <UButton
      v-if="more > 0"
      class="mt-3"
      color="neutral"
      variant="outline"
      to="/huvela/me/confirmations"
      :label="t('huvela.intranet.announcements.home.more', { count: more }, more)"
    />
  </UCard>
</template>
