<script setup lang="ts">
/**
 * Links a Host User to a Person, in a slideover: the user (one Huvela has seen sign in) and the
 * Person, found by name. Explicit and audited, never by matching e-mail; nobody links themself.
 * `userId` chooses the user when the form opens from that user's detail.
 */
import { computed, ref, watch } from 'vue';
import { useHuvelaCommand } from '../screens';
import { newIdempotencyKey, showFailure } from './failure';
import { type LinkRow, type LinkState, type SeenUserRow, linkSchema } from './forms';
import { usePeopleSearch } from './queries';

const props = defineProps<{ users: readonly SeenUserRow[]; userId?: string | null }>();
const emit = defineEmits<{ saved: [link: LinkRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const empty = (): LinkState => ({ userId: '', personId: '', reason: '' });
const form = useImansForm(linkSchema, empty());
let idempotencyKey = newIdempotencyKey();
const searchText = ref('');

watch(open, (opened) => {
  if (!opened) return;
  form.reset({ ...empty(), userId: props.userId ?? '' });
  searchText.value = '';
  idempotencyKey = newIdempotencyKey();
});

const userItems = computed(() => props.users.filter(user => user.personId === null).map(user => ({ value: user.userId, label: user.email ? `${user.name} (${user.email})` : user.name })));
const matches = usePeopleSearch(searchText);
const personItems = computed(() => (matches.data ?? []).map(person => ({ value: person.personId, label: person.displayName })));

const command = useHuvelaCommand<{ userId: string; personId: string; reason: string | null }, LinkRow>('POST', '/api/huvela/ui/access/links');

async function onSubmit() {
  const saved = await command.run({ userId: form.state.userId, personId: form.state.personId, reason: form.state.reason.trim() || null }, { idempotencyKey });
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
    :title="t('huvela.access.links.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.access.links.form.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.access.links.form.intro') }}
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
        name="personId"
        :label="t('huvela.access.fields.person')"
        :description="t('huvela.access.fields.person_help')"
        required
      >
        <USelectMenu
          v-model="form.state.personId"
          v-model:search-term="searchText"
          class="w-full"
          value-key="value"
          ignore-filter
          :items="personItems"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t('huvela.access.fields.reason')"
        :hint="t('huvela.access.fields.optional')"
      >
        <UInput
          v-model="form.state.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
