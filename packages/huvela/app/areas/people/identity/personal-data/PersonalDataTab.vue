<script setup lang="ts">
/**
 * The Contact and profile tab of the Person Record: contacts and addresses, emergency contacts,
 * immigration and the profile, each as the viewer may see it (a manager sees the profile only),
 * with HR's edit (applied at once, with a reason, the person told) and the history of changes and
 * requests. The civil identity stays on the Personal tab.
 *
 * Props and events as every Record tab (`OverviewTab.vue` of `identity/persons`).
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import type { PersonRecord } from '../persons';
import ChangeForm from './ChangeForm.vue';
import FieldGroupCard from './FieldGroupCard.vue';
import RequestList from './RequestList.vue';
import { usePersonalData } from './queries';
import { type FieldGroup, RECORD_SECTIONS, groupOf } from './types';

const props = defineProps<{ record: PersonRecord }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const session = useImansSession();
const KEY = 'huvela.people.identity_personal_data';
const personId = computed(() => props.record.person.id);
const data = usePersonalData(personId);
const canEdit = computed(() => session.can('huvela.people.manage') && !props.record.self);
const sections = RECORD_SECTIONS.filter(section => section.key !== 'identity');

const editing = ref<FieldGroup | null>(null);
const formOpen = ref(false);
const editedView = computed(() => (editing.value && data.data ? groupOf(data.data, editing.value) ?? null : null));

function edit(group: FieldGroup) {
  editing.value = group;
  formOpen.value = true;
}

async function saved() {
  await data.refresh();
  emit('changed');
}
</script>

<template>
  <HuvelaRegion :query="data">
    <template #default="{ data: personal }">
      <div class="flex flex-col gap-8">
        <UAlert
          v-if="personal.missingPackFields.length > 0"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="t(`${KEY}.missing_pack_fields`, { count: personal.missingPackFields.length })"
        />
        <section
          v-for="section in sections"
          :key="section.key"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader :title="t(`${KEY}.sections.${section.key}`)" />
          <div class="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
            <template
              v-for="group in section.groups"
              :key="group"
            >
              <FieldGroupCard
                v-if="groupOf(personal, group)"
                :group="group"
                :view="groupOf(personal, group)!"
                :data="personal"
                mode="staff"
                :can-edit="canEdit && !groupOf(personal, group)!.hidden"
                @change="edit(group)"
              />
            </template>
          </div>
        </section>
        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t(`${KEY}.history.title`)"
            :description="t(`${KEY}.history.description`)"
          />
          <RequestList
            :requests="personal.requests"
            mode="staff"
          />
        </section>
        <ChangeForm
          v-if="editing && editedView"
          v-model:open="formOpen"
          :group="editing"
          :view="editedView"
          :data="personal"
          mode="staff"
          :person-id="personId"
          @saved="saved"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
