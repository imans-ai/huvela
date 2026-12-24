<script setup lang="ts">
import { CertificationBadge } from '../../../areas/learning';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
/**
 * Training Recognitions to decide (`/huvela/learning/recognitions`).
 */
definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.nav.recognitions' }],
  permission: 'huvela.learning.recognise',
});

const { t } = useI18n();
const query = useHuvelaQuery<{ id: string; certificationCode: string; state: string; evidence: { completedOn: string; note: string } }[]>('/api/huvela/ui/learning/recognitions', { isEmpty: rows => !rows.length });
</script>

<template>
  <ImansPage
    id="huvela-learning-recognitions"
    width="full"
  >
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-award', title: t('huvela.learning.screen.empty') }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="space-y-2 py-3"
          >
            <p>{{ row.certificationCode }} · {{ row.evidence.completedOn }} <CertificationBadge :status="row.state" /></p>
            <p>{{ row.evidence.note }}</p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
