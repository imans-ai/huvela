<script setup lang="ts">
/**
 * The "Time off" tab of the Person Record: the Person's absences the viewer may see, current and
 * upcoming first, with health types and treatments only for a reader of their classes. A holder of
 * `huvela.time_off.manage` records an absence here for one of the Person's relationships.
 * Props and events as every Record tab.
 */
import { computed, ref } from 'vue';
import { type PersonRecord, useRelationshipFacts } from '../../people';
import { HuvelaRegion } from '../../../kernel/screens';
import AbsenceForm from './AbsenceForm.vue';
import AbsenceTable from './AbsenceTable.vue';
import { usePersonAbsences } from './queries';
import type { RelationshipChoice } from './types';

const props = defineProps<{ record: PersonRecord }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const session = useImansSession();
const personId = computed(() => props.record.person.id);
const mayRecord = computed(() => session.can('huvela.time_off.manage') && !props.record.self);

const absences = usePersonAbsences(personId);
const employment = useRelationshipFacts(personId);
const choices = computed<RelationshipChoice[]>(() => (employment.data?.relationships ?? [])
  .filter(item => item.employment !== null)
  .map(item => ({ id: item.id, legalEntityId: item.legalEntity.id, label: item.legalEntity.name })));
const formOpen = ref(false);

const current = computed(() => (absences.data?.items ?? []).filter(row => row.state !== 'cancelled' && row.state !== 'dismissed'));
const closed = computed(() => (absences.data?.items ?? []).filter(row => row.state === 'cancelled' || row.state === 'dismissed'));

const empty = computed(() => ({
  icon: 'i-lucide-calendar-off',
  title: t('huvela.time_off.absences.tab.empty.title'),
  description: t('huvela.time_off.absences.tab.empty.description'),
}));

async function saved() {
  await absences.refresh();
  emit('changed');
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <ImansSectionHeader
        :title="t('huvela.time_off.absences.tab.title')"
        :description="t('huvela.time_off.absences.tab.description')"
        :level="3"
      />
      <UButton
        v-if="mayRecord && choices.length > 0"
        :label="t('huvela.time_off.absences.form.record_title')"
        icon="i-lucide-plus"
        color="primary"
        @click="formOpen = true"
      />
    </div>
    <HuvelaRegion
      :query="absences"
      :empty="empty"
    >
      <template #default>
        <div class="flex flex-col gap-6">
          <AbsenceTable
            :rows="current"
            :caption="t('huvela.time_off.absences.tab.title')"
            :show-person="false"
          />
          <div
            v-if="closed.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader
              :title="t('huvela.time_off.absences.tab.cancelled')"
              :level="4"
            />
            <AbsenceTable
              :rows="closed"
              :caption="t('huvela.time_off.absences.tab.cancelled')"
              :show-person="false"
            />
          </div>
        </div>
      </template>
    </HuvelaRegion>
    <AbsenceForm
      v-model:open="formOpen"
      :relationships="choices"
      @saved="saved"
    />
  </div>
</template>
