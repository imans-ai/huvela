<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';

const methods = ['in_app', 'in_person', 'phone', 'via_supervisor'] as const;
type Method = (typeof methods)[number];
interface Preference { method: Method; note: string | null; version: number }
const props = defineProps<{ preference: Preference | null; requestId?: string }>();
const emit = defineEmits<{ saved: [] }>();
const { t } = useI18n();
const key = 'huvela.services.team';
const open = ref(false);
const formId = useId();
const method = ref<Method>('in_app');
const note = ref('');
const options = computed(() => methods.map(value => ({ value, label: t(`${key}.methods.${value}`) })));
const save = useHuvelaCommand<{ method: Method; note: string }, Preference>('PUT', () => props.requestId
  ? `/api/huvela/ui/services/desk/requests/${encodeURIComponent(props.requestId)}/contact-preference`
  : '/api/huvela/ui/services/contact-preference');

function edit() {
  method.value = props.preference?.method ?? 'in_app';
  note.value = props.preference?.note ?? '';
  open.value = true;
}

async function submit() {
  if (!await save.run({ method: method.value, note: note.value }, { expectedVersion: props.preference?.version ?? 0 })) return;
  open.value = false;
  emit('saved');
}
</script>

<template>
  <div class="flex flex-col items-start gap-2">
    <ImansSectionHeader :title="t(`${key}.preference`)" />
    <p
      v-if="preference"
      class="text-sm text-muted"
    >
      {{ t(`${key}.methods.${preference.method}`) }}<template v-if="preference.note">
        · {{ preference.note }}
      </template>
    </p>
    <UButton
      color="neutral"
      variant="outline"
      class="min-h-16"
      :label="t(`${key}.edit_contact`)"
      @click="edit"
    />
    <ImansFormSlideover
      v-model:open="open"
      :title="t(`${key}.preference`)"
      :form-id="formId"
      :submit-label="t(`${key}.save`)"
      :loading="save.pending"
    >
      <form
        :id="formId"
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <p class="text-sm text-muted">
          {{ t(`${key}.${requestId ? 'agent_help' : 'contact_help'}`) }}
        </p>
        <UFormField :label="t(`${key}.method`)">
          <USelect
            v-model="method"
            :items="options"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t(`${key}.note`)">
          <UTextarea
            v-model="note"
            :maxlength="200"
            class="w-full"
          />
        </UFormField>
        <ImansFormError
          v-if="save.message"
          :message="save.message"
        />
      </form>
    </ImansFormSlideover>
  </div>
</template>
