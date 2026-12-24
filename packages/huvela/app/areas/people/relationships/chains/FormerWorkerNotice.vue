<script setup lang="ts">
/**
 * Rehire detection, for the new-person step and the draft step: among the Persons given (the
 * duplicate candidates, the Person a draft is for), those whose every relationship has ended are
 * proposed as a rehire of the same Person instead of a new Person. Shows nothing when none is.
 * Emits `rehire` with the Person and their last relationship, for the page to continue with the
 * rehire option of the Employment tab.
 */
import { ref, watch } from 'vue';
import { useTimeFormat } from '../../../../kernel/time';
import { useFormerWorkers } from './queries';
import type { FormerWorker } from './types';

const props = defineProps<{ personIds: readonly string[] }>();
const emit = defineEmits<{ rehire: [worker: FormerWorker] }>();

const { t } = useI18n();
const format = useTimeFormat();
const lookup = useFormerWorkers();
const workers = ref<readonly FormerWorker[]>([]);

watch(() => props.personIds.join(','), async () => {
  if (props.personIds.length === 0) {
    workers.value = [];
    return;
  }
  workers.value = (await lookup.run({ personIds: props.personIds })) ?? [];
}, { immediate: true });
</script>

<template>
  <UAlert
    v-for="worker in workers"
    :key="worker.personId"
    color="info"
    variant="subtle"
    icon="i-lucide-user-round-check"
    :title="t('huvela.people.relationships_chains.rehire.title')"
    :description="t('huvela.people.relationships_chains.rehire.description', { date: format.date(worker.end) })"
    :actions="[{ label: t('huvela.people.relationships_chains.rehire.action'), color: 'neutral', variant: 'outline', onClick: () => emit('rehire', worker) }]"
  />
</template>
