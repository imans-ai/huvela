<script setup lang="ts">
/**
 * Accept and Decline for a 1:1 Series proposed to the viewer. Declining ends the proposal; nothing
 * else changes.
 *
 * @example
 * <SeriesProposalActions :series="row" @changed="refresh" />
 */
import { ref } from 'vue';
import { useSeriesCommands } from './queries';

const props = defineProps<{ series: { id: string; version: number; counterpart: { displayName: string } } }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const toast = useToast();
const confirm = useImansConfirm();
const commands = useSeriesCommands(() => props.series.id);
const error = ref<string | null>(null);

async function accept(): Promise<void> {
  error.value = null;
  const done = await commands.accept.run({}, { expectedVersion: props.series.version });
  if (!done) {
    error.value = commands.accept.message ?? null;
    return;
  }
  toast.add({ title: t('huvela.performance.meetings.proposal.accepted'), color: 'success' });
  emit('changed');
}

async function decline(): Promise<void> {
  error.value = null;
  const confirmed = await confirm({
    title: t('huvela.performance.meetings.proposal.decline_title'),
    description: t('huvela.performance.meetings.proposal.decline_description', { name: props.series.counterpart.displayName }),
    confirmLabel: t('huvela.performance.meetings.proposal.decline'),
  });
  if (!confirmed) return;
  const done = await commands.end.run({}, { expectedVersion: props.series.version });
  if (!done) {
    error.value = commands.end.message ?? null;
    return;
  }
  emit('changed');
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="flex flex-wrap gap-2">
      <UButton
        icon="i-lucide-check"
        :loading="commands.accept.pending"
        :label="t('huvela.performance.meetings.proposal.accept')"
        @click="accept"
      />
      <UButton
        icon="i-lucide-x"
        color="neutral"
        variant="outline"
        :loading="commands.end.pending"
        :label="t('huvela.performance.meetings.proposal.decline')"
        @click="decline"
      />
    </div>
    <ImansFormError :message="error" />
  </div>
</template>
