<script setup lang="ts">
/**
 * The Proficiency Scales page body (`/huvela/competencies/scales`): each family with its latest
 * version's levels and anchors, its earlier versions and which of them are comparable, and, for
 * those who manage the library, publishing a new family or the next version of one.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../kernel/screens';
import ScaleForm from './ScaleForm.vue';
import { type ScaleFamily, type ScaleVersion, localized } from './model';
import { useProficiencyScales } from './queries';

const { t, locale } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.competencies.manage'));
const scales = useProficiencyScales();

const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium' }));
const formatInstant = (instant: string) => dateFormat.value.format(new Date(instant));

const latestOf = (family: ScaleFamily): ScaleVersion | null => family.versions.find(version => version.latest) ?? family.versions[0] ?? null;

const formOpen = ref(false);
const formLatest = ref<ScaleVersion | null>(null);
function openForm(latest: ScaleVersion | null) {
  formLatest.value = latest;
  formOpen.value = true;
}
</script>

<template>
  <div>
    <ImansToolbar :hidden="!canManage">
      <template #actions>
        <UButton
          v-if="canManage"
          :label="t('huvela.competencies.scales.new')"
          icon="i-lucide-plus"
          color="primary"
          @click="openForm(null)"
        />
      </template>
    </ImansToolbar>
    <HuvelaRegion
      :query="scales"
      :empty="{ icon: 'i-lucide-ruler', title: t('huvela.competencies.scales.empty.title'), description: canManage ? t('huvela.competencies.scales.empty.description_manage') : t('huvela.competencies.scales.empty.description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <section
            v-for="family in data"
            :key="family.family"
            class="flex flex-col gap-3 rounded-md border border-default p-4"
          >
            <ImansSectionHeader
              :title="localized(latestOf(family)?.name, locale)"
              :description="t('huvela.competencies.scales.family_line', { family: family.family, count: family.versions.length })"
              :level="2"
            >
              <template #actions>
                <UButton
                  v-if="canManage"
                  :label="t('huvela.competencies.scales.next_version')"
                  icon="i-lucide-file-plus"
                  color="neutral"
                  variant="outline"
                  @click="openForm(latestOf(family))"
                />
              </template>
            </ImansSectionHeader>
            <ol class="flex flex-col divide-y divide-default">
              <li
                v-for="level in latestOf(family)?.levels ?? []"
                :key="level.level"
                class="flex flex-col gap-1 py-2"
              >
                <span class="font-medium text-highlighted">
                  {{ t('huvela.competencies.levels.numbered', { level: level.level, name: localized(level.name, locale) }) }}
                </span>
                <span class="text-sm text-muted">{{ localized(level.anchor, locale) }}</span>
              </li>
            </ol>
            <ul class="flex flex-col gap-1 text-sm">
              <li
                v-for="version in family.versions"
                :key="version.id"
                class="flex flex-wrap items-center gap-2"
              >
                <span>{{ t('huvela.competencies.scales.version_line', { number: version.number, date: formatInstant(version.publishedAt) }) }}</span>
                <UBadge
                  v-if="version.latest"
                  :label="t('huvela.competencies.scales.latest')"
                  color="info"
                  variant="subtle"
                />
                <UBadge
                  v-if="version.comparableWithPrevious"
                  :label="t('huvela.competencies.scales.comparable_badge')"
                  color="neutral"
                  variant="subtle"
                />
                <UBadge
                  v-else-if="version.number > 1"
                  :label="t('huvela.competencies.scales.not_comparable_badge')"
                  color="warning"
                  variant="subtle"
                />
              </li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <ScaleForm
      v-model:open="formOpen"
      :latest="formLatest"
      @saved="scales.refresh()"
    />
  </div>
</template>
