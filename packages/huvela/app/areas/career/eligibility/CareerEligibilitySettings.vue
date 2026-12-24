<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const { t } = useI18n();
const kinds = ['job_months', 'organization_months', 'trial_over', 'relationship_kinds', 'same_legal_entity', 'not_under_notice'] as const;
type Kind = typeof kinds[number];
type Rule = { kind: Kind; months?: number; kinds?: string[] };
interface Policy { rules: Rule[]; version: number }
const query = useHuvelaQuery<Policy>('/api/huvela/ui/career/rules');
const command = useHuvelaCommand<{ rules: Rule[] }, Policy>('POST', '/api/huvela/ui/career/rules');
const enabled = reactive<Partial<Record<Kind, boolean>>>({});
const months = reactive({ job_months: 6, organization_months: 6 });
const relationshipKinds = ['employee', 'intern', 'officer', 'contractor', 'external_worker'];
const selected = ref<string[]>(['employee']);
watch(() => query.data, (data) => {
  for (const kind of kinds) enabled[kind] = !!data?.rules.some(rule => rule.kind === kind);
  for (const rule of data?.rules ?? []) {
    if ((rule.kind === 'job_months' || rule.kind === 'organization_months') && rule.months) months[rule.kind] = rule.months;
    if (rule.kind === 'relationship_kinds') selected.value = rule.kinds ?? [];
  }
}, { immediate: true });
async function save() {
  const rules = kinds.filter(kind => enabled[kind]).map((kind): Rule => (kind === 'job_months' || kind === 'organization_months')
    ? { kind, months: months[kind] }
    : kind === 'relationship_kinds' ? { kind, kinds: selected.value } : { kind });
  if (await command.run({ rules }, { expectedVersion: query.data?.version ?? 0 })) await query.refresh();
}
</script>

<template>
  <HuvelaRegion :query="query">
    <h2>{{ t('huvela.career_eligibility.settings') }}</h2>
    <UForm
      :state="{ enabled, months }"
      class="space-y-4"
      @submit="save"
    >
      <div
        v-for="kind in kinds"
        :key="kind"
        class="space-y-2"
      >
        <USwitch
          :model-value="enabled[kind] ?? false"
          :label="t(`huvela.career_eligibility.rule.${kind}`)"
          @update:model-value="enabled[kind] = $event"
        />
        <UFormField
          v-if="enabled[kind] && (kind === 'job_months' || kind === 'organization_months')"
          :label="t('huvela.career_eligibility.months')"
        >
          <UInput
            v-model.number="months[kind]"
            type="number"
            :min="1"
            :max="600"
            required
          />
        </UFormField>
        <UFormField
          v-if="enabled[kind] && kind === 'relationship_kinds'"
          :label="t('huvela.career_eligibility.rule.relationship_kinds')"
        >
          <USelectMenu
            v-model="selected"
            multiple
            value-key="value"
            :items="relationshipKinds.map((value) => ({ value, label: t(`huvela.career_eligibility.relationship.${value}`) }))"
          />
        </UFormField>
      </div>
      <ImansFormError
        v-if="command.message"
        :message="command.message"
      />
      <UButton
        type="submit"
        :loading="command.pending"
        :label="t('huvela.career_profile.save')"
      />
    </UForm>
  </HuvelaRegion>
</template>
