<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

const { t } = useI18n();
const query = useHuvelaQuery<{ id: string; state: string; title: string | null }[]>('/api/huvela/ui/learning/catalogue', { isEmpty: rows => !rows.length });
</script>

<template>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-book-open', title: t('huvela.learning.screen.empty') }"
  >
    <template #default="{ data }">
      <ul class="divide-y divide-default">
        <li
          v-for="item in data"
          :key="item.id"
          class="flex min-h-16 items-center justify-between gap-3 py-2"
        >
          <UButton
            variant="link"
            :to="`/huvela/learning/items/${item.id}`"
          >
            {{ item.title ?? t('huvela.learning.screen.discreet') }}
          </UButton>
          <UBadge variant="subtle">
            {{ t(`huvela.learning.state.${item.state}`) }}
          </UBadge>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
