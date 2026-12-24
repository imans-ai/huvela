<script setup lang="ts">
/**
 * The professional's worklist (`/huvela/assessments/professional`): the Applications the viewer
 * applies, with who, which instrument and where each stands, never a score; recording a Feedback
 * Session and releasing a result that awaited one; recording an instrument's classification in a
 * country.
 */
import { ref } from 'vue';
import { HuvelaRegion } from '../../kernel/screens';
import ClassificationForm from './ClassificationForm.vue';
import SessionForm from './SessionForm.vue';
import { type WorklistEntry, localized } from './model';
import { useAssessmentAction, useProfessionalInstruments, useProfessionalWorklist } from './queries';

const { t, locale } = useI18n();
const toast = useToast();
const list = useProfessionalWorklist();
const instruments = useProfessionalInstruments();
const sessionFor = ref<WorklistEntry | null>(null);
const sessionOpen = ref(false);
const classifyOpen = ref(false);
const releasingId = ref('');
const release = useAssessmentAction<Record<string, never>, unknown>('POST', () => `professional/applications/${releasingId.value}/release`);

function openSession(item: WorklistEntry): void {
  sessionFor.value = item;
  sessionOpen.value = true;
}

async function onRelease(item: WorklistEntry): Promise<void> {
  releasingId.value = item.applicationId;
  const done = await release.run({});
  if (done) {
    toast.add({ title: t('huvela.assessments.professional.released', { name: item.personName }), color: 'success' });
    await list.refresh();
  }
  else {
    toast.add({ title: release.message ?? '', color: 'error' });
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <ImansToolbar>
      <template #actions>
        <UButton
          :label="t('huvela.assessments.professional.classify')"
          icon="i-lucide-scale"
          color="neutral"
          variant="outline"
          :disabled="!instruments.data"
          @click="classifyOpen = true"
        />
      </template>
    </ImansToolbar>
    <HuvelaRegion
      :query="list"
      :empty="{ icon: 'i-lucide-clipboard-check', title: t('huvela.assessments.professional.empty_title'), description: t('huvela.assessments.professional.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-2">
          <li
            v-for="item in data"
            :key="item.applicationId"
            class="flex min-h-16 flex-col gap-3 rounded-md border border-default p-4 @3xl:flex-row @3xl:items-center @3xl:justify-between"
          >
            <div class="flex flex-col gap-1">
              <span class="font-medium">{{ item.personName }}</span>
              <span class="text-sm text-muted">{{ localized(item.name, locale) }}</span>
              <span class="text-sm text-muted">
                {{ t(`huvela.assessments.application_states.${item.state}`) }}
                <template v-if="item.resultState"> · {{ t(`huvela.assessments.result_states.${item.resultState}`) }}</template>
                · {{ t('huvela.assessments.professional.sessions', { count: item.feedbackSessions }, item.feedbackSessions) }}
              </span>
            </div>
            <div class="flex flex-wrap gap-2">
              <UButton
                v-if="item.state === 'completed'"
                :label="t('huvela.assessments.professional.record_session')"
                color="neutral"
                variant="outline"
                @click="openSession(item)"
              />
              <UButton
                v-if="item.resultState === 'awaiting_feedback' && item.feedbackSessions > 0"
                :label="t('huvela.assessments.professional.release')"
                color="primary"
                :loading="release.pending && releasingId === item.applicationId"
                @click="onRelease(item)"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <SessionForm
      v-if="sessionFor"
      v-model:open="sessionOpen"
      :application-id="sessionFor.applicationId"
      :person-name="sessionFor.personName"
      @saved="list.refresh()"
    />
    <ClassificationForm
      v-model:open="classifyOpen"
      :instruments="instruments.data ?? []"
      @saved="instruments.refresh()"
    />
  </div>
</template>
