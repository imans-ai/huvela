<script setup lang="ts">
import { ref } from 'vue';
import { HuvelaRegion, useHuvelaQuery, useScreensFetch } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

interface HealthSummary {
  relationshipId: string;
  needs: { purpose: string; anchor: string; dueOn: string | null; state: string }[];
  exams: { id: string; purpose: string; state: string; dueOn: string; appointment: { at: string; place: string } | null; certificate: boolean; restrictions: { type: string; from: string; until: string | null }[] }[];
  fitness: { value: string; overdue?: boolean };
  custody: { id: string; custodian: string; contact: string; from: string; to: string | null; successor: string | null }[];
}

const { t } = useI18n();
const key = 'huvela.occupational_health.mine';
const format = useTimeFormat();
const fetcher = useScreensFetch();
const query = useHuvelaQuery<HealthSummary[]>('/api/huvela/ui/occupational-health/me', {
  isEmpty: data => data.every(row => !row.exams.length && !row.needs.length && !row.custody.length),
});
const opening = ref<string | null>(null);
const failed = ref<string | null>(null);
const opened = ref<{ id: string; url: string } | null>(null);

async function openCertificate(id: string) {
  opening.value = id;
  failed.value = null;
  opened.value = null;
  try {
    const link = await fetcher(`/api/huvela/ui/occupational-health/me/certificate?id=${encodeURIComponent(id)}`) as { url: string };
    opened.value = { id, url: link.url };
  }
  catch {
    failed.value = id;
  }
  finally {
    opening.value = null;
  }
}
</script>

<template>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-stethoscope', title: t(`${key}.empty`) }"
  >
    <template #default="{ data }">
      <section
        v-for="row in data"
        :key="row.relationshipId"
        class="flex flex-col gap-4"
      >
        <ImansSectionHeader
          :title="t(`${key}.exams`)"
          :description="t(`${key}.fitness.${row.fitness.value}`)"
        />
        <div v-if="row.custody.length">
          <ImansSectionHeader :title="t('huvela.occupational_health.custody.title')" />
          <ul class="divide-y divide-default">
            <li
              v-for="item in row.custody"
              :key="item.id"
              class="py-2"
            >
              <p>{{ item.custodian }} · {{ item.contact }}</p>
              <p class="text-muted">
                {{ format.date(item.from) }}<template v-if="item.to">
                  – {{ format.date(item.to) }}
                </template>
              </p>
              <p v-if="item.successor">
                {{ t('huvela.occupational_health.custody.successor') }}: {{ item.successor }}
              </p>
            </li>
          </ul>
        </div>
        <ul
          role="list"
          class="divide-y divide-default"
        >
          <li
            v-for="need in row.needs"
            :key="`${need.purpose}:${need.anchor}`"
            class="flex min-h-16 flex-col justify-center gap-1 py-3"
          >
            <span class="font-medium">{{ t(`${key}.purpose.${need.purpose}`) }}</span>
            <span class="text-sm text-muted">{{ t(`${key}.state.${need.state}`) }}<template v-if="need.dueOn"> · {{ format.date(need.dueOn) }}</template></span>
          </li>
          <li
            v-for="exam in row.exams"
            :key="exam.id"
            class="flex min-h-16 flex-col items-start gap-2 py-3"
          >
            <span class="font-medium">{{ t(`${key}.purpose.${exam.purpose}`) }}</span>
            <span class="text-sm text-muted">{{ t(`${key}.state.${exam.state}`) }} · {{ format.date(exam.dueOn) }}</span>
            <span v-if="exam.appointment">{{ format.instant(exam.appointment.at) }} · {{ exam.appointment.place }}</span>
            <span
              v-for="restriction in exam.restrictions"
              :key="`${restriction.type}:${restriction.from}`"
            >{{ t(`${key}.restriction.${restriction.type}`) }} · {{ format.date(restriction.from) }}<template v-if="restriction.until"> − {{ format.date(restriction.until) }}</template></span>
            <UButton
              v-if="exam.certificate"
              icon="i-lucide-file-text"
              variant="outline"
              :loading="opening === exam.id"
              :disabled="opening !== null && opening !== exam.id"
              :label="t(`${key}.certificate`)"
              @click="openCertificate(exam.id)"
            />
            <UButton
              v-if="opened?.id === exam.id"
              :to="opened.url"
              target="_blank"
              rel="noopener noreferrer"
              :label="t(`${key}.download`)"
            />
            <UAlert
              v-if="failed === exam.id"
              color="warning"
              :title="t(`${key}.unavailable`)"
            />
          </li>
        </ul>
      </section>
    </template>
  </HuvelaRegion>
</template>
