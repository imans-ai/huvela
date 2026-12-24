<script setup lang="ts">
/**
 * Gives a Host User an Access Profile over a population, in a slideover: whom (a user Huvela has
 * seen sign in), which profile, which Legal Entities (or every one), the days it runs and why. A
 * Grant over more than one Legal Entity asks for its justification. Nobody can give themself a
 * Grant here: that is break-glass.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../screens';
import { useLegalEntities } from '../structure';
import { newIdempotencyKey, showFailure } from './failure';
import { type GrantRow, type ProfileRow, type SeenUserRow, grantInput, grantSchema, grantState, profileName, spansEntities } from './forms';

const props = defineProps<{ users: readonly SeenUserRow[]; profiles: readonly ProfileRow[] }>();
const emit = defineEmits<{ saved: [grant: GrantRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const form = useImansForm(grantSchema, grantState());
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(grantState());
  idempotencyKey = newIdempotencyKey();
});

const entities = useLegalEntities();
const entityItems = computed(() => (entities.data ?? []).map(entity => ({ value: entity.id, label: entity.displayName })));
const userItems = computed(() => props.users.map((user) => {
  const hostName = user.name.trim();
  // Hosts can fall back to an account code; older demo records also stored the last part of the ID.
  const code = user.userId.split(':').includes(hostName) || /^[a-z0-9]+(?:[-_:][a-z0-9]+)+$/.test(hostName);
  const name = user.personName?.trim() || (!code && hostName) || t('huvela.access.grants.form.unnamed_user');
  return { value: user.userId, label: user.email ? `${name} (${user.email})` : name };
}));
/** A retired profile gives no new Grant. */
const profileItems = computed(() => props.profiles.filter(profile => profile.state !== 'retired').map(profile => ({ value: profile.id, label: profileName(profile, t) })));
const kindItems = computed(() => [
  { value: 'standard' as const, label: t('huvela.access.kinds.standard') },
  { value: 'temporary' as const, label: t('huvela.access.kinds.temporary') },
]);
const spans = computed(() => spansEntities(form.state, entityItems.value.length));

const command = useHuvelaCommand<ReturnType<typeof grantInput>, GrantRow>('POST', '/api/huvela/ui/access/grants');

async function onSubmit() {
  const saved = await command.run(grantInput(form.state), { idempotencyKey });
  if (!saved) {
    showFailure(form, command, Object.keys(form.state));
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
    :title="t('huvela.access.grants.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.access.grants.form.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.access.grants.form.intro') }}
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
        name="userId"
        :label="t('huvela.access.fields.user')"
        :description="t('huvela.access.fields.user_help')"
        required
      >
        <USelectMenu
          v-model="form.state.userId"
          class="w-full"
          value-key="value"
          :items="userItems"
        />
      </UFormField>
      <UFormField
        name="profileId"
        :label="t('huvela.access.fields.profile')"
        required
      >
        <USelect
          v-model="form.state.profileId"
          class="w-full"
          :items="profileItems"
        />
      </UFormField>
      <UFormField
        name="kind"
        :label="t('huvela.access.fields.kind')"
      >
        <USelect
          v-model="form.state.kind"
          class="w-full"
          :items="kindItems"
        />
      </UFormField>
      <UFormField
        name="everyLegalEntity"
        :description="t('huvela.access.fields.every_legal_entity_help')"
      >
        <USwitch
          v-model="form.state.everyLegalEntity"
          :label="t('huvela.access.fields.every_legal_entity')"
        />
      </UFormField>
      <UFormField
        v-if="!form.state.everyLegalEntity"
        name="legalEntityIds"
        :label="t('huvela.access.fields.legal_entities')"
        required
      >
        <USelectMenu
          v-model="form.state.legalEntityIds"
          class="w-full"
          value-key="value"
          multiple
          :items="entityItems"
        />
      </UFormField>
      <UFormField
        v-if="spans"
        name="justification"
        :label="t('huvela.access.fields.justification')"
        :description="t('huvela.access.fields.justification_help')"
        required
      >
        <UTextarea
          v-model="form.state.justification"
          class="w-full"
        />
      </UFormField>
      <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
        <UFormField
          name="from"
          :label="t('huvela.access.fields.from')"
          :hint="t('huvela.access.fields.from_hint')"
        >
          <UInput
            v-model="form.state.from"
            class="w-full"
            type="date"
          />
        </UFormField>
        <UFormField
          name="until"
          :label="t('huvela.access.fields.until')"
          :required="form.state.kind === 'temporary'"
        >
          <UInput
            v-model="form.state.until"
            class="w-full"
            type="date"
          />
        </UFormField>
      </div>
      <UFormField
        name="reason"
        :label="t('huvela.access.fields.reason')"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
