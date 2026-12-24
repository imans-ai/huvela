<script setup lang="ts">
/**
 * The reader's Read Confirmation on the full view: the due date, the working-time line where the
 * pack asks for it, the "I have read this" action kept in reach at the bottom of the screen while
 * scrolling, and under it the reader's own state exactly as the manager and the publishing team see
 * it. A Read Confirmation is not an Acceptance and never a consent: a linked Policy Document keeps
 * its own Acceptance, shown here as its own line.
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import type { PublicationView } from '../publications/types';
import { shownLabelKey, shownState } from './followup';
import { useConfirmReading } from './queries';
import type { ReaderConfirmation } from './types';

const props = defineProps<{ publication: PublicationView; confirmation: ReaderConfirmation }>();
const emit = defineEmits<{ confirmed: [] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const confirm = useConfirmReading(() => props.publication.id);
const error = ref<string | null>(null);

const pending = computed(() => props.confirmation.state === 'pending');
const seen = computed(() => t(shownLabelKey(shownState(props.confirmation.asSeen))));
const attested = computed(() => props.confirmation.attestation?.state === 'standing' ? props.confirmation.attestation : null);

async function onConfirm() {
  error.value = null;
  const done = await confirm.run(
    { version: props.publication.versionNumber, variant: props.publication.locale, locale: locale.value },
    { expectedVersion: props.confirmation.version },
  );
  if (!done) {
    error.value = confirm.message ?? null;
    return;
  }
  emit('confirmed');
}
</script>

<template>
  <section
    class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
    :aria-label="t('huvela.intranet.announcements.reader.title')"
  >
    <ImansSectionHeader :title="t('huvela.intranet.announcements.reader.title')" />
    <p
      v-if="pending"
      class="text-sm"
    >
      {{ t('huvela.intranet.announcements.reader.due', { date: format.date(confirmation.dueOn, { dateStyle: 'long' }) }) }}
    </p>
    <p
      v-else-if="confirmation.state === 'confirmed'"
      class="text-sm"
    >
      {{ t('huvela.intranet.announcements.reader.confirmed', { number: confirmation.versionNumber }) }}
    </p>
    <p
      v-else
      class="text-sm text-muted"
    >
      {{ t('huvela.intranet.announcements.reader.closed') }}
    </p>
    <p
      v-if="pending && confirmation.workingTimeLine"
      class="text-sm text-muted"
    >
      {{ t('huvela.intranet.announcements.reader.working_time') }}
    </p>
    <p
      v-if="attested"
      class="text-sm"
    >
      {{ t('huvela.intranet.announcements.reader.attested', { date: format.date(attested.heldOn, { dateStyle: 'long' }) }) }}
      <NuxtLink
        to="/huvela/me/confirmations"
        class="text-primary underline"
      >
        {{ t('huvela.intranet.announcements.reader.attested_link') }}
      </NuxtLink>
    </p>
    <p
      v-if="confirmation.policy"
      class="text-sm"
    >
      {{ t(`huvela.intranet.announcements.reader.policy.${confirmation.policy.acceptance}`) }}
      <NuxtLink
        v-if="confirmation.policy.acceptance === 'pending'"
        to="/huvela/me/policies"
        class="text-primary underline"
      >
        {{ t('huvela.intranet.announcements.reader.policy_link') }}
      </NuxtLink>
    </p>
    <ImansFormError
      v-if="error"
      :message="error"
    />
    <div
      v-if="pending"
      class="sticky bottom-0 -mx-4 -mb-4 flex flex-col gap-2 border-t border-default bg-default p-4"
    >
      <UButton
        block
        icon="i-lucide-check"
        :loading="confirm.pending"
        :label="t('huvela.intranet.announcements.reader.confirm')"
        @click="onConfirm"
      />
      <p class="text-sm text-muted">
        {{ t('huvela.intranet.announcements.reader.as_seen', { state: seen }) }}
      </p>
    </div>
    <p
      v-else
      class="text-sm text-muted"
    >
      {{ t('huvela.intranet.announcements.reader.as_seen', { state: seen }) }}
    </p>
  </section>
</template>
