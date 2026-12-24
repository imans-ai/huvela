<script setup lang="ts">
import { computed, ref } from 'vue';
import { ACCEPTED_FILES, toBase64, useOpenVersion } from '../../../kernel/documents';
import { useTimeFormat } from '../../../kernel/time';
import { localized } from './form-model';
import { useResultCommands } from './queries';
import type { ReviewView } from './types';

const props = defineProps<{ review: ReviewView }>();
const emit = defineEmits<{ changed: [] }>();
const { t, locale } = useI18n();
const time = useTimeFormat();
const download = useOpenVersion();
const commands = useResultCommands(() => props.review.id);
const mode = ref<'contest' | 'amend' | 'decide'>('contest');
const open = ref(false);
const code = ref<string>();
const note = ref('');
const summary = ref('');
const rating = ref<string>();
const outcome = ref<'changed' | 'reassess' | 'upheld'>('changed');
const files = ref<File[]>([]);
const fileError = ref(false);
const key = 'huvela.performance.results';
const details = computed(() => props.review.resultActions);
const choices = computed(() => (mode.value === 'contest'
  ? ['factual_error', 'missing_evidence', 'procedure_not_followed', 'other']
  : ['data_error', 'rater_set', 'redaction']).map(value => ({ value, label: t(`${key}.reasons.${value}`) })));
const ratings = computed(() => (props.review.scale ?? []).map(label => ({ value: label.code, label: localized(label.name, locale.value) })));
const active = computed(() => commands[mode.value]);
const outcomes = computed(() => ['changed', 'reassess', 'upheld'].map(value => ({ value, label: t(`${key}.states.${value}`) })));
const formId = useId();

function show(action: typeof mode.value) {
  mode.value = action;
  code.value = undefined;
  rating.value = undefined;
  note.value = '';
  summary.value = '';
  outcome.value = 'changed';
  files.value = [];
  fileError.value = false;
  open.value = true;
}

function selectFiles(event: Event) {
  files.value = Array.from((event.target as HTMLInputElement).files ?? []);
  fileError.value = files.value.length > 3 || files.value.some(file => file.size === 0 || file.size > 2_000_000);
}

async function submit() {
  const changes = { summary: summary.value.trim() || undefined, finalRating: rating.value };
  const options = { expectedVersion: props.review.version };
  let result: unknown;
  if (mode.value === 'contest' && code.value && note.value.trim() && !fileError.value) {
    const attachments = await Promise.all(files.value.map(async file => ({ name: file.name, content: toBase64(new Uint8Array(await file.arrayBuffer())) })));
    result = await commands.contest.run({ ground: code.value, text: note.value, files: attachments }, options);
  }
  if (mode.value === 'amend' && code.value) result = await commands.amend.run({ reason: code.value, changes, note: note.value.trim() || undefined }, options);
  if (mode.value === 'decide' && details.value?.latestContest && details.value.decidingVersion !== null && note.value.trim()) {
    result = await commands.decide.run({ caseId: details.value.latestContest.caseId, caseVersion: details.value.decidingVersion, reasoning: note.value,
      changes, reassess: outcome.value === 'reassess', uphold: outcome.value === 'upheld' });
  }
  if (result) {
    open.value = false;
    emit('changed');
  }
}
</script>

<template>
  <div
    v-if="details"
    class="flex flex-col items-start gap-3"
  >
    <p
      v-if="details.contest"
      class="text-sm text-muted"
    >
      {{ t(`${key}.deadline`, { date: time.date(details.contest.deadline) }) }}
    </p>
    <div
      v-if="details.latestContest"
      class="space-y-1"
    >
      <UBadge
        color="neutral"
        variant="subtle"
      >
        {{ t(`${key}.states.${details.latestContest.state}`) }}
      </UBadge>
      <p class="text-sm">
        {{ t(`${key}.reasons.${details.latestContest.ground}`) }}: {{ details.latestContest.text }}
      </p>
      <p
        v-if="details.latestContest.reasoning"
        class="text-sm"
      >
        {{ details.latestContest.reasoning }}
      </p>
      <UButton
        v-for="file in details.latestContest.files ?? []"
        :key="file.id"
        color="neutral"
        variant="ghost"
        :loading="download.pending === file.versionId"
        @click="download.open(file.versionId)"
      >
        {{ file.name }}
      </UButton>
      <p
        v-if="download.failure"
        class="text-sm text-error"
      >
        {{ t(`${key}.download_error`) }}
      </p>
    </div>
    <UButton
      v-if="details.contest?.canOpen"
      color="neutral"
      variant="outline"
      @click="show('contest')"
    >
      {{ t(`${key}.contest`) }}
    </UButton>
    <UButton
      v-if="details.canAmend"
      color="neutral"
      variant="outline"
      @click="show('amend')"
    >
      {{ t(`${key}.amend`) }}
    </UButton>
    <UButton
      v-if="details.decidingVersion !== null"
      color="neutral"
      variant="outline"
      @click="show('decide')"
    >
      {{ t(`${key}.decide`) }}
    </UButton>
    <ImansFormSlideover
      v-model:open="open"
      :title="t(`${key}.${mode}`)"
      :form-id="formId"
      :submit-label="t(`${key}.submit`)"
      :loading="active.pending"
    >
      <form
        :id="formId"
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <ImansFormError
          v-if="active.message"
          :message="active.message"
        />
        <UFormField
          v-if="mode !== 'decide'"
          name="reason"
          :label="t(`${key}.reason`)"
          required
        >
          <USelect
            v-model="code"
            :items="choices"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="mode === 'contest'"
          name="files"
          :label="t(`${key}.files`)"
          :error="fileError ? t(`${key}.file_limit`) : undefined"
        >
          <UInput
            type="file"
            multiple
            :accept="ACCEPTED_FILES"
            @change="selectFiles"
          />
        </UFormField>
        <UFormField
          v-if="mode === 'decide'"
          name="outcome"
          :label="t(`${key}.outcome`)"
          required
        >
          <USelect
            v-model="outcome"
            :items="outcomes"
            class="w-full"
          />
        </UFormField>
        <template v-if="mode === 'amend' || (mode === 'decide' && outcome === 'changed')">
          <p
            v-if="review.result"
            class="text-sm text-muted"
          >
            {{ t(`${key}.current`, { number: review.result.number }) }} {{ review.result.content.conclusion.summary }}
          </p>
          <UFormField
            name="summary"
            :label="t(`${key}.summary`)"
          >
            <UTextarea
              v-model="summary"
              class="w-full"
              :maxlength="5000"
            />
          </UFormField>
          <UFormField
            v-if="ratings.length && review.result?.content.finalRating"
            name="rating"
            :label="t(`${key}.rating`)"
          >
            <USelect
              v-model="rating"
              :items="ratings"
              class="w-full"
            />
          </UFormField>
        </template>
        <UFormField
          name="note"
          :label="t(`${key}.note`)"
          :required="mode !== 'amend'"
          :hint="t(`${key}.notice`)"
        >
          <UTextarea
            v-model="note"
            class="w-full"
            :maxlength="5000"
          />
        </UFormField>
      </form>
    </ImansFormSlideover>
  </div>
</template>
