<script setup lang="ts">
/**
 * The History tab of the Person Record: the Person's career history as HR sees it, with a switch
 * for Corrections and cancelled Movements, and "Start a Movement" on each current relationship.
 * Each relationship shows its fact lanes (`HistoryLanes`) above its list, which stays as the twin.
 * Props and events as every Record tab; it follows the record's "as of" date: the history stops at
 * that day and the lanes shade what lies after it.
 */
import { computed, ref } from 'vue';
import type { PersonRecord } from '../../identity/persons/types';
import StartMovementButton from '../engine/StartMovementButton.vue';
import CareerHistory from './CareerHistory.vue';
import HistoryLanes from './HistoryLanes.vue';
import type { HistorySource } from './types';

const props = withDefaults(defineProps<{
  record: PersonRecord;
  /** The record's "as of" date: the history up to that day, `null` for today. */
  asOf?: string | null;
}>(), { asOf: null });
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const session = useImansSession();
const includeAll = ref(false);
const source = computed<HistorySource>(() => ({ view: 'hr', personId: props.record.person.id }));
const mayStart = computed(() => !props.record.self && (session.can('huvela.movements.manage') || session.can('huvela.movements.request')));
const key = ref(0);

function saved() {
  key.value += 1;
  emit('changed');
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <ImansSectionHeader
      :title="t('huvela.people.movements_history.title')"
      :description="t('huvela.people.movements_history.description')"
    >
      <template #actions>
        <USwitch
          v-model="includeAll"
          :label="t('huvela.people.movements_history.include_all')"
        />
      </template>
    </ImansSectionHeader>
    <CareerHistory
      :key="key"
      :source="source"
      :include-all="includeAll"
      :as-of="asOf"
    >
      <template #chapter-actions="{ chapter }">
        <StartMovementButton
          v-if="mayStart && chapter.end === null"
          :relationship-id="chapter.relationshipId"
          @saved="saved"
        />
      </template>
      <template #chapter-picture="{ chapter }">
        <HistoryLanes
          :chapter="chapter"
          :as-of="asOf"
        />
      </template>
    </CareerHistory>
  </div>
</template>
