<script setup lang="ts">
/**
 * Settings → Company Policies → one policy: its value today, where the value a relationship of the
 * Legal Entity gets comes from (the law and this policy, before any Collective Agreement) as the
 * `RuleProvenance` layer ladder, and every version with its dates, kind and reason (a table from
 * `@3xl`, one block per version below it).
 */
import {
  type CompanyPolicyHistoryRow, type RuleUnit, CompanyPolicyForm, RuleProvenance, useCompanyPolicies, useCompanyPolicy, valueCopy,
} from '../../../../kernel/rules';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' },
    { labelKey: 'huvela.rules.nav.policies', to: '/huvela/settings/policies' },
    { labelKey: 'huvela.rules.detail.breadcrumb', dynamic: true },
  ],
  permission: 'huvela.policies.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.policies.manage'));
const id = computed(() => String(route.params.id));
const policy = useCompanyPolicy(id);
const list = useCompanyPolicies();
const formOpen = ref(false);

const written = (row: CompanyPolicyHistoryRow, unit: RuleUnit) => {
  if (row.value === null) return t('huvela.rules.detail.withdrawn');
  const copy = valueCopy(row.value, unit);
  return t(copy.key, copy.params, copy.plural);
};

const period = (row: CompanyPolicyHistoryRow) => (row.to
  ? t('huvela.rules.provenance.between', { from: format.date(row.from), until: format.date(row.to) })
  : t('huvela.rules.provenance.from', { from: format.date(row.from) }));

const columns = computed(() => [
  { accessorKey: 'period', header: t('huvela.rules.detail.columns.period') },
  { accessorKey: 'value', header: t('huvela.rules.fields.value') },
  { accessorKey: 'kind', header: t('huvela.rules.detail.columns.kind') },
  { accessorKey: 'note', header: t('huvela.rules.fields.note') },
  { accessorKey: 'recordedAt', header: t('huvela.rules.detail.columns.recorded_at') },
]);

const notFound = computed(() => ({
  icon: 'i-lucide-scale',
  title: t('huvela.rules.detail.not_found.title'),
  description: t('huvela.rules.detail.not_found.description'),
  actionLabel: t('huvela.rules.detail.back'),
  actionTo: '/huvela/settings/policies',
}));
</script>

<template>
  <ImansPage
    id="huvela-rules-policy"
    width="wide"
    :title="policy.data ? `${policy.data.legalEntityName} · ${t(policy.data.parameter.labelKey)}` : undefined"
  >
    <HuvelaRegion
      :query="policy"
      :not-found="notFound"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <div
            v-if="canManage"
            class="flex justify-end"
          >
            <UButton
              :label="t('huvela.rules.list.new_version')"
              icon="i-lucide-plus"
              color="primary"
              @click="formOpen = true"
            />
          </div>
          <RuleProvenance :resolution="data.outcome" />
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.rules.detail.history')"
              :description="t('huvela.rules.detail.history_help')"
              :level="3"
            />
            <div class="@container">
              <HuvelaTable
                :data="data.history"
                :caption="t('huvela.rules.detail.history')"
              >
                <template #table>
                  <UTable
                    :data="[...data.history]"
                    :columns="columns"
                    :caption="t('huvela.rules.detail.history')"
                  >
                    <template #period-cell="{ row }">
                      {{ period(row.original) }}
                    </template>
                    <template #value-cell="{ row }">
                      {{ written(row.original, data.parameter.unit) }}
                    </template>
                    <template #kind-cell="{ row }">
                      {{ t(`huvela.rules.detail.kinds.${row.original.kind}`) }}
                      <span
                        v-if="row.original.reason"
                        class="block text-sm text-muted"
                      >
                        {{ row.original.reason }}
                      </span>
                    </template>
                    <template #recordedAt-cell="{ row }">
                      {{ format.instant(row.original.recordedAt) }}
                    </template>
                  </UTable>
                </template>
                <template #card="{ row }">
                  <div class="flex flex-col gap-1 py-3 text-sm">
                    <span class="font-medium text-highlighted">{{ written(row, data.parameter.unit) }}</span>
                    <span>{{ period(row) }}</span>
                    <span class="text-muted">
                      {{ t(`huvela.rules.detail.kinds.${row.kind}`) }}<template v-if="row.reason"> · {{ row.reason }}</template>
                    </span>
                    <span
                      v-if="row.note"
                      class="text-muted"
                    >{{ t('huvela.rules.fields.note') }}: {{ row.note }}</span>
                    <span class="text-muted">{{ t('huvela.rules.detail.columns.recorded_at') }}: {{ format.instant(row.recordedAt) }}</span>
                  </div>
                </template>
              </HuvelaTable>
            </div>
          </UCard>
          <CompanyPolicyForm
            v-model:open="formOpen"
            :parameters="list.data?.parameters ?? [data.parameter]"
            :policy="data"
            @saved="policy.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
