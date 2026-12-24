<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
/**
 * Learning Requests (`/huvela/learning/requests`).
 */
definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.nav.requests' }],
  permission: 'huvela.learning.view',
});

const { t } = useI18n();
const requests = useHuvelaQuery<{ id: string; state: string }[]>('/api/huvela/ui/learning/requests', { isEmpty: data => !data.length });
</script>

<template>
  <ImansPage
    id="huvela-learning-requests"
    width="full"
  >
    <HuvelaRegion
      :query="requests"
      :empty="{ icon: 'i-lucide-inbox', title: t('huvela.learning.screen.empty') }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="min-h-16 py-3"
          >
            <UBadge
              color="neutral"
              variant="subtle"
            >
              {{ t(`huvela.learning.delivery.states.${row.state}`) }}
            </UBadge>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
