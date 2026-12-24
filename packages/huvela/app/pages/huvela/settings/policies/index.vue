<script setup lang="ts">
/**
 * Settings → Company Policies (ADR 0005): the rules each Legal Entity sets for itself within what
 * the law allows, with the value in force today. An owner adds a policy or a new version; the
 * Country Pack refuses a value outside the legal limit.
 */
import { type CompanyPolicyRow, CompanyPolicyForm, useCompanyPolicies, valueCopy } from '../../../../kernel/rules';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.rules.nav.policies' }],
  permission: 'huvela.policies.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.policies.manage'));

const policies = useCompanyPolicies();
const formOpen = ref(false);
const editing = ref<CompanyPolicyRow | null>(null);

function openCreate() {
  editing.value = null;
  formOpen.value = true;
}

function openVersion(policy: CompanyPolicyRow) {
  editing.value = policy;
  formOpen.value = true;
}

function currentValue(policy: CompanyPolicyRow): string {
  if (!policy.current || policy.current.value === null) return t('huvela.rules.list.none_today');
  const copy = valueCopy(policy.current.value, policy.parameter.unit);
  return t(copy.key, copy.params, copy.plural);
}

const columns = computed(() => [
  { accessorKey: 'legalEntityName', header: t('huvela.rules.fields.legal_entity') },
  { accessorKey: 'parameter', header: t('huvela.rules.fields.parameter') },
  { accessorKey: 'value', header: t('huvela.rules.list.today') },
  { accessorKey: 'since', header: t('huvela.rules.list.since') },
  { id: 'actions', header: '' },
]);

const empty = computed(() => ({
  icon: 'i-lucide-scale',
  title: t('huvela.rules.list.empty.title'),
  description: t('huvela.rules.list.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-rules-policies"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-scale"
        :title="t('huvela.rules.nav.policies')"
        :description="t('huvela.rules.list.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            v-if="canManage"
            :label="t('huvela.rules.list.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="openCreate"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="policies"
      :empty="empty"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data.policies"
          :caption="t('huvela.rules.nav.policies')"
        >
          <template #table>
            <UTable
              :data="[...data.policies]"
              :columns="columns"
              :caption="t('huvela.rules.nav.policies')"
            >
              <template #legalEntityName-cell="{ row }">
                <span class="font-medium text-highlighted">
                  {{ row.original.legalEntityName }}
                </span>
              </template>
              <template #parameter-cell="{ row }">
                <div class="flex flex-wrap items-center gap-2">
                  <span>{{ t(row.original.parameter.labelKey) }}</span>
                  <UBadge
                    v-if="row.original.parameter.example"
                    :label="t('huvela.rules.parameters.example')"
                    color="neutral"
                    variant="outline"
                  />
                </div>
              </template>
              <template #value-cell="{ row }">
                {{ currentValue(row.original) }}
              </template>
              <template #since-cell="{ row }">
                {{ row.original.current ? format.date(row.original.current.from) : '' }}
              </template>
              <template #actions-cell="{ row }">
                <div class="flex justify-end gap-2">
                  <UButton
                    :label="t('huvela.rules.list.details')"
                    :aria-label="t('huvela.rules.list.details_named', { name: t(row.original.parameter.labelKey) })"
                    :to="`/huvela/settings/policies/${row.original.id}`"
                    color="neutral"
                    variant="outline"
                  />
                  <UButton
                    v-if="canManage"
                    :label="t('huvela.rules.list.new_version')"
                    :aria-label="t('huvela.rules.list.new_version_named', { name: t(row.original.parameter.labelKey) })"
                    color="neutral"
                    variant="outline"
                    @click="openVersion(row.original)"
                  />
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex flex-col gap-2">
              <span class="font-medium text-highlighted">{{ row.legalEntityName }}</span>
              <div class="flex flex-wrap items-center gap-2">
                <span>{{ t(row.parameter.labelKey) }}</span>
                <UBadge
                  v-if="row.parameter.example"
                  :label="t('huvela.rules.parameters.example')"
                  color="neutral"
                  variant="outline"
                />
              </div>
              <dl class="grid grid-cols-[auto_1fr] gap-x-3 text-sm">
                <dt class="text-muted">
                  {{ t('huvela.rules.list.today') }}
                </dt>
                <dd>{{ currentValue(row) }}</dd>
                <template v-if="row.current">
                  <dt class="text-muted">
                    {{ t('huvela.rules.list.since') }}
                  </dt>
                  <dd>{{ format.date(row.current.from) }}</dd>
                </template>
              </dl>
              <div class="flex flex-wrap gap-2">
                <UButton
                  :label="t('huvela.rules.list.details')"
                  :aria-label="t('huvela.rules.list.details_named', { name: t(row.parameter.labelKey) })"
                  :to="`/huvela/settings/policies/${row.id}`"
                  color="neutral"
                  variant="outline"
                />
                <UButton
                  v-if="canManage"
                  :label="t('huvela.rules.list.new_version')"
                  :aria-label="t('huvela.rules.list.new_version_named', { name: t(row.parameter.labelKey) })"
                  color="neutral"
                  variant="outline"
                  @click="openVersion(row)"
                />
              </div>
            </div>
          </template>
        </HuvelaTable>
        <CompanyPolicyForm
          v-model:open="formOpen"
          :parameters="data.parameters"
          :policy="editing"
          @saved="policies.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
