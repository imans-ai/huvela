<script setup lang="ts">
/**
 * The competency library page body (`/huvela/competencies`): every competency with its group, kind,
 * scale and current version, a search over names and codes, retired ones on request, and the create
 * form for those who manage the library. A competency needs a Proficiency Scale, so with none
 * published the page says so and links to the scales page.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../kernel/screens';
import CompetencyForm from './CompetencyForm.vue';
import { type CompetencyDetail, type CompetencyRow, fold, groupLabel, lacksCompanyValue, localized } from './model';
import { useCompetencyLibrary, useProficiencyScales } from './queries';

const { t, locale } = useI18n();
const session = useImansSession();
const router = useRouter();
const canManage = computed(() => session.can('huvela.competencies.manage'));

const search = ref('');
const showRetired = ref(false);
const library = useCompetencyLibrary(() => ({ includeRetired: showRetired.value }));
const scales = useProficiencyScales();
const hasScales = computed(() => (scales.data ?? []).length > 0);

const shown = computed(() => {
  const query = fold(search.value.trim());
  return (library.data?.competencies ?? [])
    .filter(row => query === '' || fold(`${localized(row.current.name, locale.value)} ${row.code}`).includes(query))
    .sort((a, b) => localized(a.current.name, locale.value).localeCompare(localized(b.current.name, locale.value)));
});

const group = (row: CompetencyRow) => groupLabel(library.data?.groups.find(item => item.code === row.current.groupCode), locale.value, t);
const kind = (row: CompetencyRow) => (row.current.kind ? t(`huvela.competencies.kinds.${row.current.kind}`) : t('huvela.competencies.kinds.none'));

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.competencies.library.columns.name') },
  { accessorKey: 'group', header: t('huvela.competencies.library.columns.group') },
  { accessorKey: 'kind', header: t('huvela.competencies.library.columns.kind') },
  { accessorKey: 'scale', header: t('huvela.competencies.library.columns.scale') },
  { accessorKey: 'version', header: t('huvela.competencies.library.columns.version') },
]);

const createOpen = ref(false);
async function created(competency: CompetencyDetail) {
  await library.refresh();
  await router.push(`/huvela/competencies/${competency.id}`);
}
</script>

<template>
  <div>
    <ImansToolbar
      v-model:search="search"
      :search-placeholder="t('huvela.competencies.library.search')"
      :hidden="library.status === 'empty' && !showRetired"
    >
      <template #filters>
        <USwitch
          v-model="showRetired"
          :label="t('huvela.competencies.library.show_retired')"
        />
      </template>
      <template #actions>
        <UButton
          v-if="canManage && hasScales"
          :label="t('huvela.competencies.library.new')"
          icon="i-lucide-plus"
          color="primary"
          @click="createOpen = true"
        />
      </template>
    </ImansToolbar>

    <ImansEmptyState
      v-if="library.status === 'empty' && !showRetired"
      icon="i-lucide-library"
      :heading-level="2"
      :title="t('huvela.competencies.library.empty.title')"
      :description="!hasScales ? t('huvela.competencies.library.empty.description_no_scale') : canManage ? t('huvela.competencies.library.empty.description_manage') : t('huvela.competencies.library.empty.description')"
      :action-label="canManage ? (hasScales ? t('huvela.competencies.library.empty.action') : t('huvela.competencies.library.empty.action_scale')) : undefined"
      @action="hasScales ? (createOpen = true) : router.push('/huvela/competencies/scales')"
    />
    <HuvelaRegion
      v-else
      :query="library"
      :empty="{ icon: 'i-lucide-library', title: t('huvela.competencies.library.empty.title'), description: t('huvela.competencies.library.empty.description') }"
    >
      <template #default>
        <ImansNoResults
          v-if="shown.length === 0"
          @clear-filters="search = ''"
        />
        <HuvelaTable
          v-else
          :data="shown"
          :caption="t('huvela.competencies.library.caption')"
        >
          <template #table>
            <UTable
              :data="shown"
              :columns="columns"
              :caption="t('huvela.competencies.library.caption')"
            >
              <template #name-cell="{ row }">
                <ULink
                  :to="`/huvela/competencies/${row.original.id}`"
                  class="flex flex-col"
                >
                  <span class="font-medium text-highlighted">{{ localized(row.original.current.name, locale) }}</span>
                  <span class="text-xs text-muted">{{ t('huvela.competencies.library.code', { code: row.original.code }) }}</span>
                </ULink>
              </template>
              <template #group-cell="{ row }">
                {{ group(row.original) }}
              </template>
              <template #kind-cell="{ row }">
                {{ kind(row.original) }}
              </template>
              <template #scale-cell="{ row }">
                {{ row.original.scaleName ? t('huvela.competencies.library.scale_value', { family: localized(row.original.scaleName, locale), number: row.original.scaleNumber ?? 1 }) : '' }}
              </template>
              <template #version-cell="{ row }">
                <span class="flex items-center gap-2">
                  {{ t('huvela.competencies.library.version_value', { number: row.original.current.number }) }}
                  <UBadge
                    v-if="row.original.state === 'retired'"
                    :label="t('huvela.competencies.states.retired')"
                    color="neutral"
                    variant="subtle"
                  />
                  <UBadge
                    v-if="lacksCompanyValue(row.original)"
                    :label="t('huvela.competencies.library.no_company_value')"
                    color="warning"
                    variant="subtle"
                  />
                </span>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <ULink
              :to="`/huvela/competencies/${row.id}`"
              class="flex min-h-16 flex-col gap-1 py-3"
            >
              <span class="font-medium text-highlighted">{{ localized(row.current.name, locale) }}</span>
              <span class="text-sm text-muted">{{ [group(row), kind(row)].join(' · ') }}</span>
              <span class="text-xs text-muted">{{ t('huvela.competencies.library.code', { code: row.code }) }}</span>
              <UBadge
                v-if="lacksCompanyValue(row)"
                :label="t('huvela.competencies.library.no_company_value')"
                color="warning"
                variant="subtle"
                class="self-start"
              />
            </ULink>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <CompetencyForm
      v-model:open="createOpen"
      :groups="library.data?.groups ?? []"
      :scales="scales.data ?? []"
      @saved="created"
    />
  </div>
</template>
