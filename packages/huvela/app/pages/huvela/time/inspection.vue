<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' }, { labelKey: 'huvela.timeclock.breadcrumbs.inspection' }],
  permission: 'huvela.timeclock.inspect',
});

const { t } = useI18n();
const key = 'huvela.timeclock.inspection';
const path = '/api/huvela/ui/worktime/inspection';
const establishmentId = ref<string>();
const timePeriodId = ref<string>();
const options = useHuvelaQuery<{
  items: { id: string; label: string; legalEntityId: string }[];
  periods: { id: string; establishmentId: string | null; legalEntityId: string; startsOn: string; endsOn: string }[];
}>(path, { isEmpty: data => data.items.length === 0 });
const command = useHuvelaCommand<{ establishmentId: string; timePeriodId: string }, {
  artifact: { draft: boolean; exclusions: { relationshipId: string; reason: string }[]; warnings: { code: string }[] };
  manifest: { files: { name: string; sha256: string }[] };
  files: { name: string; sha256: string; content: string }[];
}>('POST', path);
const result = ref<Awaited<ReturnType<typeof command.run>>>();
const places = computed(() => options.data?.items.map(item => ({ value: item.id, label: item.label })) ?? []);
const periods = computed(() => {
  const place = options.data?.items.find(item => item.id === establishmentId.value);
  if (!place) return [];
  return options.data?.periods.filter(period => period.legalEntityId === place.legalEntityId
    && (!period.establishmentId || period.establishmentId === place.id))
    .map(period => ({ value: period.id, label: `${period.startsOn} – ${period.endsOn}` })) ?? [];
});
watch(establishmentId, () => {
  timePeriodId.value = undefined;
});
watch(timePeriodId, () => {
  result.value = undefined;
});

async function generate() {
  if (!establishmentId.value || !timePeriodId.value) return;
  result.value = await command.run({ establishmentId: establishmentId.value, timePeriodId: timePeriodId.value });
}

function download() {
  if (!result.value) return;
  const { manifest, files } = result.value;
  const url = URL.createObjectURL(new Blob([JSON.stringify({ manifest, files })], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `inspection${result.value.artifact.draft ? '-DRAFT' : ''}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
</script>

<template>
  <ImansPage
    id="huvela-time-inspection"
    width="full"
  >
    <HuvelaRegion :query="options">
      <div class="flex flex-col gap-4">
        <form
          class="flex flex-col gap-4"
          @submit.prevent="generate"
        >
          <UFormField :label="t(`${key}.establishment`)">
            <USelect
              v-model="establishmentId"
              :items="places"
            />
          </UFormField>
          <UFormField :label="t(`${key}.period`)">
            <USelect
              v-model="timePeriodId"
              :items="periods"
              :disabled="!establishmentId"
            />
          </UFormField>
          <div>
            <UButton
              type="submit"
              :loading="command.pending"
              :disabled="!timePeriodId"
              :label="t(`${key}.generate`)"
            />
          </div>
        </form>
        <UAlert
          v-if="command.message"
          color="error"
          :title="command.message"
        />
        <template v-if="result">
          <UAlert
            v-if="result.artifact.draft"
            color="warning"
            :title="t(`${key}.draft`)"
          />
          <UAlert
            v-for="warning in [...new Set(result.artifact.warnings.map((row) => row.code))]"
            :key="warning"
            color="warning"
            :title="t(`${key}.warnings.${warning}`)"
          />
          <ul
            v-if="result.artifact.exclusions.length"
            class="flex flex-col gap-2"
          >
            <li
              v-for="row in result.artifact.exclusions"
              :key="row.relationshipId"
            >
              {{ t(`${key}.exclusions.${row.reason}`) }} · {{ row.relationshipId }}
            </li>
          </ul>
          <div>
            <UButton
              icon="i-lucide-download"
              :label="t(`${key}.download`)"
              @click="download"
            />
          </div>
        </template>
      </div>
    </HuvelaRegion>
  </ImansPage>
</template>
