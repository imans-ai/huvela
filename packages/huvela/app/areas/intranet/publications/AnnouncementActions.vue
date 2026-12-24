<script setup lang="ts">
/**
 * What happens to an announcement next: who it addresses and the warnings of `checkPublication`
 * before publishing, each acknowledged by the author; review when it is required (another
 * communicator decides, never the author, and the approval binds this version); publishing now or
 * at a time (a schedule waits while review is pending); a pin for an important one; withdrawing
 * with a reason.
 */
import { computed, ref, watch } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { instantFromLocal, localFromInstant } from './dates';
import { useAnnouncementCommands, usePublicationCheck } from './queries';
import type { AnnouncementDraft, WarningCode } from './types';

const props = defineProps<{ draft: AnnouncementDraft }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const at = ref('');
const pinUntil = ref('');
const acknowledged = ref<WarningCode[]>([]);
const withdrawOpen = ref(false);
const reason = ref('');
const failure = ref<string | null>(null);

watch(() => props.draft, (draft) => {
  at.value = localFromInstant(draft.scheduledAt);
  pinUntil.value = localFromInstant(draft.pinnedUntil);
  acknowledged.value = [];
  failure.value = null;
}, { immediate: true });

const check = usePublicationCheck(() => props.draft.id, () => instantFromLocal(at.value));
const commands = useAnnouncementCommands(() => props.draft.id);
const withdrawn = computed(() => props.draft.lifecycle === 'archived');
const releasable = computed(() => props.draft.publishedNumber !== props.draft.currentNumber);
const reviewOpen = computed(() => props.draft.review !== null && ['pending', 'returned'].includes(props.draft.review.state));
const mayPublishNow = computed(() => !props.draft.reviewRequired || props.draft.approved);
const warningItems = computed(() => (check.data?.warnings ?? []).map(warning => ({
  value: warning.code,
  label: t(`huvela.intranet.publications.warnings.${warning.code}`, { ...warning.params }),
})));

function done(result: unknown, message: string | undefined) {
  if (!result) {
    failure.value = message ?? null;
    return;
  }
  failure.value = null;
  emit('changed');
}

async function submit() {
  done(await commands.submit.run({}, { expectedVersion: props.draft.version }), commands.submit.message);
}
async function publishNow(scheduled: boolean) {
  const input = { at: scheduled ? instantFromLocal(at.value) : null, acknowledged: [...acknowledged.value] };
  done(await commands.publish.run(input, { expectedVersion: props.draft.version }), commands.publish.message);
}
async function setPin(clear: boolean) {
  done(await commands.pin.run({ until: clear ? null : instantFromLocal(pinUntil.value) }, { expectedVersion: props.draft.version }), commands.pin.message);
}
async function withdraw() {
  const result = await commands.withdraw.run({ reason: reason.value.trim() }, { expectedVersion: props.draft.version });
  if (result) withdrawOpen.value = false;
  done(result, commands.withdraw.message);
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <ImansFormError
      v-if="failure"
      :message="failure"
    />
    <section class="flex flex-col gap-2">
      <ImansSectionHeader :title="t('huvela.intranet.publications.actions.state')" />
      <span class="flex flex-wrap items-center gap-2">
        <UBadge
          variant="subtle"
          color="neutral"
          :label="t(`huvela.intranet.publications.lifecycles.${draft.lifecycle}`)"
        />
        <UBadge
          v-if="draft.reviewRequired"
          variant="outline"
          :color="draft.approved ? 'success' : 'warning'"
          :icon="draft.approved ? 'i-lucide-badge-check' : 'i-lucide-hourglass'"
          :label="t(draft.approved ? 'huvela.intranet.publications.actions.approved' : reviewOpen ? 'huvela.intranet.publications.actions.in_review' : 'huvela.intranet.publications.actions.review_required')"
        />
      </span>
      <p class="text-sm text-muted">
        {{ t('huvela.intranet.publications.actions.version_line', { current: draft.currentNumber, published: draft.publishedNumber ?? '—' }) }}
      </p>
      <p
        v-if="draft.scheduledAt"
        class="text-sm"
      >
        {{ t('huvela.intranet.publications.actions.scheduled_for', { date: format.instant(draft.scheduledAt) }) }}
      </p>
      <p
        v-if="withdrawn && draft.withdrawnReason"
        class="text-sm"
      >
        {{ t('huvela.intranet.publications.actions.withdrawn_because', { reason: draft.withdrawnReason }) }}
      </p>
    </section>

    <section
      v-if="!withdrawn && releasable"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader :title="t('huvela.intranet.publications.actions.before')" />
      <p
        v-if="check.data"
        class="text-sm"
      >
        {{ t('huvela.intranet.publications.actions.addressed', { count: check.data.addressed }, check.data.addressed) }}
      </p>
      <UCheckboxGroup
        v-if="warningItems.length > 0"
        v-model="acknowledged"
        :legend="t('huvela.intranet.publications.actions.acknowledge')"
        :items="warningItems"
      />
      <p
        v-else-if="check.data"
        class="text-sm text-muted"
      >
        {{ t('huvela.intranet.publications.actions.no_warnings') }}
      </p>
      <UFormField
        name="at"
        :label="t('huvela.intranet.publications.fields.publish_at')"
        :description="t('huvela.intranet.publications.actions.publish_at_help')"
      >
        <UInput
          v-model="at"
          type="datetime-local"
        />
      </UFormField>
      <div class="flex flex-wrap gap-2">
        <UButton
          v-if="draft.reviewRequired && !draft.approved && !reviewOpen"
          icon="i-lucide-send"
          :loading="commands.submit.pending"
          :label="t('huvela.intranet.publications.actions.submit')"
          @click="submit()"
        />
        <UButton
          v-if="mayPublishNow"
          icon="i-lucide-megaphone"
          :loading="commands.publish.pending"
          :label="t('huvela.intranet.publications.actions.publish_now')"
          @click="publishNow(false)"
        />
        <UButton
          v-if="at"
          color="neutral"
          variant="outline"
          icon="i-lucide-calendar-clock"
          :loading="commands.publish.pending"
          :label="t('huvela.intranet.publications.actions.schedule')"
          @click="publishNow(true)"
        />
      </div>
    </section>

    <section
      v-if="!withdrawn && draft.lifecycle === 'published' && draft.priority === 'important'"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader :title="t('huvela.intranet.publications.actions.pin')" />
      <UFormField
        name="until"
        :label="t('huvela.intranet.publications.fields.pinned_until')"
        :description="t('huvela.intranet.publications.actions.pin_help')"
      >
        <UInput
          v-model="pinUntil"
          type="datetime-local"
        />
      </UFormField>
      <div class="flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-pin"
          :disabled="!pinUntil"
          :loading="commands.pin.pending"
          :label="t('huvela.intranet.publications.actions.pin_save')"
          @click="setPin(false)"
        />
        <UButton
          v-if="draft.pinnedUntil"
          color="neutral"
          variant="ghost"
          icon="i-lucide-pin-off"
          :label="t('huvela.intranet.publications.actions.unpin')"
          @click="setPin(true)"
        />
      </div>
    </section>

    <section
      v-if="!withdrawn"
      class="flex flex-col gap-2"
    >
      <UButton
        class="self-start"
        color="error"
        variant="outline"
        icon="i-lucide-archive-x"
        :label="t('huvela.intranet.publications.actions.withdraw')"
        @click="withdrawOpen = true"
      />
    </section>

    <ImansFormSlideover
      v-model:open="withdrawOpen"
      :title="t('huvela.intranet.publications.actions.withdraw')"
      form-id="intranet-withdraw-form"
      :submit-label="t('huvela.intranet.publications.actions.withdraw')"
      :loading="commands.withdraw.pending"
      :dirty="reason.length > 0"
    >
      <template #intro>
        {{ t('huvela.intranet.publications.actions.withdraw_intro') }}
      </template>
      <form
        id="intranet-withdraw-form"
        class="flex flex-col gap-4"
        @submit.prevent="withdraw()"
      >
        <UFormField
          name="reason"
          :label="t('huvela.intranet.publications.fields.reason')"
          required
        >
          <UTextarea
            v-model="reason"
            class="w-full"
          />
        </UFormField>
      </form>
    </ImansFormSlideover>
  </div>
</template>
