<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ relationshipId: string }>();
const { t, locale } = useI18n();
type Text = Record<string, string>;
interface Job { id: string; title: string; description: string | null }
interface Path {
  id: string; reason: string; note: string | null; job: Job;
  competencies: { id: string; name: Text; state: string; expected: Text | null; assessed: Text | null }[];
  certifications: { title: string; strength: string; state: string }[];
}
const target = ref<string>();
const jobs = useHuvelaQuery<Job[]>('/api/huvela/ui/career/jobs');
const query = useHuvelaQuery<{ currentJob: Job | null; paths: Path[] }>('/api/huvela/ui/career/possibilities', {
  query: () => ({ relationshipId: props.relationshipId, targetJobId: target.value }),
});
const text = (value: Text | null) => value?.[locale.value] ?? Object.values(value ?? {})[0] ?? '';
</script>

<template>
  <div class="space-y-4">
    <p>{{ t('huvela.career_possibilities.promise') }}</p>
    <UFormField :label="t('huvela.career_possibilities.compare')">
      <USelectMenu
        v-model="target"
        value-key="value"
        :items="(jobs.data ?? []).map(job => ({ value: job.id, label: job.title }))"
      />
      <UButton
        v-if="target"
        class="min-h-16"
        variant="ghost"
        :label="t('huvela.career_possibilities.reset')"
        @click="target = undefined"
      />
    </UFormField>
    <HuvelaRegion :query="query">
      <template #default="{ data }">
        <div class="grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <UCard
            v-if="data.currentJob"
            class="self-start"
          >
            <p class="text-muted">
              {{ t('huvela.career_possibilities.current') }}
            </p>
            <h3>{{ data.currentJob.title }}</h3>
          </UCard>
          <div class="space-y-4 @3xl:border-s @3xl:border-default @3xl:ps-4">
            <p v-if="!data.paths.length">
              {{ t('huvela.career_possibilities.empty') }}
            </p>
            <UCard
              v-for="path in data.paths"
              :key="path.id"
            >
              <p class="text-muted">
                {{ t(`huvela.career_possibilities.reason.${path.reason}`) }}
              </p>
              <h3>{{ path.job.title }}</h3>
              <p v-if="path.job.description">
                {{ path.job.description }}
              </p>
              <p v-if="path.note">
                {{ path.note }}
              </p>
              <ul class="mt-3 space-y-2">
                <li
                  v-for="entry in path.competencies"
                  :key="entry.id"
                >
                  <strong>{{ text(entry.name) }}</strong> — {{ t(`huvela.career_possibilities.standing.${entry.state}`) }}
                  <span v-if="entry.state === 'not_met' && entry.expected && entry.assessed">{{ t('huvela.career_possibilities.levels', { expected: text(entry.expected), assessed: text(entry.assessed) }) }}</span>
                </li>
                <li
                  v-for="item in path.certifications"
                  :key="item.title"
                >
                  <strong>{{ item.title }}</strong> — {{ t(`huvela.career_possibilities.certification.${item.state}`) }}
                </li>
              </ul>
            </UCard>
          </div>
        </div>
      </template>
    </HuvelaRegion>
  </div>
</template>
