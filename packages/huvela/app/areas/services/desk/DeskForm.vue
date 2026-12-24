<script setup lang="ts">
/**
 * Creates or edits a Desk in a slideover (ADR 0091): its name, the Access Profiles whose holders
 * are its agents, an optional member list that narrows them (needed for confidential Services; an
 * empty list leaves the Desk uncovered until someone is named), its leads and whether it is the
 * fallback Desk. An edit sends the version it was opened on.
 */
import { computed, ref, watch } from 'vue';
import { PersonPicker } from '../../people';
import { type DeskEditorState, deskEditorState, deskInputOf } from './editor';
import { useSaveDesk } from './queries';
import type { DeskView } from './types';

const props = withDefaults(defineProps<{ desk?: DeskView | null }>(), { desk: null });
const emit = defineEmits<{ saved: [desk: DeskView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const toast = useToast();
const formId = 'huvela-services-desk-form';
const state = ref<DeskEditorState>(deskEditorState(null));
const failure = ref<string | null>(null);
const pickedMember = ref<string | null>(null);
const pickedLead = ref<string | null>(null);
const editing = computed(() => props.desk !== null);
const save = useSaveDesk(() => state.value.key);

watch(open, (opened) => {
  if (!opened) return;
  state.value = deskEditorState(props.desk);
  failure.value = null;
});

function add(list: 'members' | 'leads', item: { personId: string; name: string } | null) {
  if (item && !state.value[list].some(entry => entry.personId === item.personId)) state.value[list] = [...state.value[list], { personId: item.personId, name: item.name }];
  pickedMember.value = null;
  pickedLead.value = null;
}

function remove(list: 'members' | 'leads', personId: string) {
  state.value[list] = state.value[list].filter(entry => entry.personId !== personId);
}

async function onSubmit() {
  failure.value = null;
  const saved = await save.run(deskInputOf(state.value), props.desk ? { expectedVersion: props.desk.version } : {});
  if (!saved) {
    failure.value = save.message ?? null;
    return;
  }
  open.value = false;
  toast.add({ title: t('huvela.services.desk.settings.desks.saved'), color: 'success', icon: 'i-lucide-check' });
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="editing ? t('huvela.services.desk.settings.desks.edit', { name: desk?.name ?? '' }) : t('huvela.services.desk.settings.desks.add')"
    :form-id="formId"
    :submit-label="t('huvela.services.desk.settings.desks.save')"
    :loading="save.pending"
  >
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <ImansFormError
        v-if="failure"
        :message="failure"
      />
      <UFormField
        v-if="!editing"
        name="key"
        :label="t('huvela.services.desk.settings.desks.key')"
        :description="t('huvela.services.desk.settings.desks.key_hint')"
        required
      >
        <UInput
          v-model="state.key"
          class="w-full"
          maxlength="40"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t('huvela.services.desk.settings.desks.name')"
        required
      >
        <UInput
          v-model="state.name"
          class="w-full"
          maxlength="120"
        />
      </UFormField>
      <UFormField
        name="profiles"
        :label="t('huvela.services.desk.settings.desks.profiles')"
        :description="t('huvela.services.desk.settings.desks.profiles_hint')"
        required
      >
        <UTextarea
          v-model="state.profiles"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <USwitch
        v-model="state.narrow"
        :label="t('huvela.services.desk.settings.desks.narrow')"
        :description="t('huvela.services.desk.settings.desks.narrow_hint')"
      />
      <UFormField
        v-if="state.narrow"
        name="members"
        :label="t('huvela.services.desk.settings.desks.members')"
      >
        <div class="flex flex-col gap-2">
          <PersonPicker
            v-model="pickedMember"
            :label="t('huvela.services.desk.settings.desks.members')"
            @select="item => add('members', item)"
          />
          <ul class="flex flex-wrap gap-2">
            <li
              v-for="entry in state.members"
              :key="entry.personId"
              class="flex items-center gap-1 rounded-md border border-default ps-3"
            >
              <span class="text-sm">{{ entry.name }}</span>
              <ImansIconButton
                icon="i-lucide-x"
                :label="t('huvela.services.desk.settings.desks.remove', { name: entry.name })"
                variant="ghost"
                @click="remove('members', entry.personId)"
              />
            </li>
          </ul>
        </div>
      </UFormField>
      <UFormField
        name="leads"
        :label="t('huvela.services.desk.settings.desks.leads')"
      >
        <div class="flex flex-col gap-2">
          <PersonPicker
            v-model="pickedLead"
            :label="t('huvela.services.desk.settings.desks.leads')"
            @select="item => add('leads', item)"
          />
          <ul class="flex flex-wrap gap-2">
            <li
              v-for="entry in state.leads"
              :key="entry.personId"
              class="flex items-center gap-1 rounded-md border border-default ps-3"
            >
              <span class="text-sm">{{ entry.name }}</span>
              <ImansIconButton
                icon="i-lucide-x"
                :label="t('huvela.services.desk.settings.desks.remove', { name: entry.name })"
                variant="ghost"
                @click="remove('leads', entry.personId)"
              />
            </li>
          </ul>
        </div>
      </UFormField>
      <USwitch
        v-model="state.fallback"
        :label="t('huvela.services.desk.settings.desks.fallback')"
      />
    </form>
  </ImansFormSlideover>
</template>
