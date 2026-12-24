<script setup lang="ts">
/**
 * Adds an action to a plan: what, who owns it and by when. Its owner is asked through a Task, once
 * the plan is active; being given an action opens nothing else of the plan to them.
 */
import { computed, ref, watch } from 'vue';
import { useActionOwnerSearch, usePlanCommands } from './queries';
import type { PlanView } from './types';

const props = withDefaults(defineProps<{ plan?: PlanView | null }>(), { plan: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'action-plans-action-form';
const title = ref('');
const ownerPersonId = ref('');
const dueOn = ref('');
const searchText = ref('');
const formError = ref<string | null>(null);
const { addAction } = usePlanCommands(() => props.plan?.id ?? '');
const matches = useActionOwnerSearch(() => props.plan?.id ?? '', searchText);
const personItems = computed(() => (matches.data ?? []).map(person => ({ value: person.personId, label: person.displayName })));
const dirty = computed(() => title.value !== '' || ownerPersonId.value !== '' || dueOn.value !== '');

watch(open, (opened) => {
  if (!opened) return;
  title.value = '';
  ownerPersonId.value = '';
  dueOn.value = '';
  searchText.value = '';
  formError.value = null;
});

async function onSubmit() {
  if (!props.plan) return;
  const saved = await addAction.run({ title: title.value.trim(), ownerPersonId: ownerPersonId.value, dueOn: dueOn.value }, { expectedVersion: props.plan.version });
  if (!saved) {
    formError.value = addAction.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.action_plans.actions.add')"
    :form-id="formId"
    :submit-label="t('huvela.action_plans.actions.add_submit')"
    :loading="addAction.pending"
    :dirty="dirty"
  >
    <template #intro>
      {{ plan?.state === 'draft' ? t('huvela.action_plans.actions.add_intro_draft') : t('huvela.action_plans.actions.add_intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="title"
        :label="t('huvela.action_plans.fields.action')"
        :description="t('huvela.action_plans.fields.no_individuals')"
        required
      >
        <UInput
          v-model="title"
          class="w-full"
          :maxlength="200"
        />
      </UFormField>
      <UFormField
        name="ownerPersonId"
        :label="t('huvela.action_plans.fields.action_owner')"
        :description="t('huvela.action_plans.fields.action_owner_help')"
        required
      >
        <USelectMenu
          v-model="ownerPersonId"
          v-model:search-term="searchText"
          class="w-full"
          value-key="value"
          ignore-filter
          :items="personItems"
        />
      </UFormField>
      <UFormField
        name="dueOn"
        :label="t('huvela.action_plans.fields.due_on')"
        required
      >
        <UInput
          v-model="dueOn"
          class="w-full"
          type="date"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
