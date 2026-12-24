<script setup lang="ts">
/**
 * One Work Access action, in a slideover:
 *
 * - `request`: asks for access to a Work Resource at a level (the person or their manager).
 * - `activate`: confirms the access exists, with its account identifier (never a password).
 *   Refused while the person is not cleared to start.
 * - `remove`: requests the removal for an instant (default now). It is not removed until someone
 *   confirms it.
 * - `failed`: records that a removal did not happen; the line stays open.
 */
import { computed, ref, watch } from 'vue';
import { useWorkAccessCommands, useWorkResources } from './queries';
import type { AccessAction, AccessActionTarget } from './types';

const props = defineProps<{ action: AccessAction; target: AccessActionTarget }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'assets-access-action';
const formError = ref<string | null>(null);
const resourceId = ref('');
const level = ref('');
const account = ref('');
const reason = ref('');
const at = ref('');
const relationshipId = ref('');

watch(open, (opened) => {
  if (!opened) return;
  resourceId.value = '';
  level.value = '';
  account.value = props.target.accountIdentifier ?? '';
  reason.value = '';
  at.value = '';
  relationshipId.value = props.target.relationshipId ?? props.target.relationshipIds?.[0] ?? '';
  formError.value = null;
}, { immediate: true });

const resources = props.action === 'request' ? useWorkResources() : null;
const resourceItems = computed(() => (resources?.data ?? []).map(row => ({ value: row.id, label: row.name })));
const levelItems = computed(() => ((resources?.data ?? []).find(row => row.id === resourceId.value)?.levels ?? []).map(item => ({ value: item.code, label: item.label })));
watch(resourceId, () => {
  level.value = levelItems.value[0]?.value ?? '';
});

const commands = useWorkAccessCommands();
const pending = computed(() => Object.values(commands).some(command => command.pending));
const versioned = () => (props.target.version !== undefined ? { expectedVersion: props.target.version } : {});

async function onSubmit() {
  let ok: unknown;
  let message: string | undefined;
  if (props.action === 'request') {
    ok = await commands.requestAccess.run({ relationshipId: relationshipId.value, workResourceId: resourceId.value, level: level.value, accountIdentifier: account.value.trim() || null });
    message = commands.requestAccess.message;
  }
  else if (props.action === 'activate') {
    ok = await commands.activate.run({ accessId: props.target.accessId ?? '', accountIdentifier: account.value.trim() || null }, versioned());
    message = commands.activate.message;
  }
  else if (props.action === 'remove') {
    ok = await commands.requestRemoval.run({ accessId: props.target.accessId ?? '', reason: reason.value.trim(), at: at.value ? new Date(at.value).toISOString() : null }, versioned());
    message = commands.requestRemoval.message;
  }
  else {
    ok = await commands.reportFailed.run({ accessId: props.target.accessId ?? '', note: reason.value.trim() }, versioned());
    message = commands.reportFailed.message;
  }
  if (!ok) {
    formError.value = message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`huvela.assets.work_access.actions.${action}_title`)"
    :form-id="formId"
    :submit-label="t(`huvela.assets.work_access.actions.${action}_submit`)"
    :loading="pending"
    :dirty="true"
  >
    <template #intro>
      {{ t(`huvela.assets.work_access.actions.${action}_intro`) }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <template v-if="action === 'request'">
        <UFormField
          name="workResourceId"
          :label="t('huvela.assets.work_access.fields.resource')"
          required
        >
          <USelect
            v-model="resourceId"
            class="w-full"
            :items="resourceItems"
          />
        </UFormField>
        <UFormField
          v-if="levelItems.length > 1"
          name="level"
          :label="t('huvela.assets.work_access.fields.level')"
          required
        >
          <USelect
            v-model="level"
            class="w-full"
            :items="levelItems"
          />
        </UFormField>
      </template>
      <UFormField
        v-if="action === 'activate' || action === 'request'"
        name="accountIdentifier"
        :label="t('huvela.assets.work_access.fields.account_identifier')"
        :description="t('huvela.assets.work_access.form.no_credentials')"
        :required="action === 'activate'"
      >
        <UInput
          v-model="account"
          class="w-full"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        v-if="action === 'remove'"
        name="at"
        :label="t('huvela.assets.work_access.fields.remove_at')"
        :description="t('huvela.assets.work_access.form.hourly_precision')"
        :hint="t('huvela.assets.equipment.form.optional')"
      >
        <UInput
          v-model="at"
          type="datetime-local"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="action === 'remove' || action === 'failed'"
        name="reason"
        :label="action === 'remove' ? t('huvela.assets.equipment.fields.reason') : t('huvela.assets.equipment.fields.notes')"
        required
      >
        <UTextarea
          v-model="reason"
          class="w-full"
          :rows="2"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
