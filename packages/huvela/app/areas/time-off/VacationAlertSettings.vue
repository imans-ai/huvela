<script setup lang="ts">
import { CompanyPolicyForm, type CompanyPolicyRow, useCompanyPolicies } from '../../kernel/rules';
import { HuvelaRegion } from '../../kernel/screens';

const { t } = useI18n();
const session = useImansSession();
const key = 'huvela.time_off.settings';
const parameterKey = 'time-off.vacation_alert_lead_days';
const companyPolicies = useCompanyPolicies();
const parameter = computed(() => companyPolicies.data?.parameters.filter(item => item.key === parameterKey) ?? []);
const rows = computed(() => companyPolicies.data?.policies.filter(row => row.parameter.key === parameterKey) ?? []);
const open = ref(false);
const policy = shallowRef<CompanyPolicyRow | null>(null);

function edit(row: CompanyPolicyRow | null = null) {
  policy.value = row;
  open.value = true;
}
</script>

<template>
  <section class="mb-6">
    <ImansSectionHeader :title="t(`${key}.alertPolicies`)">
      <template #actions>
        <UButton
          v-if="session.can('huvela.policies.manage')"
          size="sm"
          :label="t(`${key}.addAlert`)"
          :disabled="!parameter.length"
          @click="edit()"
        />
      </template>
    </ImansSectionHeader>
    <HuvelaRegion
      :query="companyPolicies"
      :empty="{ icon: 'i-lucide-bell', title: t(`${key}.defaultAlert`) }"
    >
      <template #default>
        <p
          v-if="!rows.length"
          class="text-sm text-muted"
        >
          {{ t(`${key}.defaultAlert`) }}
        </p>
        <ul
          v-else
          class="divide-y divide-default"
        >
          <li
            v-for="row in rows"
            :key="row.id"
            class="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <div>
              <p class="font-medium">
                {{ row.legalEntityName }}
              </p>
              <p class="text-sm text-muted">
                {{ typeof row.current?.value === 'number' ? t(`${key}.alertDays`, { days: row.current.value }) : t(`${key}.defaultAlert`) }}
              </p>
            </div>
            <UButton
              v-if="session.can('huvela.policies.manage')"
              size="sm"
              variant="outline"
              :label="t(`${key}.edit`)"
              @click="edit(row)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <CompanyPolicyForm
      v-if="session.can('huvela.policies.manage')"
      v-model:open="open"
      :parameters="parameter"
      :policy="policy"
      @saved="companyPolicies.refresh()"
    />
  </section>
</template>
