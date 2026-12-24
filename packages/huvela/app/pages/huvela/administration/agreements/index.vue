<script setup lang="ts">
/**
 * Personnel administration → Collective Agreements (ADR 0005): every agreement with its instrument,
 * term and where it may apply, newest first, and the individual agreements recorded for
 * relationships. An owner registers an agreement here; clauses and applicability are on the
 * agreement's page and on the applicability page.
 */
import {
  type AgreementSummary, type IndividualAgreementView, AgreementForm, termColor, useAgreements, useIndividualAgreements, valueCopy,
} from '../../../../kernel/rules';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.agreements.nav.agreements' }],
  permission: 'huvela.agreements.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.agreements.manage'));
const agreements = useAgreements();
const individual = useIndividualAgreements();
const formOpen = ref(false);

const term = (row: Pick<AgreementSummary, 'validFrom' | 'validTo'>) => (row.validTo
  ? t('huvela.agreements.list.between', { from: format.date(row.validFrom), until: format.date(row.validTo) })
  : t('huvela.agreements.list.from', { from: format.date(row.validFrom) }));

const scope = (row: AgreementSummary) => row.scope
  .map(line => (line.establishmentName ? `${line.legalEntityName} · ${line.establishmentName}` : line.legalEntityName))
  .join('; ');

function agreedValue(row: IndividualAgreementView): string {
  if (row.value === undefined || row.value === null || row.parameter === null) return t('huvela.agreements.individual.hidden');
  const copy = valueCopy(row.value, row.parameter.unit);
  return t(copy.key, copy.params, copy.plural);
}

const columns = computed(() => [
  { accessorKey: 'title', header: t('huvela.agreements.fields.title') },
  { accessorKey: 'instrument', header: t('huvela.agreements.fields.instrument') },
  { accessorKey: 'term', header: t('huvela.agreements.list.term') },
  { accessorKey: 'scope', header: t('huvela.agreements.list.scope') },
  { id: 'actions', header: '' },
]);

const individualColumns = computed(() => [
  { accessorKey: 'personName', header: t('huvela.agreements.individual.person') },
  { accessorKey: 'parameter', header: t('huvela.agreements.clauses.parameter') },
  { accessorKey: 'value', header: t('huvela.agreements.clauses.value') },
  { accessorKey: 'from', header: t('huvela.agreements.list.since') },
]);

const empty = computed(() => ({
  icon: 'i-lucide-handshake',
  title: t('huvela.agreements.list.empty.title'),
  description: t('huvela.agreements.list.empty.description'),
}));

const individualEmpty = computed(() => ({
  icon: 'i-lucide-file-signature',
  title: t('huvela.agreements.individual.empty.title'),
  description: t('huvela.agreements.individual.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-rules-agreements"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-handshake"
        :title="t('huvela.agreements.nav.agreements')"
        :description="t('huvela.agreements.list.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            :label="t('huvela.agreements.applicability.open')"
            icon="i-lucide-list-checks"
            color="neutral"
            variant="outline"
            to="/huvela/administration/agreements/applicability"
          />
          <UButton
            v-if="canManage"
            :label="t('huvela.agreements.list.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <div class="flex flex-col gap-6">
      <HuvelaRegion
        :query="agreements"
        :empty="empty"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data.agreements"
            :caption="t('huvela.agreements.nav.agreements')"
          >
            <template #table>
              <UTable
                :data="[...data.agreements]"
                :columns="columns"
                :caption="t('huvela.agreements.nav.agreements')"
              >
                <template #title-cell="{ row }">
                  <span class="font-medium text-highlighted">{{ row.original.title }}</span>
                  <span
                    v-if="row.original.principalId"
                    class="block text-sm text-muted"
                  >
                    {{ t('huvela.agreements.list.addendum') }}
                  </span>
                </template>
                <template #instrument-cell="{ row }">
                  {{ t(row.original.instrumentLabelKey) }}
                </template>
                <template #term-cell="{ row }">
                  <div class="flex flex-wrap items-center gap-2">
                    <span>{{ term(row.original) }}</span>
                    <UBadge
                      :label="t(`huvela.agreements.statuses.${row.original.status}`)"
                      :color="termColor(row.original.status)"
                      variant="subtle"
                    />
                  </div>
                </template>
                <template #scope-cell="{ row }">
                  {{ scope(row.original) }}
                </template>
                <template #actions-cell="{ row }">
                  <div class="flex justify-end">
                    <UButton
                      :label="t('huvela.agreements.list.details')"
                      :aria-label="t('huvela.agreements.list.details_named', { name: row.original.title })"
                      :to="`/huvela/administration/agreements/${row.original.id}`"
                      color="neutral"
                      variant="outline"
                    />
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex flex-col gap-2">
                <span class="font-medium text-highlighted">{{ row.title }}</span>
                <span class="text-sm">{{ t(row.instrumentLabelKey) }}</span>
                <div class="flex flex-wrap items-center gap-2 text-sm">
                  <span>{{ term(row) }}</span>
                  <UBadge
                    :label="t(`huvela.agreements.statuses.${row.status}`)"
                    :color="termColor(row.status)"
                    variant="subtle"
                  />
                </div>
                <span class="text-sm text-muted">{{ scope(row) }}</span>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    :label="t('huvela.agreements.list.details')"
                    :aria-label="t('huvela.agreements.list.details_named', { name: row.title })"
                    :to="`/huvela/administration/agreements/${row.id}`"
                    color="neutral"
                    variant="outline"
                  />
                </div>
              </div>
            </template>
          </HuvelaTable>
          <AgreementForm
            v-model:open="formOpen"
            :legal-entities="data.legalEntities"
            :agreements="data.agreements"
            @saved="saved => navigateTo(`/huvela/administration/agreements/${saved.id}`)"
          />
        </template>
      </HuvelaRegion>
      <UCard>
        <ImansSectionHeader
          :title="t('huvela.agreements.individual.title')"
          :description="t('huvela.agreements.individual.description')"
          :level="3"
        />
        <HuvelaRegion
          :query="individual"
          :empty="individualEmpty"
        >
          <template #default="{ data }">
            <HuvelaTable
              :data="data"
              :caption="t('huvela.agreements.individual.title')"
            >
              <template #table>
                <UTable
                  :data="[...data]"
                  :columns="individualColumns"
                  :caption="t('huvela.agreements.individual.title')"
                >
                  <template #personName-cell="{ row }">
                    <span class="font-medium text-highlighted">{{ row.original.personName ?? t('huvela.agreements.individual.unnamed') }}</span>
                  </template>
                  <template #parameter-cell="{ row }">
                    {{ row.original.parameter ? t(row.original.parameter.labelKey) : '' }}
                  </template>
                  <template #value-cell="{ row }">
                    {{ agreedValue(row.original) }}
                  </template>
                  <template #from-cell="{ row }">
                    {{ format.date(row.original.from) }}
                  </template>
                </UTable>
              </template>
              <template #card="{ row }">
                <div class="flex flex-col gap-1 text-sm">
                  <span class="font-medium text-highlighted">{{ row.personName ?? t('huvela.agreements.individual.unnamed') }}</span>
                  <span>{{ row.parameter ? t(row.parameter.labelKey) : '' }}: {{ agreedValue(row) }}</span>
                  <span class="text-muted">{{ t('huvela.agreements.list.since') }} {{ format.date(row.from) }}</span>
                </div>
              </template>
            </HuvelaTable>
          </template>
        </HuvelaRegion>
      </UCard>
    </div>
  </ImansPage>
</template>
