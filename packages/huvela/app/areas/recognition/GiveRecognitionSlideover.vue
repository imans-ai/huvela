<script setup lang="ts">
/**
 * The give dialog: thank one to ten colleagues, never oneself, for a Company Value when the
 * Organization has any, with a message of 20 to 500 characters, and ask for the wall or keep it
 * between you. Each recipient's own preference still decides whether it goes on the wall; the form
 * says so. No points, no prizes.
 */
import { computed, ref, watch } from 'vue';
import { PersonPicker } from '../people';
import { valueName } from './labels';
import { useRecognise } from './queries';
import { type CompanyValue, MAX_RECIPIENTS, MESSAGE_MAX, MESSAGE_MIN, type RecognitionCard } from './types';

const props = withDefaults(defineProps<{ values?: readonly CompanyValue[] }>(), { values: () => [] });
const emit = defineEmits<{ given: [card: RecognitionCard] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const toast = useToast();
const formId = 'recognition-give-form';
const recipients = ref<{ personId: string; name: string }[]>([]);
const picked = ref<string | null>(null);
const valueCode = ref<string>('');
const message = ref('');
const onWall = ref(true);
const formError = ref<string | null>(null);
const idempotencyKey = ref('');
const recognise = useRecognise();

const valueItems = computed(() => props.values.map(value => ({ value: value.code, label: valueName(value, locale.value, t) })));
const length = computed(() => message.value.trim().length);
const full = computed(() => recipients.value.length >= MAX_RECIPIENTS);

watch(open, (opened) => {
  if (!opened) return;
  recipients.value = [];
  picked.value = null;
  valueCode.value = props.values[0]?.code ?? '';
  message.value = '';
  onWall.value = true;
  formError.value = null;
  idempotencyKey.value = crypto.randomUUID();
});

function add(item: { personId: string; name: string } | null) {
  if (item && !recipients.value.some(entry => entry.personId === item.personId) && !full.value) {
    recipients.value = [...recipients.value, { personId: item.personId, name: item.name }];
  }
  picked.value = null;
}

function remove(personId: string) {
  recipients.value = recipients.value.filter(entry => entry.personId !== personId);
}

async function onSubmit() {
  if (recipients.value.length === 0) {
    formError.value = t('huvela.recognition.give.recipients_required');
    return;
  }
  if (length.value < MESSAGE_MIN || length.value > MESSAGE_MAX) {
    formError.value = t('huvela.recognition.errors.message_length', { min: MESSAGE_MIN, max: MESSAGE_MAX });
    return;
  }
  const card = await recognise.run({
    recipientIds: recipients.value.map(entry => entry.personId),
    valueCode: valueCode.value || null,
    message: message.value.trim(),
    audience: onWall.value ? 'public' : 'private',
  }, { idempotencyKey: idempotencyKey.value });
  if (!card) {
    formError.value = recognise.message ?? null;
    return;
  }
  open.value = false;
  toast.add({ title: t('huvela.recognition.give.done'), color: 'success', icon: 'i-lucide-check' });
  emit('given', card);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recognition.give.title')"
    :form-id="formId"
    :submit-label="t('huvela.recognition.give.submit')"
    :loading="recognise.pending"
    :dirty="recipients.length > 0 || message.length > 0"
  >
    <template #intro>
      {{ t('huvela.recognition.give.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <ImansFormError
        v-if="formError"
        :message="formError"
      />
      <UFormField
        name="recipientIds"
        :label="t('huvela.recognition.give.recipients')"
        :description="t('huvela.recognition.give.recipients_help', { max: MAX_RECIPIENTS })"
        required
      >
        <div class="flex flex-col gap-2">
          <PersonPicker
            v-model="picked"
            :label="t('huvela.recognition.give.recipients')"
            :disabled="full"
            @select="add"
          />
          <ul
            v-if="recipients.length > 0"
            class="flex flex-wrap gap-2"
          >
            <li
              v-for="entry in recipients"
              :key="entry.personId"
              class="flex items-center gap-1 rounded-md border border-default ps-3"
            >
              <span class="text-sm">{{ entry.name }}</span>
              <ImansIconButton
                icon="i-lucide-x"
                :label="t('huvela.recognition.give.remove', { name: entry.name })"
                variant="ghost"
                @click="remove(entry.personId)"
              />
            </li>
          </ul>
        </div>
      </UFormField>
      <UFormField
        v-if="valueItems.length > 0"
        name="valueCode"
        :label="t('huvela.recognition.give.value')"
        required
      >
        <USelect
          v-model="valueCode"
          :items="valueItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="message"
        :label="t('huvela.recognition.give.message')"
        :hint="t('huvela.recognition.give.length', { count: length, max: MESSAGE_MAX })"
        :description="t('huvela.recognition.give.message_help', { min: MESSAGE_MIN })"
        required
      >
        <UTextarea
          v-model="message"
          class="w-full"
          :rows="4"
          :maxlength="MESSAGE_MAX"
        />
      </UFormField>
      <USwitch
        v-model="onWall"
        :label="t('huvela.recognition.give.on_wall')"
        :description="t('huvela.recognition.give.on_wall_help')"
      />
    </form>
  </ImansFormSlideover>
</template>
