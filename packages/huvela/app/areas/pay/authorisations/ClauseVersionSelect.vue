<script setup lang="ts">
/**
 * Picks the approved Clause Version of a Collective Agreement that a deduction or an opposition
 * rests on (a union contribution's clause). Only clauses with an approved version are offered.
 */
import { computed } from 'vue';
import { useAgreement } from '../../../kernel/rules';

const props = defineProps<{ agreementId: string }>();
const clauseVersionId = defineModel<string | undefined>();

const { t } = useI18n();
const agreement = useAgreement(() => props.agreementId);
const items = computed(() => (agreement.data?.clauses ?? [])
  .flatMap(clause => (clause.current && clause.current.state === 'approved'
    ? [{ value: clause.current.id, label: `${clause.number} — ${clause.title}` }]
    : [])));
</script>

<template>
  <USelectMenu
    v-model="clauseVersionId"
    class="w-full"
    value-key="value"
    :items="items"
    :loading="agreement.status === 'loading'"
    :placeholder="t('huvela.pay.authorisations.form.pick_clause')"
  />
</template>
