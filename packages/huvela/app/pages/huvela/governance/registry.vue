<script setup lang="ts">
/**
 * Governance → Record of processing operations (ADR 0011): every processing activity the code
 * declares, with its purpose, Data Classes, legal basis and retention rule, and for each Legal
 * Entity the article of the basis, the legal minimum retention and the overlay it recorded (the
 * controller, the privacy officer, the recipients, notes and a retention at or above the minimum),
 * which a manager of privacy edits. Where the pack proposes a default period, the period in force
 * and whether someone confirmed it (ADR 0072); the confirmation itself is given where the owning
 * area asks for it (recruiting's settings).
 *
 * The list grammar: search by purpose, code, module or legal basis, filters for module, Data Class,
 * legal basis and "awaiting validation or confirmation" in a slideover, all in the URL. A row opens
 * the activity in a detail slideover, one block per Legal Entity with its edit button. The registry
 * has no lifecycle, so its rows have no menu.
 */
import {
  DATA_CLASSES, OverlayForm, REGISTRY_FILTERS, type RegistryActivity, type RegistryEntity, codeItems, purposeMatches, useRegistry, useRegistryActivities,
} from '../../../areas/governance';
import { HuvelaRegion, HuvelaTable, useHuvelaListState } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' }, { labelKey: 'huvela.governance.nav.registry' }],
  permission: 'huvela.privacy.view',
});

const { t } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.privacy.manage'));
const list = useHuvelaListState({ filters: REGISTRY_FILTERS });
const registry = useRegistry();
const matched = computed(() => purposeMatches(registry.data?.activities ?? [], String(list.query.value.q ?? ''), key => t(key)));
const activities = useRegistryActivities(list, matched);
const filtersOpen = ref(false);
const formOpen = ref(false);
const target = ref<{ activity: RegistryActivity; entity: RegistryEntity } | null>(null);
const detailCode = ref<string | null>(null);
const detailOpen = ref(false);
/** The activity open in the slideover, read again after an edit. */
const detail = computed(() => (activities.data?.items ?? []).find(activity => activity.activity === detailCode.value) ?? null);

const moduleItems = computed(() => codeItems(activities.data?.modules ?? [], code => code));
const classItems = computed(() => codeItems(DATA_CLASSES, code => t(`huvela.access.classes.${code}`)));
const basisItems = computed(() => codeItems(activities.data?.legalBases ?? [], code => t(`huvela.privacy.legal_bases.${code}`)));

const columns = computed(() => [
  { id: 'purpose', header: t('huvela.governance.fields.purpose') },
  { accessorKey: 'legalBasis', header: t('huvela.governance.fields.legal_basis') },
  { id: 'dataClasses', header: t('huvela.governance.fields.data_classes') },
  { id: 'entities', header: t('huvela.governance.registry.columns.entities') },
]);

const awaits = (activity: RegistryActivity) => activity.legalEntities.some(entity => entity.period.awaitingConfirmation
  || entity.legalMinimum?.awaitingValidation === true
  || entity.legalBasisArticle?.awaitingValidation === true);
const classesOf = (activity: RegistryActivity) => activity.dataClasses.map(item => t(`huvela.access.classes.${item}`)).join(', ');

function open(activity: RegistryActivity): void {
  detailCode.value = activity.activity;
  detailOpen.value = true;
}

function edit(entity: RegistryEntity) {
  const activity = detail.value;
  if (!activity) return;
  target.value = { activity, entity };
  formOpen.value = true;
}

async function saved() {
  await Promise.all([activities.refresh(), registry.refresh()]);
}

const retentionOf = (entity: RegistryEntity) => {
  if (entity.overlay?.retentionMonths) return t('huvela.governance.registry.organization_retention', { count: entity.overlay.retentionMonths });
  const minimum = entity.legalMinimum;
  if (minimum && minimum.defaultMonths !== null) return t('huvela.governance.registry.default_retention', { count: entity.period.months ?? minimum.defaultMonths });
  if (minimum) return t('huvela.governance.registry.minimum', { count: minimum.months });
  return t('huvela.governance.registry.no_minimum');
};

function overlayLine(entity: RegistryEntity): string {
  const overlay = entity.overlay;
  if (!overlay) return '';
  return t('huvela.governance.registry.overlay_line', {
    controller: overlay.controller ?? entity.legalEntityName,
    officer: overlay.privacyOfficer ?? '—',
    recipients: overlay.recipients.length > 0 ? overlay.recipients.join(', ') : '—',
  });
}

const empty = computed(() => ({
  icon: 'i-lucide-book-open-check',
  title: t('huvela.governance.registry.empty.title'),
  description: t('huvela.governance.registry.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-governance-registry"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-book-open-check"
        :title="t('huvela.governance.nav.registry')"
        :description="t('huvela.governance.registry.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.governance.registry.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      />
    </template>
    <HuvelaRegion
      :query="activities"
      :empty="empty"
    >
      <template #default="{ data }">
        <ImansNoResults
          v-if="data.items.length === 0"
          :action-label="t('huvela.governance.list.clear_filters')"
          @clear-filters="list.clear()"
        />
        <HuvelaTable
          v-else
          :data="data.items"
          :caption="t('huvela.governance.nav.registry')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.governance.nav.registry')"
              :on-select="(_event: Event, row: { original: RegistryActivity }) => open(row.original)"
            >
              <template #purpose-cell="{ row }">
                <button
                  type="button"
                  class="flex flex-col rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  :aria-label="t('huvela.governance.registry.open_named', { purpose: t(row.original.purposeKey) })"
                  @click.stop="open(row.original)"
                >
                  <span class="font-medium text-highlighted">{{ t(row.original.purposeKey) }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.governance.registry.code', { code: row.original.activity }) }}</span>
                </button>
              </template>
              <template #legalBasis-cell="{ row }">
                {{ t(`huvela.privacy.legal_bases.${row.original.legalBasis}`) }}
              </template>
              <template #dataClasses-cell="{ row }">
                <span class="line-clamp-2">{{ classesOf(row.original) }}</span>
              </template>
              <template #entities-cell="{ row }">
                <div class="flex flex-col">
                  <span class="tabular-nums">{{ t('huvela.governance.registry.entity_count', row.original.legalEntities.length) }}</span>
                  <span
                    v-if="awaits(row.original)"
                    class="flex items-center gap-1 text-sm text-warning"
                  >
                    <UIcon
                      name="i-lucide-triangle-alert"
                      class="size-4"
                    />
                    {{ t('huvela.governance.registry.awaiting_short') }}
                  </span>
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <button
              type="button"
              class="flex min-h-16 w-full flex-col gap-1 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              :aria-label="t('huvela.governance.registry.open_named', { purpose: t(row.purposeKey) })"
              @click="open(row)"
            >
              <span class="font-medium text-highlighted">{{ t(row.purposeKey) }}</span>
              <span class="text-sm">{{ t(`huvela.privacy.legal_bases.${row.legalBasis}`) }}</span>
              <span class="text-sm text-muted">{{ t('huvela.governance.registry.entity_count', row.legalEntities.length) }}</span>
              <span
                v-if="awaits(row)"
                class="text-sm text-warning"
              >{{ t('huvela.governance.registry.awaiting_short') }}</span>
            </button>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <template #footer>
      <ImansListFooter
        v-if="activities.data && activities.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="activities.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.governance.list.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.governance.registry.filters.module')">
          <ImansMultiSelect
            v-model="draft.module"
            :items="moduleItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.fields.data_classes')">
          <ImansMultiSelect
            v-model="draft.dataClass"
            :items="classItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.fields.legal_basis')">
          <ImansMultiSelect
            v-model="draft.legalBasis"
            :items="basisItems"
          />
        </UFormField>
        <USwitch
          v-model="draft.awaiting"
          :label="t('huvela.governance.registry.filters.awaiting')"
        />
      </template>
    </ImansFilterSlideover>
    <USlideover
      v-model:open="detailOpen"
      :title="detail ? t(detail.purposeKey) : ''"
      :description="detail ? t('huvela.governance.registry.code', { code: detail.activity }) : undefined"
    >
      <template #body>
        <div
          v-if="detail"
          class="flex flex-col gap-6"
        >
          <dl class="flex flex-col gap-4">
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.governance.fields.legal_basis') }}
              </dt>
              <dd>{{ t(`huvela.privacy.legal_bases.${detail.legalBasis}`) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.governance.fields.data_classes') }}
              </dt>
              <dd>{{ classesOf(detail) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.governance.registry.handlers') }}
              </dt>
              <dd>{{ t(detail.exportable ? 'huvela.governance.registry.exportable' : 'huvela.governance.registry.not_exportable') }} · {{ t(detail.erasable ? 'huvela.governance.registry.erasable' : 'huvela.governance.registry.not_erasable') }}</dd>
            </div>
          </dl>
          <ul
            role="list"
            class="flex flex-col divide-y divide-default"
          >
            <li
              v-for="entity in detail.legalEntities"
              :key="entity.legalEntityId"
              class="flex flex-col gap-2 py-3"
            >
              <span class="font-medium text-highlighted">{{ entity.legalEntityName }}</span>
              <span class="text-sm">
                {{ entity.legalBasisArticle ? entity.legalBasisArticle.article : t('huvela.governance.registry.no_article') }} · {{ retentionOf(entity) }}
              </span>
              <span
                v-if="entity.overlay"
                class="text-sm text-muted"
              >
                {{ overlayLine(entity) }}
              </span>
              <span
                v-if="entity.legalMinimum?.awaitingValidation || entity.legalBasisArticle?.awaitingValidation"
                class="text-sm text-warning"
              >{{ t('huvela.governance.deadline.awaiting_validation') }}</span>
              <span
                v-if="entity.period.awaitingConfirmation"
                class="text-sm text-warning"
              >{{ t('huvela.governance.registry.awaiting_confirmation') }}</span>
              <div v-if="canManage">
                <UButton
                  :label="t('huvela.governance.registry.edit')"
                  :aria-label="t('huvela.governance.registry.edit_named', { entity: entity.legalEntityName })"
                  color="neutral"
                  variant="outline"
                  @click="edit(entity)"
                />
              </div>
            </li>
          </ul>
        </div>
      </template>
    </USlideover>
    <OverlayForm
      v-if="target"
      v-model:open="formOpen"
      :activity="target.activity.activity"
      :activity-label="t(target.activity.purposeKey)"
      :entity="target.entity"
      @saved="saved()"
    />
  </ImansPage>
</template>
