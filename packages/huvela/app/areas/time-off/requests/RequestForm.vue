<script setup lang="ts">
/**
 * The request form, phone first: the type, the dates (a part of one day where the type allows it),
 * a note, and a live check while it is filled in: how much it counts in the type's unit ("assumed"
 * when no work pattern answered), the balance before and after, and who else under the same manager
 * is away. A protected type is a notice: no approval, HR confirms. "Send" sends at once; "Save as
 * draft" keeps it for later. Editing a draft or a returned request saves it (and "Send" sends it
 * again).
 */
import { computed, ref, watch } from 'vue';
import { quantityText } from '../entitlements/words';
import { typeName } from '../types';
import { DAY_PARTS, type RequestFormState, bodyOf, emptyRequest, previewable, requestSchema } from './forms';
import { useDraftRequest, useGiveNotice, usePreviewRequest, useSubmitRequest, useUpdateRequest } from './queries';
import type { RequestDetailView, RequestPreview, RequestResult, RequestableType } from './types';
import { useTimeFormat } from '../../../kernel/time';

const props = defineProps<{
  types: readonly RequestableType[];
  /** The relationship asked for; `null`: the viewer's own single one. */
  relationshipId: string | null;
  today: string;
  /** The request being edited (a draft or a returned one). */
  editing?: RequestDetailView | null;
  bankAvailableSeconds?: number;
}>();
const emit = defineEmits<{ saved: [result: RequestResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const format = useTimeFormat();
const initial = (): RequestFormState => {
  const editing = props.editing;
  const period = editing?.periods[0];
  if (editing && period) {
    return {
      absenceTypeCode: editing.type?.code ?? '',
      startsOn: period.startsOn,
      endsOn: period.endsOn,
      dayPart: period.dayPart,
      startTime: period.startTime?.slice(0, 5) ?? '',
      endTime: period.endTime?.slice(0, 5) ?? '',
      note: editing.note ?? '',
    };
  }
  return emptyRequest(props.today, props.types[0]?.code ?? '');
};
const form = useImansForm(requestSchema(key => t(key)), initial());
const preview = ref<RequestPreview | null>(null);
const asDraft = ref(false);

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  preview.value = null;
  asDraft.value = false;
});

const chosen = computed(() => props.types.find(type => type.code === form.state.absenceTypeCode) ?? null);
const isNotice = computed(() => chosen.value?.mode === 'notice');
const typeItems = computed(() => props.types.map(type => ({ value: type.code, label: typeName(type.name, locale.value, key => t(key)) })));
const dayPartItems = computed(() => DAY_PARTS.filter(part => part === 'full' || chosen.value?.partialDays)
  .map(part => ({ value: part, label: t(`huvela.time_off_requests.day_parts.${part}`) })));

const check = usePreviewRequest();
let timer: ReturnType<typeof setTimeout> | null = null;
watch(() => ({ ...form.state }), (state) => {
  if (timer) clearTimeout(timer);
  if (!open.value || !previewable(state)) {
    preview.value = null;
    return;
  }
  timer = setTimeout(async () => {
    const result = await check.run({ ...bodyOf(state, props.relationshipId), ...(props.editing ? { requestId: props.editing.id } : {}) });
    preview.value = result ?? null;
  }, 350);
}, { deep: true });

const q = (quantity: string | null) => (quantity === null ? '' : quantityText((key, named, plural) => t(key, named, plural), quantity, preview.value?.unit ?? chosen.value?.unit ?? null));

const draft = useDraftRequest();
const notice = useGiveNotice();
const update = useUpdateRequest(() => props.editing?.id ?? '');
const submit = useSubmitRequest(() => props.editing?.id ?? '');
const pending = computed(() => draft.pending || notice.pending || update.pending || submit.pending);
let idempotencyKey = crypto.randomUUID();
watch(open, (opened) => {
  if (opened) idempotencyKey = crypto.randomUUID();
});

async function onSubmit() {
  form.formError.value = null;
  const body = bodyOf(form.state, props.relationshipId);
  let result: RequestResult | undefined;
  let failure: string | undefined;
  if (props.editing) {
    const saved = await update.run(body, { expectedVersion: props.editing.version });
    failure = update.message;
    if (saved && !asDraft.value) {
      result = await submit.run({}, { expectedVersion: saved.version });
      failure = submit.message;
    }
    else {
      result = saved;
    }
  }
  else if (isNotice.value) {
    result = await notice.run(body, { idempotencyKey });
    failure = notice.message;
  }
  else {
    result = await draft.run({ ...body, submit: !asDraft.value }, { idempotencyKey });
    failure = draft.message;
  }
  if (!result) {
    form.formError.value = failure ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', result);
}

function saveDraft() {
  asDraft.value = true;
  void onSubmit();
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(editing ? 'huvela.time_off_requests.form.title_edit' : 'huvela.time_off_requests.form.title')"
    :form-id="form.id"
    :submit-label="t(isNotice ? 'huvela.time_off_requests.form.give_notice' : 'huvela.time_off_requests.form.send')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(isNotice ? 'huvela.time_off_requests.form.intro_notice' : 'huvela.time_off_requests.form.intro') }}
      <p v-if="props.bankAvailableSeconds !== undefined">
        {{ t('huvela.time_off.handoffs.available_hours', { hours: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(props.bankAvailableSeconds / 3600) }) }}
      </p>
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="absenceTypeCode"
        :label="t('huvela.time_off_requests.form.type')"
        required
      >
        <USelect
          v-model="form.state.absenceTypeCode"
          class="w-full"
          :items="typeItems"
          :disabled="Boolean(editing)"
        />
      </UFormField>
      <UFormField
        name="startsOn"
        :label="t('huvela.time_off_requests.form.starts_on')"
        required
      >
        <UInput
          v-model="form.state.startsOn"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        v-if="dayPartItems.length > 1"
        name="dayPart"
        :label="t('huvela.time_off_requests.form.day_part')"
      >
        <USelect
          v-model="form.state.dayPart"
          class="w-full"
          :items="dayPartItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.dayPart === 'full'"
        name="endsOn"
        :label="t('huvela.time_off_requests.form.ends_on')"
        required
      >
        <UInput
          v-model="form.state.endsOn"
          class="w-full"
          type="date"
        />
      </UFormField>
      <div
        v-if="form.state.dayPart === 'interval'"
        class="grid grid-cols-2 gap-3"
      >
        <UFormField
          name="startTime"
          :label="t('huvela.time_off_requests.form.start_time')"
          required
        >
          <UInput
            v-model="form.state.startTime"
            class="w-full"
            type="time"
          />
        </UFormField>
        <UFormField
          name="endTime"
          :label="t('huvela.time_off_requests.form.end_time')"
          required
        >
          <UInput
            v-model="form.state.endTime"
            class="w-full"
            type="time"
          />
        </UFormField>
      </div>
      <UFormField
        name="note"
        :label="t('huvela.time_off_requests.form.note')"
        :description="t('huvela.time_off_requests.form.note_help')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>

      <section
        v-if="preview"
        class="flex flex-col gap-2 rounded-md border border-default p-3 text-sm"
        aria-live="polite"
      >
        <p
          v-if="preview.problemKey"
          class="text-error"
        >
          {{ t(preview.problemKey, { ...preview.problemParams }) }}
        </p>
        <template v-else>
          <p class="font-medium text-highlighted">
            {{ t('huvela.time_off_requests.preview.counts', { quantity: q(preview.quantity) }) }}
          </p>
          <p
            v-if="preview.assumed"
            class="text-muted"
          >
            {{ t('huvela.time_off_requests.preview.assumed') }}
          </p>
          <p
            v-if="preview.balance === 'ok' || preview.balance === 'negative'"
            class="text-default"
          >
            {{ t('huvela.time_off_requests.preview.after', { before: q(preview.availableBefore), after: q(preview.availableAfter) }) }}
          </p>
          <p
            v-if="preview.balance === 'negative'"
            class="text-warning"
          >
            {{ t('huvela.time_off_requests.preview.negative') }}
          </p>
          <p
            v-if="preview.balance === 'shortfall'"
            class="text-error"
          >
            {{ t('huvela.time_off_requests.preview.shortfall', { available: q(preview.availableBefore) }) }}
          </p>
          <p
            v-if="preview.mode === 'notice'"
            class="text-muted"
          >
            {{ t('huvela.time_off_requests.preview.notice') }}
          </p>
          <div v-if="preview.coverage.length > 0">
            <p class="font-medium text-highlighted">
              {{ t('huvela.time_off_requests.preview.coverage', preview.coverage.length) }}
            </p>
            <ul
              role="list"
              class="mt-1 flex flex-col gap-1"
            >
              <li
                v-for="entry in preview.coverage"
                :key="`${entry.relationshipId}-${entry.from}-${entry.kind}`"
                class="text-muted"
              >
                {{ t(`huvela.time_off_requests.coverage.${entry.kind}`, { name: entry.name, from: format.date(entry.from), to: format.date(entry.to) }) }}
              </li>
            </ul>
          </div>
        </template>
      </section>

      <UButton
        v-if="!isNotice"
        :label="t('huvela.time_off_requests.form.save_draft')"
        color="neutral"
        variant="outline"
        class="justify-center"
        :loading="pending"
        @click="saveDraft"
      />
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
