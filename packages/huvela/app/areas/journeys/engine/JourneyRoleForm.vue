<script setup lang="ts">
/**
 * Binds a Journey Role to a colleague (the buddy chosen after the Journey opens): the open Tasks of
 * the role go to them. The subject's own role is fixed.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { PersonPicker } from '../../people';
import { useJourneyCommands } from './queries';
import type { JourneyView } from './types';

const props = defineProps<{ journey: JourneyView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useJourneyCommands();

interface RoleState {
  role: string;
  personId: string | null;
}

const schema = z.object({ role: z.string().regex(/^[a-z][a-z0-9_]*$/), personId: z.string().min(1) });
const form = useImansForm(schema, { role: '', personId: null } as RoleState);

/** The roles the Journey's Tasks name, and those already bound. */
const roleItems = computed(() => {
  const named = new Set([...props.journey.items.flatMap(item => (item.ownerRole && item.ownerRole !== 'subject' ? [item.ownerRole] : [])), ...props.journey.roles.map(role => role.role)]);
  return [...named].map(role => ({ value: role, label: role }));
});

watch(open, (opened) => {
  if (opened) form.reset({ role: roleItems.value[0]?.value ?? '', personId: null });
});

async function onSubmit(): Promise<void> {
  if (!form.state.personId) return;
  const saved = await commands.bindRole.run({ journeyId: props.journey.id, role: form.state.role, personId: form.state.personId }, { expectedVersion: props.journey.version });
  if (!saved) {
    form.formError.value = commands.bindRole.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.journeys.engine.roles.title')"
    :form-id="form.id"
    :submit-label="t('huvela.journeys.engine.roles.submit')"
    :loading="commands.bindRole.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.journeys.engine.roles.intro') }}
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
        name="role"
        :label="t('huvela.journeys.engine.roles.role')"
        :description="roleItems.length > 0 ? t('huvela.journeys.engine.roles.known', { roles: roleItems.map((item) => item.label).join(', ') }) : t('huvela.journeys.engine.roles.role_help')"
        required
      >
        <UInput
          v-model="form.state.role"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="personId"
        :label="t('huvela.journeys.engine.roles.person')"
        required
      >
        <PersonPicker
          v-model="form.state.personId"
          :label="t('huvela.journeys.engine.roles.person')"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
