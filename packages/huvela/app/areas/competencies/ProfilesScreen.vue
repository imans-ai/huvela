<script setup lang="ts">
/**
 * The expected levels page body (`/huvela/competencies/profiles`): every scope's expected levels on
 * a date (the Organization, people who lead others, Job Families, Job Levels, a family at one
 * level, each Job), with what changes next, and beside it the profile one Job resolves to, each
 * level with the scope it came from and the scopes it overrides. Those who manage the library
 * create a scope's profile or change it from a date.
 */
import { computed, ref } from 'vue';
import { JobPicker } from '../org';
import { HuvelaRegion } from '../../kernel/screens';
import ProfileRowsForm from './ProfileRowsForm.vue';
import JobProfilePanel from './JobProfilePanel.vue';
import { type Profile, localized } from './model';
import { useCompetencyLibrary, useCompetencyProfiles } from './queries';

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.competencies.manage'));

const on = computed({
  get: () => (typeof route.query.on === 'string' ? route.query.on : ''),
  set: (value: string) => void router.replace({ query: { ...route.query, on: value || undefined } }),
});
const profiles = useCompetencyProfiles(on);
const library = useCompetencyLibrary();
const readOn = computed(() => on.value || profiles.data?.[0]?.on || new Date().toISOString().slice(0, 10));

const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string) => dateFormat.value.format(new Date(`${date}T00:00:00Z`));

const jobId = ref('');
const leads = ref(false);

const formOpen = ref(false);
const editing = ref<Profile | null>(null);
function openForm(profile: Profile | null) {
  editing.value = profile;
  formOpen.value = true;
}

function scopeTitle(profile: Profile): string {
  const kind = t(`huvela.competencies.scopes.${profile.scope.kind}`);
  return profile.scope.label ? `${kind}: ${profile.scope.label}` : kind;
}
</script>

<template>
  <div>
    <ImansToolbar>
      <template #filters>
        <div class="flex flex-wrap items-center gap-3">
          <label
            for="competency-profiles-on"
            class="text-sm text-muted"
          >
            {{ t('huvela.competencies.profiles.as_of') }}
          </label>
          <UInput
            id="competency-profiles-on"
            :model-value="readOn"
            type="date"
            @update:model-value="on = String($event)"
          />
        </div>
      </template>
      <template #actions>
        <UButton
          v-if="canManage"
          :label="t('huvela.competencies.profiles.new')"
          icon="i-lucide-plus"
          color="primary"
          @click="openForm(null)"
        />
      </template>
    </ImansToolbar>
    <div class="grid grid-cols-1 gap-6 @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <HuvelaRegion
        :query="profiles"
        :empty="{ icon: 'i-lucide-target', title: t('huvela.competencies.profiles.empty.title'), description: t('huvela.competencies.profiles.empty.description') }"
      >
        <template #default="{ data }">
          <div class="flex flex-col gap-4">
            <section
              v-for="profile in data"
              :key="profile.id"
              class="flex flex-col gap-2 rounded-md border border-default p-4"
            >
              <ImansSectionHeader
                :title="scopeTitle(profile)"
                :description="profile.from ? t('huvela.competencies.profiles.since', { date: formatDate(profile.from) }) : t('huvela.competencies.profiles.not_yet')"
                :level="2"
              >
                <template #actions>
                  <UButton
                    v-if="canManage"
                    :label="t('huvela.competencies.profiles.edit')"
                    icon="i-lucide-pencil"
                    color="neutral"
                    variant="outline"
                    @click="openForm(profile)"
                  />
                </template>
              </ImansSectionHeader>
              <UBadge
                v-if="profile.nextChangeOn"
                :label="t('huvela.competencies.profiles.changes_on', { date: formatDate(profile.nextChangeOn) })"
                icon="i-lucide-calendar-clock"
                color="info"
                variant="subtle"
                class="self-start"
              />
              <p
                v-if="profile.rows.length === 0"
                class="text-sm text-muted"
              >
                {{ t('huvela.competencies.profiles.no_rows') }}
              </p>
              <ul
                v-else
                class="flex flex-col divide-y divide-default"
              >
                <li
                  v-for="row in profile.rows"
                  :key="row.competencyId"
                  class="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <ULink
                    :to="`/huvela/competencies/${row.competencyId}`"
                    class="font-medium"
                  >
                    {{ localized(row.name, locale) }}
                  </ULink>
                  <span class="text-sm text-muted">
                    {{ t('huvela.competencies.levels.numbered', { level: row.expectedLevel, name: localized(row.levelName, locale) }) }}
                  </span>
                </li>
              </ul>
            </section>
          </div>
        </template>
      </HuvelaRegion>
      <section
        class="flex flex-col gap-3 rounded-md border border-default p-4"
        :aria-label="t('huvela.competencies.profiles.resolved.title')"
      >
        <ImansSectionHeader
          :title="t('huvela.competencies.profiles.resolved.title')"
          :description="t('huvela.competencies.profiles.resolved.description')"
          :level="2"
        />
        <UFormField
          name="jobId"
          :label="t('huvela.competencies.profiles.form.job')"
        >
          <JobPicker
            v-model="jobId"
            :on="readOn"
          />
        </UFormField>
        <USwitch
          v-model="leads"
          :label="t('huvela.competencies.profiles.resolved.leads')"
        />
        <JobProfilePanel
          v-if="jobId"
          :key="jobId"
          :job-id="jobId"
          :on="readOn"
          :leads="leads"
        />
        <p
          v-else
          class="text-sm text-muted"
        >
          {{ t('huvela.competencies.profiles.resolved.pick_job') }}
        </p>
      </section>
    </div>
    <ProfileRowsForm
      v-model:open="formOpen"
      :profile="editing"
      :competencies="library.data?.competencies ?? []"
      :on="readOn"
      @saved="profiles.refresh()"
    />
  </div>
</template>
