<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
/**
 * Certifications and their holdings (`/huvela/learning/certifications`).
 */
definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.nav.certifications' }],
  permission: 'huvela.learning.compliance',
});

const { t } = useI18n();
const date = new Date().toISOString().slice(0, 10);
const query = useHuvelaQuery<{ id: string; title: string; code: string }[]>('/api/huvela/ui/learning/certifications', { query: { date }, isEmpty: rows => !rows.length });
</script>

<template>
  <ImansPage
    id="huvela-learning-certifications"
    width="full"
  >
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-badge-check', title: t('huvela.learning.screen.empty') }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="py-3"
          >
            {{ row.title }}
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
