<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const { t } = useI18n();
interface Job { id: string; title: string; description: string | null }
const jobs = useHuvelaQuery<Job[]>('/api/huvela/ui/career/jobs', { isEmpty: rows => rows.length === 0 });
const from = ref<string>();
const to = ref<string>();
const validFrom = ref('');
const kind = ref<'add' | 'suppress'>('add');
const note = ref('');
const saved = ref(false);
const command = useHuvelaCommand<{ fromJobId: string; toJobId: string; validFrom: string; kind: 'add' | 'suppress'; note: string }, unknown>('POST', '/api/huvela/ui/career/links');
async function save() {
  if (!from.value || !to.value) return;
  saved.value = !!await command.run({ fromJobId: from.value, toJobId: to.value, validFrom: validFrom.value, kind: kind.value, note: note.value });
}
</script>

<template>
  <HuvelaRegion
    :query="jobs"
    :empty="{ icon: 'i-lucide-route', title: t('huvela.career_possibilities.empty') }"
  >
    <template #default="{ data }">
      <h2>{{ t('huvela.career_possibilities.catalogue') }}</h2>
      <ul class="grid gap-3 @3xl:grid-cols-2">
        <li
          v-for="job in data"
          :key="job.id"
          class="rounded-lg border border-default p-4"
        >
          <h3>{{ job.title }}</h3>
          <p v-if="job.description">
            {{ job.description }}
          </p>
        </li>
      </ul>
      <details class="mt-4 space-y-3">
        <summary>{{ t('huvela.career_possibilities.link') }}</summary>
        <UForm
          :state="{ from, to, validFrom, kind, note }"
          class="space-y-3"
          @submit="save"
        >
          <UFormField :label="t('huvela.career_possibilities.from')">
            <USelectMenu
              v-model="from"
              value-key="value"
              :items="data.map(job => ({ value: job.id, label: job.title }))"
            />
          </UFormField>
          <UFormField :label="t('huvela.career_possibilities.to')">
            <USelectMenu
              v-model="to"
              value-key="value"
              :items="data.map(job => ({ value: job.id, label: job.title }))"
            />
          </UFormField>
          <UFormField :label="t('huvela.career_possibilities.starts')">
            <UInput
              v-model="validFrom"
              type="date"
              required
            />
          </UFormField>
          <UFormField :label="t('huvela.career_possibilities.link')">
            <USelect
              v-model="kind"
              :items="(['add', 'suppress'] as const).map((value) => ({ value, label: t(`huvela.career_possibilities.link_kind.${value}`) }))"
            />
          </UFormField>
          <UFormField :label="t('huvela.career_possibilities.note')">
            <UTextarea v-model="note" />
          </UFormField>
          <ImansFormError
            v-if="command.message"
            :message="command.message"
          />
          <p
            v-if="saved"
            role="status"
          >
            {{ t('huvela.career_possibilities.saved') }}
          </p>
          <UButton
            type="submit"
            :disabled="!from || !to || from === to"
            :loading="command.pending"
            :label="t('huvela.career_profile.save')"
          />
        </UForm>
      </details>
    </template>
  </HuvelaRegion>
</template>
