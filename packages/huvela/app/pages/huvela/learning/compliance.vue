<script setup lang="ts">
import { ComplianceMatrix, type MatrixRow } from '../../../areas/learning';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
/**
 * The compliance matrix and its triggers (`/huvela/learning/compliance`).
 */
definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.nav.compliance' }],
  permission: 'huvela.learning.compliance',
});

const { t } = useI18n();
const date = ref(new Date().toISOString().slice(0, 10));
const query = useHuvelaQuery<{ rows: MatrixRow[] }>('/api/huvela/ui/learning/compliance', { query: () => ({ date: date.value }), isEmpty: result => !result.rows.length });
</script>

<template>
  <ImansPage
    id="huvela-learning-compliance"
    width="full"
  >
    <UFormField :label="t('huvela.learning.compliance_view.as_of')">
      <UInput
        v-model="date"
        type="date"
      />
    </UFormField>
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-shield-check', title: t('huvela.learning.screen.empty') }"
    >
      <template #default="{ data }">
        <ComplianceMatrix :rows="data.rows" />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
