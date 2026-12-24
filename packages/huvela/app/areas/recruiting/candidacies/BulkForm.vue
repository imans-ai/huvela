<script setup lang="ts">
/**
 * One action over the selected Candidacies: move, close with one reason, hold or release, mark or
 * clear "waiting for the candidate", prepare one Message each, add or remove a tag.
 *
 * The form shows the consequence before the commit: its first submit is the server's preflight,
 * which runs every item's guards and writes nothing, and lists what would be refused and why; the
 * second applies it. Each Candidacy is its own write, so a refusal never stops the others, and the
 * page is told which were refused (they stay selected).
 */
import { computed, ref, shallowRef, watch } from 'vue';
import { useCatalogOptions } from '../../../kernel/catalog';
import { type BulkRequest, useBulkCandidacies, useMessageTemplates } from './queries';
import { BULK_ACTIONS, type BulkAction, type BulkResult, type CloseReasonChoice, MESSAGE_CHANNELS } from './types';

const props = defineProps<{
  selection: readonly { readonly id: string; readonly version: number; readonly label: string }[];
  stages: readonly { readonly id: string; readonly name: string }[];
  closeReasons: readonly CloseReasonChoice[];
  /** The action chosen in the bulk bar; the form lets the recruiter change it. */
  initialAction: BulkAction | null;
}>();
const emit = defineEmits<{ done: [result: BulkResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, te } = useI18n();
const formId = 'recruiting-bulk-form';
const command = useBulkCandidacies();
const templates = useMessageTemplates();
const { options: tagItems } = useCatalogOptions('recruiting.tag');

interface BulkFields {
  stageId: string;
  reasonId: string;
  note: string;
  reason: string;
  reviewOn: string;
  templateId: string;
  channel: (typeof MESSAGE_CHANNELS)[number];
  tag: string;
}

const empty = (): BulkFields => ({ stageId: '', reasonId: '', note: '', reason: '', reviewOn: '', templateId: '', channel: 'email_external', tag: '' });
const fields = ref<BulkFields>(empty());
const action = ref<BulkAction>('move');
const actionItems = computed(() => BULK_ACTIONS.map(value => ({ value, label: t(`huvela.recruiting.candidacies.bulk.actions.${value}`) })));
const preview = ref<BulkResult | null>(null);
const checkedRequest = shallowRef<BulkRequest | null>(null);
const formError = ref<string | null>(null);

const stageItems = computed(() => props.stages.map(stage => ({ value: stage.id, label: stage.name })));
const reasonItems = computed(() => props.closeReasons
  .filter(item => item.outcome !== 'hired')
  .map(item => ({ value: item.id, label: item.name ?? t(`huvela.recruiting.configuration.close_reasons.${item.code}`) })));
const templateItems = computed(() => (templates.data ?? []).map(item => ({ value: item.id, label: `${item.name} (${item.current.locale})` })));
const channelItems = computed(() => MESSAGE_CHANNELS.map(value => ({ value, label: t(`huvela.recruiting.messages.channels.${value}`) })));
const chosenReason = computed(() => props.closeReasons.find(item => item.id === fields.value.reasonId) ?? null);
const labels = computed(() => new Map(props.selection.map(item => [item.id, item.label])));
const refused = computed(() => preview.value?.items.filter(item => item.outcome === 'refused') ?? []);
const warned = computed(() => preview.value?.items.filter(item => item.outcome !== 'refused' && item.warning !== null) ?? []);

watch(open, (opened) => {
  checkedRequest.value = null;
  if (!opened) return;
  action.value = props.initialAction ?? 'move';
  fields.value = empty();
  preview.value = null;
  formError.value = null;
});

// Any change to the parameters makes the consequence shown stale: check again before applying.
watch([fields, action, () => props.selection], () => {
  preview.value = null;
  checkedRequest.value = null;
}, { deep: true, flush: 'sync' });

function requestOf(previewOnly: boolean): BulkRequest {
  const value = fields.value;
  const text = (input: string) => input.trim() || null;
  return {
    action: action.value,
    items: props.selection.map(item => ({ id: item.id, version: item.version })),
    preview: previewOnly,
    stageId: action.value === 'move' ? value.stageId || null : null,
    reason: action.value === 'move' || action.value === 'hold' ? text(value.reason) : null,
    reasonId: action.value === 'close' ? value.reasonId || null : null,
    note: action.value === 'close' ? text(value.note) : null,
    reviewOn: action.value === 'hold' ? value.reviewOn || null : null,
    templateId: action.value === 'message' ? value.templateId || null : null,
    channel: action.value === 'message' ? value.channel || null : null,
    tag: action.value === 'add_tag' || action.value === 'remove_tag' ? value.tag || null : null,
  };
}

/** Why one Candidacy would be or was refused, in the reader's words. */
function refusalOf(item: { code: string | null; rule: string | null }): string {
  if (item.rule && te(`huvela.recruiting.candidacies.errors.${item.rule}`)) return t(`huvela.recruiting.candidacies.errors.${item.rule}`);
  const key = `huvela.recruiting.candidacies.bulk.codes.${item.code ?? 'other'}`;
  return t(te(key) ? key : 'huvela.recruiting.candidacies.bulk.codes.other');
}

async function onSubmit() {
  formError.value = null;
  if (!preview.value || !checkedRequest.value) {
    const request = requestOf(true);
    checkedRequest.value = request;
    const checked = await command.run(request);
    if (checkedRequest.value !== request) return;
    if (!checked) {
      formError.value = command.message ?? null;
      return;
    }
    preview.value = checked;
    return;
  }
  if (preview.value.counts.applied === 0) return;
  const preflight = preview.value;
  const allowed = new Set(preflight.items.filter(item => item.outcome === 'would_apply').map(item => item.candidacyId));
  const result = await command.run({ ...checkedRequest.value, items: checkedRequest.value.items.filter(item => allowed.has(item.id)), preview: false });
  if (!result) {
    formError.value = command.message ?? null;
    return;
  }
  open.value = false;
  emit('done', {
    ...result,
    items: [...result.items, ...preflight.items.filter(item => item.outcome === 'refused')],
    counts: { applied: result.counts.applied, refused: result.counts.refused + preflight.counts.refused },
  });
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recruiting.candidacies.bulk.title', selection.length)"
    :form-id="formId"
    :submit-label="preview ? t('huvela.recruiting.candidacies.bulk.apply') : t('huvela.recruiting.candidacies.bulk.check')"
    :loading="command.pending"
    :dirty="preview !== null"
  >
    <template #intro>
      {{ t('huvela.recruiting.candidacies.bulk.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="action"
        :label="t('huvela.recruiting.candidacies.bulk.action')"
        required
      >
        <USelect
          v-model="action"
          class="w-full"
          :items="actionItems"
        />
      </UFormField>
      <template v-if="action === 'move'">
        <UFormField
          name="stageId"
          :label="t('huvela.recruiting.candidacies.move.target')"
          required
        >
          <USelect
            v-model="fields.stageId"
            class="w-full"
            :items="stageItems"
          />
        </UFormField>
        <UFormField
          name="reason"
          :label="t('huvela.recruiting.candidacies.move.reason')"
          :description="t('huvela.recruiting.candidacies.move.reason_help')"
        >
          <UTextarea
            v-model="fields.reason"
            class="w-full"
            :rows="2"
          />
        </UFormField>
      </template>
      <template v-else-if="action === 'close'">
        <UFormField
          name="reasonId"
          :label="t('huvela.recruiting.candidacies.fields.close_reason')"
          required
        >
          <USelect
            v-model="fields.reasonId"
            class="w-full"
            :items="reasonItems"
          />
        </UFormField>
        <UFormField
          name="note"
          :label="t('huvela.recruiting.candidacies.fields.close_note')"
          :description="t('huvela.recruiting.candidacies.move.note_help')"
          :required="chosenReason?.requiresNote ?? false"
        >
          <UTextarea
            v-model="fields.note"
            class="w-full"
            :rows="3"
          />
        </UFormField>
      </template>
      <template v-else-if="action === 'hold'">
        <UFormField
          name="reason"
          :label="t('huvela.recruiting.candidacies.hold.reason')"
          required
        >
          <UTextarea
            v-model="fields.reason"
            class="w-full"
            :rows="3"
            :maxlength="500"
          />
        </UFormField>
        <UFormField
          name="reviewOn"
          :label="t('huvela.recruiting.candidacies.hold.review_on')"
          :description="t('huvela.recruiting.candidacies.hold.review_on_help')"
        >
          <UInput
            v-model="fields.reviewOn"
            class="w-full"
            type="date"
          />
        </UFormField>
      </template>
      <template v-else-if="action === 'message'">
        <UFormField
          name="templateId"
          :label="t('huvela.recruiting.messages.fields.template')"
          required
        >
          <USelect
            v-model="fields.templateId"
            class="w-full"
            :items="templateItems"
          />
        </UFormField>
        <UFormField
          name="channel"
          :label="t('huvela.recruiting.messages.fields.channel')"
          required
        >
          <USelect
            v-model="fields.channel"
            class="w-full"
            :items="channelItems"
          />
        </UFormField>
        <p class="text-sm text-muted">
          {{ t('huvela.recruiting.candidacies.bulk.message_help') }}
        </p>
      </template>
      <UFormField
        v-else-if="action === 'add_tag' || action === 'remove_tag'"
        name="tag"
        :label="t('huvela.recruiting.candidacies.bulk.tag')"
        required
      >
        <USelect
          v-model="fields.tag"
          class="w-full"
          :items="tagItems"
        />
      </UFormField>
      <p
        v-else
        class="text-sm text-muted"
      >
        {{ t(`huvela.recruiting.candidacies.bulk.explain.${action}`) }}
      </p>

      <section
        v-if="preview"
        class="flex flex-col gap-2"
        aria-live="polite"
      >
        <UAlert
          :icon="preview.counts.refused > 0 ? 'i-lucide-triangle-alert' : 'i-lucide-circle-check'"
          :color="preview.counts.refused > 0 ? 'warning' : 'info'"
          variant="subtle"
          :title="t('huvela.recruiting.candidacies.bulk.consequence', { applied: preview.counts.applied, refused: preview.counts.refused })"
          :description="t('huvela.recruiting.candidacies.bulk.consequence_help')"
        />
        <ul
          v-if="refused.length > 0"
          class="flex flex-col divide-y divide-default"
          :aria-label="t('huvela.recruiting.candidacies.bulk.refused_list')"
        >
          <li
            v-for="item in refused"
            :key="item.candidacyId"
            class="flex flex-col gap-1 py-2"
          >
            <span class="font-medium text-highlighted">{{ labels.get(item.candidacyId) ?? '—' }}</span>
            <span class="text-sm text-muted">{{ refusalOf(item) }}</span>
          </li>
        </ul>
        <ul
          v-if="warned.length > 0"
          class="flex flex-col divide-y divide-default"
        >
          <li
            v-for="item in warned"
            :key="item.candidacyId"
            class="flex flex-col gap-1 py-2"
          >
            <span class="font-medium text-highlighted">{{ labels.get(item.candidacyId) ?? '—' }}</span>
            <span class="text-sm text-warning">{{ t(`huvela.recruiting.candidacies.move.warnings.${item.warning}`) }}</span>
          </li>
        </ul>
      </section>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
