<script setup lang="ts">
/**
 * HR's review of the Collection Sections of a case: each section with its state, who sent it (the
 * hire, or HR as assisted entry), the values waiting for review (or "hidden" for a reviewer without
 * `personal_identity`), and the two outcomes: accept, which applies the values through the owning
 * area, or return with a reason the hire reads. A section on file is confirmed with one action. The
 * line manager never reviews (the server refuses).
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { useTimeFormat } from '../../../kernel/time';
import { useHiringCommands } from './queries';
import type { SectionChanged, SectionView } from './types';

const props = defineProps<{ caseId: string; sections: readonly SectionView[]; editable: boolean }>();
const emit = defineEmits<{ saved: [changed: SectionChanged] }>();

const { t } = useI18n();
const format = useTimeFormat();
const commands = useHiringCommands();

const STATE_COLORS: Readonly<Record<SectionView['state'], 'info' | 'warning' | 'success' | 'neutral'>> = {
  needed: 'neutral', submitted: 'warning', returned: 'info', accepted: 'success', on_file: 'success',
};
const STATE_ICONS: Readonly<Record<SectionView['state'], string>> = {
  needed: 'i-lucide-circle-dashed', submitted: 'i-lucide-hourglass', returned: 'i-lucide-corner-up-left', accepted: 'i-lucide-check', on_file: 'i-lucide-archive',
};

const fieldLabel = (section: SectionView, key: string) => t(section.fields.find(field => field.key === key)?.labelKey ?? key);
const reviewable = (section: SectionView) => props.editable && (section.state === 'submitted' || section.state === 'on_file');
const accepting = ref<string | null>(null);
const failure = ref<string | null>(null);

async function accept(section: SectionView): Promise<void> {
  accepting.value = section.key;
  failure.value = null;
  const saved = await commands.review.run({ caseId: props.caseId, section: section.key, outcome: 'accept', reason: null }, { expectedVersion: section.version });
  accepting.value = null;
  if (!saved) {
    failure.value = commands.review.message ?? null;
    return;
  }
  emit('saved', saved);
}

const returning = ref<SectionView | null>(null);
const open = computed({
  get: () => returning.value !== null,
  set: (value: boolean) => {
    if (!value) returning.value = null;
  },
});
const schema = z.object({ reason: z.string().trim().min(1).max(1000) });
const form = useImansForm(schema, { reason: '' });
watch(returning, (section) => {
  if (section) form.reset({ reason: '' });
});

async function onReturn(): Promise<void> {
  const section = returning.value;
  if (!section) return;
  const saved = await commands.review.run({ caseId: props.caseId, section: section.key, outcome: 'return', reason: form.state.reason.trim() }, { expectedVersion: section.version });
  if (!saved) {
    form.formError.value = commands.review.message ?? null;
    return;
  }
  form.markSaved();
  returning.value = null;
  emit('saved', saved);
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <ImansFormError :message="failure" />
    <ul
      role="list"
      class="flex flex-col divide-y divide-default"
    >
      <li
        v-for="section in sections"
        :key="section.key"
        class="flex min-h-16 flex-col gap-2 py-3"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium text-highlighted">{{ t(section.labelKey) }}</span>
          <UBadge
            :icon="STATE_ICONS[section.state]"
            :label="t(`huvela.journeys.hiring.section_states.${section.state}`)"
            :color="STATE_COLORS[section.state]"
            variant="subtle"
          />
          <UBadge
            v-if="section.enteredBy === 'staff' && section.state !== 'needed'"
            icon="i-lucide-user-cog"
            :label="t('huvela.journeys.hiring.review.assisted')"
            color="neutral"
            variant="outline"
          />
        </div>
        <p
          v-if="section.submittedAt"
          class="text-sm text-muted"
        >
          {{ t('huvela.journeys.hiring.review.sent_at', { date: format.instant(section.submittedAt) }) }}
        </p>
        <p
          v-if="section.returnReason && section.state === 'returned'"
          class="text-sm text-default"
        >
          {{ t('huvela.journeys.hiring.review.returned_because', { reason: section.returnReason }) }}
        </p>
        <dl
          v-if="section.values"
          class="grid grid-cols-1 gap-2 text-sm @3xl:grid-cols-2"
        >
          <div
            v-for="(value, key) in section.values"
            :key="key"
          >
            <dt class="text-muted">
              {{ fieldLabel(section, String(key)) }}
            </dt>
            <dd class="text-default">
              {{ value ?? '—' }}
            </dd>
          </div>
        </dl>
        <p
          v-else-if="section.state === 'submitted' && section.valuesHidden"
          class="text-sm text-muted"
        >
          {{ t('huvela.journeys.hiring.review.values_hidden') }}
        </p>
        <div
          v-if="reviewable(section)"
          class="flex flex-wrap gap-2"
        >
          <UButton
            icon="i-lucide-check"
            :label="section.state === 'on_file' ? t('huvela.journeys.hiring.review.confirm_on_file') : t('huvela.journeys.hiring.review.accept')"
            :loading="accepting === section.key"
            @click="accept(section)"
          />
          <UButton
            v-if="section.state === 'submitted'"
            icon="i-lucide-corner-up-left"
            color="neutral"
            variant="outline"
            :label="t('huvela.journeys.hiring.review.return')"
            @click="returning = section"
          />
        </div>
      </li>
    </ul>
    <ImansFormSlideover
      v-model:open="open"
      :title="t('huvela.journeys.hiring.review.return_title')"
      :form-id="form.id"
      :submit-label="t('huvela.journeys.hiring.review.return')"
      :loading="commands.review.pending"
      :dirty="form.isDirty.value"
    >
      <template #intro>
        {{ t('huvela.journeys.hiring.review.return_intro') }}
      </template>
      <UForm
        :id="form.id"
        :ref="form.id"
        :schema="form.schema"
        :state="form.state"
        class="flex flex-col gap-4"
        @submit="onReturn"
      >
        <UFormField
          name="reason"
          :label="t('huvela.journeys.hiring.review.reason')"
          required
        >
          <UTextarea
            v-model="form.state.reason"
            class="w-full"
            :rows="4"
          />
        </UFormField>
        <ImansFormError :message="form.formError.value" />
      </UForm>
    </ImansFormSlideover>
  </div>
</template>
