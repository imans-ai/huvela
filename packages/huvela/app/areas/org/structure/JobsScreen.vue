<script setup lang="ts">
/**
 * The Jobs page body: the Job catalogue as of a date beside the selected Job's detail and history
 * (stacked on a phone), a search over titles and codes, and the create form. The date and the
 * selected Job live in the address (`?on=`, `?job=`).
 */
import { computed, nextTick, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import JobDetail from './JobDetail.vue';
import JobForm from './JobForm.vue';
import type { JobDetail as JobDetailView } from './model';
import { useJobs } from './queries';

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.org.manage'));

const queryText = (key: string) => (typeof route.query[key] === 'string' ? route.query[key] as string : '');
const on = computed({
  get: () => queryText('on'),
  set: (value: string) => void router.replace({ query: { ...route.query, on: value || undefined } }),
});
const selected = computed<string | null>({
  get: () => queryText('job') || null,
  set: (value: string | null) => void router.replace({ query: { ...route.query, job: value ?? undefined } }),
});

const search = ref('');
const showInactive = ref(false);
/** The internal visibility filter: every Job, or only those shown or hidden. */
type VisibilityFilter = 'all' | 'visible' | 'hidden';
const visibility = ref<VisibilityFilter>('all');
const visibilityItems = computed(() => [
  { value: 'all' as const, label: t('huvela.org.structure.jobs.visibility.all') },
  { value: 'visible' as const, label: t('huvela.org.structure.jobs.visibility.visible') },
  { value: 'hidden' as const, label: t('huvela.org.structure.jobs.visibility.hidden') },
]);
const jobs = useJobs(() => ({
  on: on.value,
  includeInactive: showInactive.value,
  internallyVisible: visibility.value === 'all' ? null : visibility.value === 'visible',
}));
const filtered = computed(() => showInactive.value || visibility.value !== 'all');
const emptyState = computed(() => (visibility.value === 'all'
  ? { icon: 'i-lucide-briefcase', title: t('huvela.org.structure.jobs.empty.title'), description: t('huvela.org.structure.jobs.empty.description') }
  : { icon: 'i-lucide-eye-off', title: t('huvela.org.structure.jobs.visibility.empty_title'), description: t('huvela.org.structure.jobs.visibility.empty_description') }));
const readOn = computed(() => on.value || jobs.data?.[0]?.on || new Date().toISOString().slice(0, 10));
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const shown = computed(() => {
  const query = fold(search.value.trim());
  return (jobs.data ?? []).filter(job => query === '' || fold(`${job.title} ${job.code}`).includes(query));
});
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));

watch(() => jobs.data, (data) => {
  if (data && !selected.value && data[0]) selected.value = data[0].id;
});

const detail = ref<HTMLElement | null>(null);
async function select(id: string) {
  selected.value = id;
  await nextTick();
  detail.value?.scrollIntoView({ block: 'nearest' });
}

const createOpen = ref(false);
async function created(job: JobDetailView) {
  await jobs.refresh();
  selected.value = job.id;
}
</script>

<template>
  <div>
    <ImansToolbar
      v-model:search="search"
      :search-placeholder="t('huvela.org.structure.jobs.search')"
      :hidden="jobs.status === 'empty' && !filtered"
    >
      <template #filters>
        <div class="flex flex-wrap items-center gap-3">
          <label
            for="org-jobs-on"
            class="text-sm text-muted"
          >
            {{ t('huvela.org.structure.as_of') }}
          </label>
          <UInput
            id="org-jobs-on"
            :model-value="readOn"
            type="date"
            @update:model-value="on = String($event)"
          />
          <USelect
            v-model="visibility"
            :items="visibilityItems"
            :aria-label="t('huvela.org.structure.jobs.visibility.label')"
          />
          <USwitch
            v-model="showInactive"
            :label="t('huvela.org.structure.show_inactive')"
          />
        </div>
      </template>
      <template #actions>
        <UButton
          v-if="canManage"
          :label="t('huvela.org.structure.jobs.new')"
          icon="i-lucide-plus"
          color="primary"
          @click="createOpen = true"
        />
      </template>
    </ImansToolbar>

    <ImansEmptyState
      v-if="jobs.status === 'empty' && !filtered"
      icon="i-lucide-briefcase"
      :heading-level="2"
      :title="t('huvela.org.structure.jobs.empty.title')"
      :description="canManage ? t('huvela.org.structure.jobs.empty.description_manage') : t('huvela.org.structure.jobs.empty.description')"
      :action-label="canManage ? t('huvela.org.structure.jobs.empty.action') : undefined"
      @action="createOpen = true"
    />
    <HuvelaRegion
      v-else
      :query="jobs"
      :empty="emptyState"
    >
      <template #default>
        <div class="grid grid-cols-1 gap-6 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <section
            class="min-w-0 rounded-md border border-default p-2"
            :aria-label="t('huvela.org.structure.jobs.list_label')"
          >
            <ImansNoResults
              v-if="shown.length === 0"
              @clear-filters="search = ''"
            />
            <ul
              v-else
              class="flex flex-col"
            >
              <li
                v-for="job in shown"
                :key="job.id"
              >
                <UButton
                  color="neutral"
                  variant="ghost"
                  class="min-h-12 w-full justify-start"
                  :class="selected === job.id ? 'bg-elevated' : ''"
                  :aria-current="selected === job.id ? 'true' : undefined"
                  @click="select(job.id)"
                >
                  <span class="flex min-w-0 flex-1 flex-col text-start">
                    <span class="truncate font-medium text-highlighted">
                      {{ job.title }}
                    </span>
                    <span class="truncate text-xs text-muted">
                      {{ [job.code, job.legalEntityName].filter(Boolean).join(' · ') }}
                    </span>
                  </span>
                  <UBadge
                    v-if="job.usableAsFunction"
                    :label="t('huvela.org.structure.jobs.function_badge')"
                    color="info"
                    variant="subtle"
                  />
                  <UBadge
                    v-if="!job.internallyVisible"
                    :label="t('huvela.org.structure.jobs.hidden_badge')"
                    color="neutral"
                    variant="subtle"
                  />
                  <UBadge
                    v-if="!job.active"
                    :label="t('huvela.org.structure.inactive')"
                    color="neutral"
                    variant="subtle"
                  />
                  <UIcon
                    v-if="job.nextChangeOn"
                    name="i-lucide-calendar-clock"
                    class="size-4 shrink-0 text-info"
                    :aria-label="t('huvela.org.structure.jobs.changes_on', { date: formatDate(job.nextChangeOn) })"
                  />
                </UButton>
              </li>
            </ul>
          </section>
          <section
            ref="detail"
            class="min-w-0 scroll-mt-4"
            :aria-label="t('huvela.org.structure.jobs.detail_label')"
          >
            <JobDetail
              v-if="selected"
              :key="selected"
              :job-id="selected"
              :on="readOn"
              :can-manage="canManage"
              @changed="jobs.refresh()"
            />
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <JobForm
      v-model:open="createOpen"
      :on="readOn"
      @saved="created"
    />
  </div>
</template>
