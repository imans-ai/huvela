<script setup lang="ts">
import { useAccess } from '../../../kernel/access';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

interface Certificate {
  verificationCode: string;
  complete: boolean;
  signers: { id: string; role: string; state: string; recordedBy: string | null; requestId: string | null }[];
}

const props = defineProps<{ recordId: string; technicalResponsible?: boolean }>();
const { t } = useI18n();
const access = useAccess();
const endpoint = '/api/huvela/ui/learning/certificate';
const query = useHuvelaQuery<Certificate | null>(endpoint, { query: () => ({ recordId: props.recordId }) });
const issue = useHuvelaCommand<{ recordId: string; requiredSigners: ('worker' | 'technical_responsible')[] }, Certificate>('POST', endpoint);

async function issueCertificate() {
  if (await issue.run({ recordId: props.recordId, requiredSigners: props.technicalResponsible ? ['worker', 'technical_responsible'] : ['worker'] })) await query.refresh();
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <div
        v-if="data"
        class="space-y-2"
      >
        <p>{{ t('huvela.learning.certificate.verification_code') }}: <code>{{ data.verificationCode }}</code></p>
        <p>{{ t(data.complete ? 'huvela.learning.screen.signers_complete' : 'huvela.learning.screen.signers_pending') }}</p>
        <ul>
          <li
            v-for="signer in data.signers"
            :key="signer.id"
          >
            {{ t(`huvela.learning.certificate.${signer.role}`) }} · {{ t(`huvela.learning.state.${signer.state}`) }}
            <span v-if="signer.recordedBy"> · {{ t('huvela.learning.screen.recorded_by', { name: signer.recordedBy }) }}</span>
          </li>
        </ul>
      </div>
      <UButton
        v-else-if="access.mayUse('huvela.learning.record')"
        @click="issueCertificate"
      >
        {{ t('huvela.learning.screen.issue') }}
      </UButton>
    </template>
  </HuvelaRegion>
  <p
    v-if="issue.message"
    role="alert"
  >
    {{ issue.message }}
  </p>
</template>
