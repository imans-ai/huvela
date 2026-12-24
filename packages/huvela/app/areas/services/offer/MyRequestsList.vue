<script setup lang="ts">
/**
 * My requests: one large row per request, whichever area holds it, with its name, the area, its
 * reference and its state in words (the colour only repeats the label). A restricted row shows only
 * "Confidential request" and its reference, as the server sent it. Phone first: one column, rows at
 * least `min-h-16`, no table.
 */
import { stateColor, textOf } from './labels';
import type { MyRequestView } from './types';

defineProps<{ items: readonly MyRequestView[] }>();

const { t } = useI18n();
const format = useImansFormat();
const title = (item: MyRequestView) => textOf(item.title, (key, params) => (params ? t(key, params) : t(key)));
</script>

<template>
  <ul
    role="list"
    class="grid grid-cols-1 gap-3"
  >
    <li
      v-for="item in items"
      :key="item.key"
    >
      <NuxtLink
        :to="item.to"
        class="flex min-h-16 flex-col gap-3 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors @3xl:flex-row @3xl:items-center"
      >
        <span class="flex min-w-0 flex-1 items-start gap-4">
          <UIcon
            :name="item.restricted ? 'i-lucide-lock' : 'i-lucide-ticket'"
            class="mt-0.5 size-6 shrink-0 text-dimmed"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1">
            <span class="block font-heading text-base font-medium text-highlighted">
              {{ title(item) }}
            </span>
            <span class="mt-1 block text-sm text-muted">
              {{ t(item.sourceLabelKey) }}<template v-if="item.reference && !item.restricted">
                · {{ t('huvela.services.offer.my_requests.reference', { reference: item.reference }) }}
              </template>
              · {{ t('huvela.services.offer.my_requests.updated', { date: format.date(item.updatedAt) }) }}
            </span>
          </span>
        </span>
        <span class="flex flex-wrap gap-2 self-start @3xl:self-center">
          <UBadge
            :label="t(`huvela.services.offer.states.${item.state}`)"
            :color="stateColor(item.state)"
            variant="subtle"
          />
        </span>
      </NuxtLink>
    </li>
  </ul>
</template>
