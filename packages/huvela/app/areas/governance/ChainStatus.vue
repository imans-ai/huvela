<script setup lang="ts">
/**
 * Whether the Evidence Chain is intact, with the instant it was last verified, heading the audit
 * trail and the access log, and a link to the verification on the Integrity and health page. An
 * icon and the words carry the state; the colour only repeats it.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../kernel/screens';
import { useTimeFormat } from '../../kernel/time';
import { useChainVerification } from './queries';

const { t } = useI18n();
const format = useTimeFormat();
const chain = useChainVerification();
const actions = computed(() => [{
  label: t('huvela.governance.chain_status.see'),
  to: '/huvela/governance/health',
  color: 'neutral' as const,
  variant: 'outline' as const,
  trailingIcon: 'i-lucide-arrow-right',
}]);
</script>

<template>
  <HuvelaRegion
    :query="chain"
    :skeleton-rows="1"
  >
    <template #default="{ data }">
      <UAlert
        v-if="data.valid"
        color="success"
        variant="subtle"
        icon="i-lucide-shield-check"
        :title="t('huvela.governance.chain_status.intact')"
        :description="t('huvela.governance.chain_status.verified_at', { at: format.instant(data.verifiedAt) })"
        :actions="actions"
      />
      <UAlert
        v-else
        color="error"
        variant="subtle"
        icon="i-lucide-shield-alert"
        :title="t('huvela.governance.chain_status.broken')"
        :description="`${t(`huvela.governance.health.chain.problems.${data.problem}`, { sequence: data.sequence })} ${t('huvela.governance.chain_status.verified_at', { at: format.instant(data.verifiedAt) })}`"
        :actions="actions"
      />
    </template>
  </HuvelaRegion>
</template>
