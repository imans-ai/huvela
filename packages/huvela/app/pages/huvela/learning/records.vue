<script setup lang="ts">
import { useTimeFormat } from '../../../kernel/time';
import { CertificateViewer } from '../../../areas/learning';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

definePageMeta({ layout: 'shell', section: 'talent', permission: 'huvela.learning.view',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.nav.records' }],
});

interface TrainingRecord {
  id: string;
  completedOn?: string;
  sessionId?: string | null;
  snapshot?: { outcome: string; discreet: boolean; title?: string; personName?: string; technicalResponsible?: unknown; incompleteForInspection?: boolean };
}

const { t } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const recordId = typeof route.query.recordId === 'string' ? route.query.recordId : undefined;
const selected = ref(recordId);
const query = useHuvelaQuery<TrainingRecord[]>('/api/huvela/ui/learning/records', { query: { recordId }, isEmpty: rows => !rows.length });
</script>

<template>
  <ImansPage
    id="huvela-learning-records"
    width="full"
  >
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-file-check', title: t('huvela.learning.screen.empty') }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="space-y-2 py-4"
          >
            <h2>{{ row.snapshot?.title ?? t('huvela.learning.screen.discreet') }}</h2>
            <p v-if="row.snapshot?.personName">
              {{ row.snapshot.personName }}
            </p>
            <p v-if="row.completedOn">
              {{ format.date(row.completedOn) }} · {{ t(`huvela.learning.state.${row.snapshot?.outcome ?? 'unknown'}`) }}
            </p>
            <p
              v-if="row.snapshot?.incompleteForInspection"
              class="text-muted"
            >
              {{ t('huvela.learning.screen.incomplete_evidence') }}
            </p>
            <UButton
              v-if="row.sessionId && row.snapshot?.title && row.snapshot.outcome !== 'failed'"
              variant="outline"
              :aria-expanded="selected === row.id"
              @click="selected = selected === row.id ? undefined : row.id"
            >
              {{ t('huvela.learning.screen.certificate') }}
            </UButton>
            <CertificateViewer
              v-if="selected === row.id"
              :record-id="row.id"
              :technical-responsible="!!row.snapshot?.technicalResponsible"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
