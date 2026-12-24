<script setup lang="ts">
/**
 * One Job as of the date the page reads: its code, title, description, whether a Function may
 * reference it, its Legal Entity restriction, its pack attributes, and the history of its versions
 * with what each one changed. Editing opens `JobForm`; stopping it opens `DatedActionForm`. In the
 * typical next Jobs beside the family, level and structured description, "typical" is a possible
 * comparison, never a promised route.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import DatedActionForm from './DatedActionForm.vue';
import JobForm from './JobForm.vue';
import VersionHistory from './VersionHistory.vue';
import { type JobDetail as JobDetailView, type JobHistoryRow, jobChanges } from './model';
import { useJob, useJobArchitecture } from './queries';

const props = defineProps<{
  jobId: string;
  on: string;
  canManage: boolean;
}>();
const emit = defineEmits<{ changed: [] }>();

const { t, locale } = useI18n();
const job = useJob(() => props.jobId, () => props.on);
const architecture = useJobArchitecture(() => props.jobId, () => props.on);
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));

const editOpen = ref(false);
const deactivateOpen = ref(false);

async function saved() {
  await job.refresh();
  await architecture.refresh();
  emit('changed');
}

const attributes = (detail: JobDetailView) => Object.entries(detail.current?.packData ?? {})
  .flatMap(([pack, part]) => Object.entries(part).map(([key, value]) => ({ key: `${pack}.${key}`, label: `${pack.toUpperCase()} · ${key}`, value: String(value) })));

function changeSummary(row: JobHistoryRow, previous: JobHistoryRow | null): string {
  if (previous === null) return t('huvela.org.structure.jobs.history.created');
  const changes = jobChanges(previous, row);
  if (changes.length === 0) return t('huvela.org.structure.jobs.history.no_change');
  return changes.map((change) => {
    switch (change) {
      case 'title':
        return t('huvela.org.structure.jobs.history.retitled', { from: previous.title, to: row.title });
      case 'description':
        return t('huvela.org.structure.jobs.history.described');
      case 'function':
        return row.usableAsFunction ? t('huvela.org.structure.jobs.history.function_on') : t('huvela.org.structure.jobs.history.function_off');
      case 'visibility':
        return row.internallyVisible ? t('huvela.org.structure.jobs.history.shown') : t('huvela.org.structure.jobs.history.hidden');
      case 'architecture':
        return t('huvela.org.structure.jobs.history.architecture');
      case 'job_description':
        return t('huvela.org.structure.jobs.history.job_description');
      default:
        return t('huvela.org.structure.jobs.history.attributes');
    }
  }).join(' · ');
}
</script>

<template>
  <HuvelaRegion
    :query="job"
    :not-found="{ icon: 'i-lucide-briefcase', title: t('huvela.org.structure.jobs.not_found.title'), description: t('huvela.org.structure.jobs.not_found.description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <section>
          <ImansSectionHeader
            :title="data.current?.title ?? data.history.at(-1)?.title ?? data.code"
            :description="data.code"
          >
            <template
              v-if="canManage && data.current && data.deactivatedOn === null"
              #actions
            >
              <div class="flex flex-wrap gap-2">
                <UButton
                  :label="t('huvela.org.structure.jobs.edit')"
                  icon="i-lucide-pencil"
                  color="neutral"
                  variant="outline"
                  @click="editOpen = true"
                />
                <UButton
                  :label="t('huvela.org.structure.jobs.deactivate')"
                  icon="i-lucide-archive"
                  color="neutral"
                  variant="outline"
                  @click="deactivateOpen = true"
                />
              </div>
            </template>
          </ImansSectionHeader>
          <p
            v-if="!data.current"
            class="mb-3 text-sm text-muted"
          >
            {{ data.knownFrom ? t('huvela.org.structure.jobs.not_yet', { date: formatDate(data.knownFrom) }) : '' }}
          </p>
          <p
            v-if="data.current?.description"
            class="mb-4 text-sm text-default"
          >
            {{ data.current.description }}
          </p>
          <dl class="grid grid-cols-1 gap-x-6 gap-y-3 text-sm @md:grid-cols-2">
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.structure.jobs.fields.usable_as_function') }}
              </dt>
              <dd class="text-highlighted">
                {{ data.current?.usableAsFunction ? t('huvela.org.structure.yes') : t('huvela.org.structure.no') }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.structure.jobs.fields.internally_visible') }}
              </dt>
              <dd class="text-highlighted">
                {{ data.current?.internallyVisible ? t('huvela.org.structure.yes') : t('huvela.org.structure.no') }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.structure.fields.legal_entity_restriction') }}
              </dt>
              <dd class="text-highlighted">
                {{ data.legalEntityName ?? t('huvela.org.structure.fields.any_legal_entity') }}
              </dd>
            </div>
            <div v-if="data.knownFrom">
              <dt class="text-muted">
                {{ t('huvela.org.structure.jobs.fields.offered_from') }}
              </dt>
              <dd class="text-highlighted">
                {{ formatDate(data.knownFrom) }}
              </dd>
            </div>
            <div v-if="data.deactivatedOn">
              <dt class="text-muted">
                {{ t('huvela.org.structure.jobs.fields.deactivated_on') }}
              </dt>
              <dd class="text-highlighted">
                {{ formatDate(data.deactivatedOn) }}
              </dd>
            </div>
            <div
              v-for="item in attributes(data)"
              :key="item.key"
            >
              <dt class="text-muted">
                {{ item.label }}
              </dt>
              <dd class="text-highlighted">
                {{ item.value }}
              </dd>
            </div>
          </dl>
        </section>
        <section v-if="architecture.data && (architecture.data.family || architecture.data.level || data.current?.summary || (data.current?.responsibilities.length ?? 0) > 0)">
          <ImansSectionHeader
            :title="t('huvela.org.structure.architecture.title')"
            :level="3"
          />
          <dl class="grid grid-cols-1 gap-x-6 gap-y-3 text-sm @md:grid-cols-2">
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.structure.architecture.family') }}
              </dt>
              <dd class="text-highlighted">
                {{ architecture.data.family
                  ? [architecture.data.family.group?.name, architecture.data.family.name].filter(Boolean).join(' › ')
                  : t('huvela.org.structure.architecture.no_family') }}
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t('huvela.org.structure.architecture.level') }}
              </dt>
              <dd class="text-highlighted">
                {{ architecture.data.level
                  ? `${architecture.data.level.name} · ${t(`huvela.org.structure.architecture.tracks.${architecture.data.level.track}`)}`
                  : t('huvela.org.structure.architecture.no_level') }}
              </dd>
            </div>
          </dl>
          <div
            v-if="data.current?.summary || (data.current?.responsibilities.length ?? 0) > 0"
            class="mt-4 flex flex-col gap-2 text-sm"
          >
            <p v-if="data.current?.summary">
              {{ data.current.summary }}
            </p>
            <ul
              v-if="(data.current?.responsibilities.length ?? 0) > 0"
              class="list-disc pl-5"
            >
              <li
                v-for="(line, index) in data.current?.responsibilities ?? []"
                :key="index"
              >
                {{ line }}
              </li>
            </ul>
            <p
              v-if="data.current?.workingConditions"
              class="text-muted"
            >
              {{ data.current.workingConditions }}
            </p>
          </div>
          <div
            v-if="architecture.data.typicalNext.length > 0"
            class="mt-4"
          >
            <p class="text-sm text-muted">
              {{ t('huvela.org.structure.architecture.typical_next') }}
            </p>
            <ul class="mt-1 flex flex-col gap-1 text-sm">
              <li
                v-for="next in architecture.data.typicalNext"
                :key="next.jobId"
              >
                {{ next.title }} · {{ next.levelName }}
              </li>
            </ul>
          </div>
        </section>
        <section>
          <ImansSectionHeader
            :title="t('huvela.org.structure.versions.title')"
            :description="t('huvela.org.structure.versions.description')"
            :level="3"
          />
          <VersionHistory
            :rows="data.history"
            :on="data.on"
          >
            <template #version="{ row, previous }">
              <p>{{ changeSummary(row, previous) }}</p>
              <p class="text-muted">
                {{ [row.title, row.usableAsFunction ? t('huvela.org.structure.jobs.function_badge') : null].filter(Boolean).join(' · ') }}
              </p>
            </template>
          </VersionHistory>
        </section>
        <JobForm
          v-model:open="editOpen"
          :job="data.current"
          :on="data.on"
          @saved="saved"
        />
        <DatedActionForm
          v-model:open="deactivateOpen"
          action="deactivate_job"
          :record="data.current ? { id: data.id, version: data.version, name: data.current.title } : null"
          :today="data.on"
          @done="saved"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
