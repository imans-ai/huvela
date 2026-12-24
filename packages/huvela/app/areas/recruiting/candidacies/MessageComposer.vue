<script setup lang="ts">
/**
 * Prepares a Message to a candidate and records it as sent. Huvela sends nothing until the Host
 * offers mail: the recruiter picks a template (its merge fields are filled on the server; a
 * rejection never carries the reason) or writes freely, opens the text in their own e-mail or
 * messaging app, or copies it, and then records that they sent it. The record says it is the
 * recruiter's statement.
 */
import { computed, ref, watch } from 'vue';
import { mailtoOf, messagingOf } from './pipeline';
import { useCandidacyCommands, useMessageTemplates, useRecordSent } from './queries';
import { MESSAGE_CHANNELS, MESSAGE_KINDS, type PreparedMessage } from './types';

/** The choice "write it myself" in the template select (a select item cannot be empty). */
const FREE = 'free_text';

const props = defineProps<{ candidacyId: string }>();
const emit = defineEmits<{ done: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const toast = useToast();
const formId = 'recruiting-message-form';
const template = ref<string>(FREE);
const kind = ref<(typeof MESSAGE_KINDS)[number]>('free');
const channel = ref<(typeof MESSAGE_CHANNELS)[number]>('email_external');
const subject = ref('');
const body = ref('');
const prepared = ref<PreparedMessage | null>(null);
const formError = ref<string | null>(null);
const templates = useMessageTemplates();
const commands = useCandidacyCommands();
const record = useRecordSent(() => prepared.value?.id ?? '');

const templateItems = computed(() => [
  { value: FREE, label: t('huvela.recruiting.messages.composer.free') },
  ...(templates.data ?? []).map(item => ({ value: item.id, label: `${item.name} (${item.current.locale})` })),
]);
const kindItems = computed(() => MESSAGE_KINDS.map(value => ({ value, label: t(`huvela.recruiting.messages.kinds.${value}`) })));
const channelItems = computed(() => MESSAGE_CHANNELS.map(value => ({ value, label: t(`huvela.recruiting.messages.channels.${value}`) })));
const mailto = computed(() => (prepared.value ? mailtoOf(prepared.value.recipient.emails[0], prepared.value.subject, prepared.value.body) : null));
const messaging = computed(() => (prepared.value ? messagingOf(prepared.value.recipient.phones[0], prepared.value.body) : null));

watch(open, (opened) => {
  if (!opened) return;
  template.value = FREE;
  kind.value = 'free';
  channel.value = 'email_external';
  subject.value = '';
  body.value = '';
  prepared.value = null;
  formError.value = null;
});

async function copy() {
  if (!prepared.value) return;
  await navigator.clipboard.writeText(`${prepared.value.subject}\n\n${prepared.value.body}`);
  toast.add({ title: t('huvela.recruiting.messages.composer.copied'), color: 'success' });
}

async function onSubmit() {
  formError.value = null;
  if (!prepared.value) {
    const fromTemplate = template.value !== FREE;
    const result = await commands.prepare.run({
      candidacyId: props.candidacyId,
      ...(fromTemplate ? { templateId: template.value } : { kind: kind.value, subject: subject.value, body: body.value }),
      channel: channel.value,
    });
    if (!result) {
      formError.value = commands.prepare.message ?? null;
      return;
    }
    prepared.value = result;
    return;
  }
  const sent = await record.run({ channel: channel.value }, { expectedVersion: prepared.value.version });
  if (!sent) {
    formError.value = record.message ?? null;
    return;
  }
  toast.add({ title: t('huvela.recruiting.messages.composer.recorded'), color: 'success' });
  open.value = false;
  emit('done');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recruiting.messages.composer.title')"
    :form-id="formId"
    :submit-label="prepared ? t('huvela.recruiting.messages.composer.record') : t('huvela.recruiting.messages.composer.prepare')"
    :loading="commands.prepare.pending || record.pending"
    :dirty="prepared !== null || body.trim() !== ''"
  >
    <template #intro>
      {{ prepared ? t('huvela.recruiting.messages.composer.prepared_intro') : t('huvela.recruiting.messages.composer.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <template v-if="!prepared">
        <UFormField
          name="templateId"
          :label="t('huvela.recruiting.messages.fields.template')"
        >
          <USelect
            v-model="template"
            class="w-full"
            :items="templateItems"
          />
        </UFormField>
        <template v-if="template === FREE">
          <UFormField
            name="kind"
            :label="t('huvela.recruiting.messages.fields.kind')"
          >
            <USelect
              v-model="kind"
              class="w-full"
              :items="kindItems"
            />
          </UFormField>
          <UFormField
            name="subject"
            :label="t('huvela.recruiting.messages.fields.subject')"
            required
          >
            <UInput
              v-model="subject"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="body"
            :label="t('huvela.recruiting.messages.fields.body')"
            :description="t('huvela.recruiting.messages.composer.merge_help')"
            required
          >
            <UTextarea
              v-model="body"
              class="w-full"
              :rows="6"
            />
          </UFormField>
        </template>
      </template>
      <template v-else>
        <div class="flex flex-col gap-2 rounded-md border border-default p-3">
          <span class="font-medium text-highlighted">{{ prepared.subject }}</span>
          <p class="whitespace-pre-line text-sm">
            {{ prepared.body }}
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="mailto"
            :to="mailto"
            external
            icon="i-lucide-mail"
            color="neutral"
            variant="outline"
            :label="t('huvela.recruiting.messages.composer.open_mail')"
          />
          <UButton
            v-if="messaging"
            :to="messaging"
            external
            target="_blank"
            icon="i-lucide-message-circle"
            color="neutral"
            variant="outline"
            :label="t('huvela.recruiting.messages.composer.open_messaging')"
          />
          <UButton
            icon="i-lucide-copy"
            color="neutral"
            variant="outline"
            :label="t('huvela.recruiting.messages.composer.copy')"
            @click="copy"
          />
        </div>
      </template>
      <UFormField
        name="channel"
        :label="t('huvela.recruiting.messages.fields.channel')"
      >
        <USelect
          v-model="channel"
          class="w-full"
          :items="channelItems"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
