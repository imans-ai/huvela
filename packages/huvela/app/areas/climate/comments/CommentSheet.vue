<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { useClimateCommand } from '../surveys/queries';
import { type Decision, type Reason, type ReviewItem, decisions, reasons } from './model';

const props = defineProps<{ roundId: string; item: ReviewItem; themes: readonly string[] }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();
const confirm = useImansConfirm();
const toast = useToast();
const formId = useId();
const status = ref<Decision>();
const reason = ref<Reason>();
const rendition = ref('');
const selectedThemes = ref<string[]>([]);
const tags = ref('');
const risk = ref(false);
const message = ref<string | null>(null);
const fallback = ref<string | null>(null);
const review = useClimateCommand<{ ref: string; status: Decision; reason?: Reason; rendition?: string; risk: boolean }, { version: number }>('POST', () => `rounds/${props.roundId}/comments/review`);
const tag = useClimateCommand<{ ref: string; themes: string[]; tags: string[]; risk: boolean }, { version: number }>('POST', () => `rounds/${props.roundId}/comments/tag`);
const forward = useClimateCommand<{ ref: string }, { state: 'forwarded' } | { state: 'channel'; address: string | null }>('POST', () => `rounds/${props.roundId}/comments/forward`);
const decisionItems = computed(() => decisions.filter((item) => {
  if (item === 'withheld') return true;
  if (!props.item.original || props.item.status === 'withheld') return false;
  return item !== 'released' || props.item.status !== 'redacted';
}).map(value => ({ value, label: t(`huvela.climateComments.status.${value}`) })));
const reasonItems = computed(() => reasons.map(value => ({ value, label: t(`huvela.climateComments.reason.${value}`) })));
const themeItems = computed(() => props.themes.map(value => ({ value, label: t(`huvela.climateComments.theme.${value}`) })));
const busy = computed(() => review.pending || tag.pending || forward.pending);

watch([open, () => props.item], () => {
  if (!open.value) return;
  status.value = undefined;
  reason.value = props.item.reason ?? undefined;
  rendition.value = props.item.rendition ?? props.item.original ?? '';
  selectedThemes.value = [...props.item.themes];
  tags.value = props.item.tags.join(', ');
  risk.value = props.item.risk;
  message.value = null;
  fallback.value = null;
});

function done() {
  open.value = false;
  emit('saved');
}

async function save() {
  const ref = props.item.ref;
  const decision = status.value;
  message.value = null;
  const result = decision
    ? await review.run({ ref, status: decision, reason: reason.value, rendition: decision === 'redacted' ? rendition.value : undefined, risk: risk.value }, { expectedVersion: props.item.version })
    : await tag.run({ ref, themes: selectedThemes.value, tags: tags.value.split(',').map(value => value.trim()).filter(Boolean), risk: risk.value }, { expectedVersion: props.item.version });
  if (!result) {
    message.value = (decision ? review.message : tag.message) ?? null;
    return;
  }
  done();
}

async function send() {
  if (!(await confirm({ title: t('huvela.climateComments.forward'), description: t('huvela.climateComments.forwardConfirm'), confirmLabel: t('huvela.climateComments.forward') }))) return;
  message.value = null;
  const result = await forward.run({ ref: props.item.ref }, { expectedVersion: props.item.version });
  if (!result) {
    message.value = forward.message ?? null;
    return;
  }
  if (result.state === 'channel') {
    fallback.value = result.address ? t('huvela.climateComments.channel', { address: result.address }) : t('huvela.climateComments.noChannel');
    return;
  }
  toast.add({ title: t('huvela.climateComments.forwarded'), color: 'success' });
  done();
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.climateComments.review')"
    :form-id="formId"
    :submit-label="t('huvela.climateComments.save')"
    :loading="busy"
  >
    <UForm
      :id="formId"
      :state="{}"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UAlert
        color="neutral"
        :title="t('huvela.climateComments.original')"
      >
        <template #description>
          <p class="whitespace-pre-wrap wrap-anywhere">
            {{ item.original ?? t('huvela.climateComments.expired') }}
          </p>
        </template>
      </UAlert>
      <UFormField :label="t('huvela.climateComments.decision')">
        <USelect
          v-model="status"
          :items="decisionItems"
          :placeholder="t('huvela.climateComments.tagsOnly')"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="status === 'redacted'"
        :label="t('huvela.climateComments.rendition')"
        :help="t('huvela.climateComments.redactionHelp')"
      >
        <UTextarea
          v-model="rendition"
          :rows="5"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="status === 'withheld'"
        :label="t('huvela.climateComments.withholdReason')"
      >
        <USelect
          v-model="reason"
          :items="reasonItems"
          class="w-full"
        />
      </UFormField>
      <template v-if="!status">
        <UFormField :label="t('huvela.climateComments.themes')">
          <USelectMenu
            v-model="selectedThemes"
            :items="themeItems"
            value-key="value"
            multiple
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('huvela.climateComments.freeTags')">
          <UInput
            v-model="tags"
            class="w-full"
          />
        </UFormField>
      </template>
      <UCheckbox
        v-model="risk"
        :label="t('huvela.climateComments.risk')"
      />
      <UButton
        v-if="item.original && !item.forwarded"
        type="button"
        color="neutral"
        variant="outline"
        :label="t('huvela.climateComments.forward')"
        :disabled="busy"
        class="self-start"
        @click="send"
      />
      <UAlert
        v-if="fallback || item.forwarded"
        color="info"
        :description="fallback ?? t('huvela.climateComments.forwarded')"
      />
      <ImansFormError :message="message" />
    </UForm>
  </ImansFormSlideover>
</template>
