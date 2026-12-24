<script setup lang="ts">
/**
 * The collection of a Hiring Case as a path of sections, the frame My hiring and HR's assisted
 * entry share: each section a stage with its state in words and icon (done, the hire's action,
 * returned with the reason, waiting for review), vertical on a phone and across from `@3xl`.
 * Selecting a section docks it beneath the path: its form while something is asked, what was sent
 * while it waits for review, and the reason when HR returned it. The path is its own list: every
 * section is a button in reading order.
 */
import { computed, ref } from 'vue';
import { StageTrack, defaultStage, useStageTrackCopy } from '../../../kernel/visual';
import SectionForm from './SectionForm.vue';
import { type CollectionMode, type SectionChanged, type SectionView, actionsLeft, sectionStages } from './types';

const props = defineProps<{ caseId: string; sections: readonly SectionView[]; mode: CollectionMode; editable: boolean }>();
const emit = defineEmits<{ saved: [changed: SectionChanged] }>();

const { t } = useI18n();
const selected = ref<string | undefined>(undefined);
const copy = useStageTrackCopy(() => t('huvela.journeys.hiring.collection.title'));

const stateLabel = (section: SectionView) => (props.mode === 'participant'
  ? t(`huvela.journeys.hiring.participant_states.${section.participantState}`)
  : t(`huvela.journeys.hiring.section_states.${section.state}`));
const stages = computed(() => sectionStages(props.sections, key => t(key), stateLabel));
const left = computed(() => actionsLeft(props.sections));
/** The section docked under the path: the one chosen, else the track's own default. */
const current = computed<SectionView | null>(() => {
  const key = selected.value ?? defaultStage(stages.value);
  return props.sections.find(section => section.key === key) ?? null;
});
const showsForm = computed(() => current.value !== null && props.editable && current.value.fields.length > 0 && current.value.state !== 'accepted');
const fieldLabel = (key: string) => t(current.value?.fields.find(field => field.key === key)?.labelKey ?? key);

function onSaved(changed: SectionChanged): void {
  const next = props.sections.find(section => section.key !== changed.section && section.participantState === 'your_action');
  if (next) selected.value = next.key;
  emit('saved', changed);
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <p class="text-sm text-muted">
      {{ left === 0 ? t('huvela.journeys.hiring.collection.nothing_left') : t('huvela.journeys.hiring.collection.left', { count: left }, left) }}
    </p>
    <StageTrack
      v-model:selected="selected"
      :stages="stages"
      :copy="copy"
    >
      <template #stage>
        <div
          v-if="current"
          class="flex flex-col gap-4 rounded-md border border-default p-4"
        >
          <h3 class="font-heading text-base font-medium text-highlighted">
            {{ t(current.labelKey) }}
          </h3>
          <UAlert
            v-if="current.state === 'returned' && current.returnReason"
            icon="i-lucide-corner-up-left"
            color="warning"
            variant="subtle"
            :title="t('huvela.journeys.hiring.collection.returned_title')"
            :description="current.returnReason"
          />
          <p
            v-if="current.state === 'submitted'"
            class="text-sm text-muted"
          >
            {{ t('huvela.journeys.hiring.collection.under_review') }}
          </p>
          <p
            v-else-if="current.state === 'on_file' || current.state === 'accepted'"
            class="text-sm text-muted"
          >
            {{ current.state === 'on_file' ? t('huvela.journeys.hiring.collection.on_file') : t('huvela.journeys.hiring.collection.accepted') }}
          </p>
          <SectionForm
            v-if="showsForm"
            :key="`${current.key}-${current.version}`"
            :case-id="caseId"
            :section="current"
            :mode="mode"
            @saved="onSaved"
          />
          <dl
            v-else-if="current.values"
            class="grid grid-cols-1 gap-2 text-sm @3xl:grid-cols-2"
          >
            <div
              v-for="(value, key) in current.values"
              :key="key"
            >
              <dt class="text-muted">
                {{ fieldLabel(String(key)) }}
              </dt>
              <dd class="text-default">
                {{ value ?? '—' }}
              </dd>
            </div>
          </dl>
        </div>
      </template>
    </StageTrack>
  </div>
</template>
