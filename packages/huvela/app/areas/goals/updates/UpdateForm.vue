<script setup lang="ts">
/**
 * Posts a Goal Update, or corrects one with a reason, in a slideover (the UX note). One view: the
 * status, then each Key Result the viewer may report with its field and, right under it, the
 * sparkline of its Readings with the new value drawn as a dashed preview and the progress it would
 * give, so the effect is seen before saving; then the note in three parts and an evidence link. On
 * a phone the fields come first and each sparkline under its field.
 *
 * Someone recording for the owner is told so, and the status is offered only where the cycle lets
 * them declare it; a Reporter gets their own lines alone. Untouched fields record no Reading. A
 * create sends an idempotency key (one per opened form); a refusal lands on the field it names.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { ChartFrame } from '../../../kernel/visual';
import { newIdempotencyKey, placeRefusal } from '../cycles';
import { type GoalDetail, type KeyResultView, formatMeasure } from '../plans/model';
import {
  DECLARED_STATUSES, type DeclaredStatus, type GoalUpdatesView, type UpdateFormState, type UpdateView, emptyUpdate, isNumeric, previewOf, seriesOf, updateBody, updateFieldOf,
  updateToForm,
} from './model';
import { useCorrectUpdate, usePostUpdate } from './queries';

const props = withDefaults(defineProps<{
  goal: GoalDetail;
  updates: GoalUpdatesView;
  /** Today in the goal's cycle, as `YYYY-MM-DD`. */
  today: string;
  /** The update being corrected, or `null` for a new one. */
  correcting?: UpdateView | null;
}>(), { correcting: null });
const emit = defineEmits<{ saved: [view: GoalUpdatesView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const KEY = 'huvela.goals.updates.form';

const lines = computed<KeyResultView[]>(() => props.goal.keyResults.filter(line => props.updates.can.keyResultIds.includes(line.id)));
const untouched = computed<Record<string, string[]>>(() => emptyUpdate(props.today, lines.value, props.updates.updates).milestones);

const schema = z.object({
  asOf: z.string().min(1),
  status: z.string(),
  progress: z.string().max(2000),
  obstacles: z.string().max(2000),
  nextSteps: z.string().max(2000),
  reason: z.string().max(1000),
  link: z.string().max(500),
  linkLabel: z.string().max(120),
});
type FormState = UpdateFormState & { reason: string };
const initial = (): FormState => ({ ...(props.correcting ? updateToForm(props.correcting, lines.value) : emptyUpdate(props.today, lines.value, props.updates.updates)), reason: '' });
const form = useImansForm(schema, initial());
const state = form.state;
let idempotencyKey = newIdempotencyKey();
watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = newIdempotencyKey();
});

const post = usePostUpdate(() => props.goal.id);
const correct = useCorrectUpdate(() => props.correcting?.id ?? '');
const pending = computed(() => post.pending || correct.pending);

const statusItems = computed(() => [
  { value: 'none', label: t(`${KEY}.no_status`) },
  ...DECLARED_STATUSES.map(status => ({ value: status, label: t(`huvela.goals.plans.statuses.${status}`) })),
]);
const binaryItems = computed(() => [
  { value: 'unanswered', label: t(`${KEY}.binary_unanswered`) },
  { value: 'yes', label: t(`${KEY}.binary_done`) },
  { value: 'no', label: t(`${KEY}.binary_not_done`) },
]);

const lastStatus = computed<DeclaredStatus | null>(() => {
  const status = props.updates.status;
  return status === 'on_track' || status === 'at_risk' || status === 'off_track' ? status : null;
});

function sameAsLast(): void {
  if (lastStatus.value) state.status = lastStatus.value;
}

function previewText(line: KeyResultView): string | null {
  const value = state.values[line.id] ?? '';
  const preview = previewOf(line, value);
  if (!preview) return null;
  if (preview.complies !== null) return preview.complies ? t(`${KEY}.preview_complies`) : t(`${KEY}.preview_not_complies`);
  return preview.progress === null ? null : t(`${KEY}.preview_progress`, { percent: Math.round(preview.progress * 100) });
}

const seriesRows = (line: KeyResultView) => seriesOf(props.updates.updates, line.id, { value: state.values[line.id] ?? '', on: state.asOf })
  .map(point => ({ asOf: point.asOf, value: point.value, preview: point.preview }));

function toggleMilestone(lineId: string, milestoneId: string, on: boolean | 'indeterminate'): void {
  const list = state.milestones[lineId] ?? [];
  state.milestones[lineId] = on === true ? [...new Set([...list, milestoneId])] : list.filter(id => id !== milestoneId);
}

async function onSubmit(): Promise<void> {
  const body = updateBody(state, { lines: lines.value, untouched: untouched.value, withNote: props.updates.can.note });
  const sent = props.updates.can.declareStatus ? body : { ...body, status: null };
  const saved = props.correcting
    ? await correct.run({ ...sent, reason: state.reason.trim() }, { idempotencyKey })
    : await post.run(sent, { idempotencyKey });
  if (!saved) {
    const command = props.correcting ? correct : post;
    const placed = placeRefusal(command.fields, path => updateFieldOf(path, sent));
    const message = command.message ?? '';
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, message])));
    if (placed.strip) form.formError.value = message;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="correcting ? t(`${KEY}.correct_title`) : t(`${KEY}.title`)"
    :form-id="form.id"
    :submit-label="correcting ? t(`${KEY}.correct_submit`) : t(`${KEY}.submit`)"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ updates.can.onBehalf ? t(`${KEY}.intro_on_behalf`, { title: goal.title }) : t(`${KEY}.intro`, { title: goal.title }) }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-6"
      @submit="onSubmit"
    >
      <UFormField
        v-if="correcting"
        name="reason"
        :label="t(`${KEY}.reason`)"
        required
      >
        <UTextarea
          v-model="state.reason"
          class="w-full"
          :rows="2"
          maxlength="1000"
        />
      </UFormField>

      <UFormField
        name="asOf"
        :label="t(`${KEY}.as_of`)"
        :description="t(`${KEY}.as_of_help`)"
        required
      >
        <UInput
          v-model="state.asOf"
          class="w-full"
          type="date"
          :max="today"
        />
      </UFormField>

      <UFormField
        v-if="updates.can.declareStatus"
        name="status"
        :label="t(`${KEY}.status`)"
        :description="t(`${KEY}.status_help`)"
      >
        <div class="flex flex-col gap-2">
          <URadioGroup
            v-model="state.status"
            :items="statusItems"
            orientation="vertical"
          />
          <UButton
            v-if="lastStatus && !correcting"
            :label="t(`${KEY}.no_change`, { status: t(`huvela.goals.plans.statuses.${lastStatus}`) })"
            icon="i-lucide-repeat"
            color="neutral"
            variant="outline"
            class="self-start"
            @click="sameAsLast"
          />
        </div>
      </UFormField>

      <section
        v-if="lines.length > 0"
        class="flex flex-col gap-4"
      >
        <ImansSectionHeader
          :title="t(`${KEY}.readings`)"
          :description="t(`${KEY}.readings_help`)"
          :level="3"
        />
        <div
          v-for="line in lines"
          :key="line.id"
          class="flex flex-col gap-3 rounded-md border border-default p-4"
        >
          <template v-if="isNumeric(line)">
            <UFormField
              :name="`values.${line.id}`"
              :label="line.title"
              :description="line.measure?.current ? t(`${KEY}.last_value`, { value: formatMeasure(line.measure.current, line, locale) }) : t(`${KEY}.no_value_yet`)"
            >
              <UInput
                v-model="state.values[line.id]"
                class="w-full"
                inputmode="decimal"
                :placeholder="line.measure?.current ?? undefined"
              />
            </UFormField>
            <p
              v-if="previewText(line)"
              class="text-sm text-default"
              aria-live="polite"
            >
              {{ previewText(line) }}
            </p>
            <ChartFrame
              type="line"
              :data="seriesRows(line)"
              index="asOf"
              :categories="[{ key: 'value', label: t(`${KEY}.series_saved`) }, { key: 'preview', label: t(`${KEY}.series_preview`) }]"
              :projection="['preview']"
              :label="t(`${KEY}.sparkline`, { title: line.title })"
              :info="{ measures: t(`${KEY}.info.measures`), period: t(`${KEY}.info.period`), excludes: t(`${KEY}.info.excludes`) }"
              :table="{ caption: t(`${KEY}.sparkline`, { title: line.title }), index: t(`${KEY}.as_of`) }"
              :state="seriesRows(line).length > 0 ? 'ready' : 'empty'"
              :empty="{ title: t(`${KEY}.series_empty`) }"
              :format="(value: number) => formatMeasure(String(value), line, locale)"
              :height="120"
              :points="true"
            />
          </template>
          <UFormField
            v-else-if="line.kind === 'milestone'"
            :name="`milestones.${line.id}`"
            :label="line.title"
            :description="t(`${KEY}.milestones_help`)"
          >
            <div class="flex flex-col gap-2">
              <UCheckbox
                v-for="item in line.milestones"
                :key="item.id"
                :model-value="(state.milestones[line.id] ?? []).includes(item.id)"
                :label="item.title"
                @update:model-value="(value: boolean | 'indeterminate') => toggleMilestone(line.id, item.id, value)"
              />
            </div>
          </UFormField>
          <UFormField
            v-else
            :name="`done.${line.id}`"
            :label="line.title"
          >
            <URadioGroup
              v-model="state.done[line.id]"
              :items="binaryItems"
              orientation="vertical"
            />
          </UFormField>
        </div>
      </section>

      <template v-if="updates.can.note">
        <section class="flex flex-col gap-4">
          <ImansSectionHeader
            :title="t(`${KEY}.note`)"
            :description="t(`${KEY}.note_help`)"
            :level="3"
          />
          <UFormField
            name="progress"
            :label="t(`${KEY}.progress`)"
          >
            <UTextarea
              v-model="state.progress"
              class="w-full"
              :rows="2"
              maxlength="2000"
            />
          </UFormField>
          <UFormField
            name="obstacles"
            :label="t(`${KEY}.obstacles`)"
          >
            <UTextarea
              v-model="state.obstacles"
              class="w-full"
              :rows="2"
              maxlength="2000"
            />
          </UFormField>
          <UFormField
            name="nextSteps"
            :label="t(`${KEY}.next_steps`)"
          >
            <UTextarea
              v-model="state.nextSteps"
              class="w-full"
              :rows="2"
              maxlength="2000"
            />
          </UFormField>
        </section>
        <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
          <UFormField
            name="link"
            :label="t(`${KEY}.link`)"
            :description="t(`${KEY}.link_help`)"
          >
            <UInput
              v-model="state.link"
              class="w-full"
              type="url"
              maxlength="500"
            />
          </UFormField>
          <UFormField
            name="linkLabel"
            :label="t(`${KEY}.link_label`)"
          >
            <UInput
              v-model="state.linkLabel"
              class="w-full"
              maxlength="120"
            />
          </UFormField>
        </div>
      </template>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
