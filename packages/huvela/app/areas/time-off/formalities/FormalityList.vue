<script setup lang="ts">
/**
 * The Formalities of one absence: each step with who is responsible, its due date and how it was
 * counted, its timing (overdue computed now), and how it was completed: by the area that owns the
 * act, or recorded outside Huvela with its evidence. HR records a step locally or waives it.
 * Embedded by the absence page and the leave panel.
 */
import { ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import CompleteFormalityForm from './CompleteFormalityForm.vue';
import { useAbsenceFormalities } from './queries';
import { type Formality, formalityTitleKey, timingColor } from './types';

const props = withDefaults(defineProps<{ absenceId: string; canManage?: boolean }>(), { canManage: false });

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.time_off.formalities';
const formalities = useAbsenceFormalities(() => props.absenceId);
const selected = ref<Formality | null>(null);
const mode = ref<'complete' | 'waive'>('complete');
const formOpen = ref(false);

function act(formality: Formality, next: 'complete' | 'waive') {
  selected.value = formality;
  mode.value = next;
  formOpen.value = true;
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t(`${KEY}.title`)"
      :level="3"
    />
    <HuvelaRegion
      :query="formalities"
      :empty="{ icon: 'i-lucide-list-checks', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-2">
          <li
            v-for="formality in data"
            :key="formality.id"
            class="flex flex-col gap-2 rounded-md border border-default p-3"
          >
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium text-highlighted">{{ t(formalityTitleKey(formality)) }}</span>
              <UBadge
                :label="t(`${KEY}.timings.${formality.timing}`)"
                :color="timingColor(formality.timing)"
                variant="subtle"
              />
              <UBadge
                v-if="formality.state === 'needs_rework'"
                :label="t(`${KEY}.states.needs_rework`)"
                color="warning"
                variant="subtle"
              />
            </div>
            <span class="text-sm text-muted">
              {{ t(`${KEY}.responsible.${formality.responsible}`) }}<template v-if="formality.dueOn"> · {{ t(`${KEY}.due_on`, { date: format.date(formality.dueOn) }) }}</template>
            </span>
            <span
              v-if="formality.state === 'done'"
              class="text-sm text-default"
            >
              {{ t(formality.completion === 'authoritative' ? `${KEY}.completion.authoritative` : `${KEY}.completion.recorded_locally`) }}<template v-if="formality.evidenceReference"> · {{ formality.evidenceReference }}</template>
            </span>
            <span
              v-if="formality.state === 'waived'"
              class="text-sm text-default"
            >{{ t(`${KEY}.states.waived`) }}<template v-if="formality.note"> · {{ formality.note }}</template></span>
            <div
              v-if="props.canManage && (formality.state === 'open' || formality.state === 'needs_rework')"
              class="flex flex-wrap gap-2"
            >
              <UButton
                color="neutral"
                variant="outline"
                :label="t(`${KEY}.record_locally`)"
                @click="act(formality, 'complete')"
              />
              <UButton
                color="neutral"
                variant="ghost"
                :label="t(`${KEY}.waive`)"
                @click="act(formality, 'waive')"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <CompleteFormalityForm
      v-if="selected"
      v-model:open="formOpen"
      :formality="selected"
      :mode="mode"
      @saved="formalities.refresh()"
    />
  </section>
</template>
