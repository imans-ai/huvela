<script setup lang="ts">
/**
 * The receipt of an Acceptance, shown under the text once it is accepted: which version, the hash
 * of exactly what was shown, when, at which level and how it was given (signed in, through a
 * signature provider, or recorded on the person's behalf from a signed copy), with the statement
 * as it was made. One column on a phone.
 */
import { useTimeFormat } from '../time';
import type { AcceptanceRequestView } from './acceptance';

defineProps<{ request: AcceptanceRequestView }>();

const { t } = useI18n();
const format = useTimeFormat();
</script>

<template>
  <section
    v-if="request.acceptance"
    class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
    :aria-label="t('huvela.acceptance.receipt.title')"
  >
    <div class="flex items-center gap-2">
      <UIcon
        name="i-lucide-badge-check"
        class="size-5 shrink-0 text-success"
        aria-hidden="true"
      />
      <h3 class="font-heading text-base font-medium text-highlighted">
        {{ t('huvela.acceptance.receipt.title') }}
      </h3>
    </div>
    <dl class="grid grid-cols-1 gap-3 text-sm @3xl:grid-cols-2">
      <div class="flex flex-col gap-1">
        <dt class="text-muted">
          {{ t('huvela.acceptance.receipt.version') }}
        </dt>
        <dd>{{ t('huvela.acceptance.receipt.version_value', { number: request.versionNumber }) }}</dd>
      </div>
      <div class="flex flex-col gap-1">
        <dt class="text-muted">
          {{ t('huvela.acceptance.receipt.accepted_at') }}
        </dt>
        <dd>{{ format.instant(request.acceptance.acceptedAt) }}</dd>
      </div>
      <div class="flex flex-col gap-1">
        <dt class="text-muted">
          {{ t('huvela.acceptance.receipt.how') }}
        </dt>
        <dd>
          {{ t(`huvela.acceptance.levels.${request.acceptance.level}`) }} · {{ t(`huvela.acceptance.receipt.methods.${request.acceptance.authenticationMethod}`) }}
        </dd>
      </div>
      <div class="flex flex-col gap-1">
        <dt class="text-muted">
          {{ t('huvela.acceptance.receipt.hash') }}
        </dt>
        <dd>
          <code class="break-all font-mono text-xs">{{ request.acceptance.contentHash }}</code>
        </dd>
      </div>
      <div class="flex flex-col gap-1 @3xl:col-span-2">
        <dt class="text-muted">
          {{ t('huvela.acceptance.receipt.statement') }}
        </dt>
        <dd>{{ request.acceptance.statement }}</dd>
      </div>
    </dl>
  </section>
</template>
