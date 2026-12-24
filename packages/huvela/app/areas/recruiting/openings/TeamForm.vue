<script setup lang="ts">
/**
 * Sets the hiring team of an Opening: recruiters (one of them the lead), hiring managers and
 * interviewers. A Person is found by name; whoever is left out stops reaching the Opening today,
 * whoever is added reaches it from today.
 */
import { computed, ref, watch } from 'vue';
import { useOpeningCommands, usePersonSearch } from './queries';
import { TEAM_ROLES, type OpeningDetail, type PersonChoice, type TeamRole } from './types';

interface MemberRow {
  personId: string;
  name: string;
  role: TeamRole;
  lead: boolean;
}

const props = defineProps<{ opening: OpeningDetail }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'recruiting-team-form';
const formError = ref<string | null>(null);
const members = ref<MemberRow[]>([]);
const search = ref('');
const found = ref<readonly PersonChoice[]>([]);
const role = ref<TeamRole>('interviewer');

const commands = useOpeningCommands(() => props.opening.id);
const searchPeople = usePersonSearch();
const roleItems = computed(() => TEAM_ROLES.map(value => ({ value, label: t(`huvela.recruiting.openings.roles.${value}`) })));

watch(open, (opened) => {
  if (!opened) return;
  members.value = props.opening.team.map(member => ({ personId: member.person.id, name: member.person.name ?? '—', role: member.role, lead: member.lead }));
  search.value = '';
  found.value = [];
  formError.value = null;
});

async function find() {
  found.value = await searchPeople(search.value);
}

function add(person: PersonChoice) {
  if (members.value.some(member => member.personId === person.personId && member.role === role.value)) return;
  members.value = [...members.value, { personId: person.personId, name: person.name, role: role.value, lead: false }];
  search.value = '';
  found.value = [];
}

function makeLead(index: number) {
  members.value = members.value.map((member, position) => ({ ...member, lead: position === index }));
}

function remove(index: number) {
  members.value = members.value.filter((_, position) => position !== index);
}

async function onSubmit() {
  const saved = await commands.team.run(
    { members: members.value.map(member => ({ personId: member.personId, role: member.role, lead: member.lead })) },
    { expectedVersion: props.opening.version },
  );
  if (!saved) {
    formError.value = commands.team.message ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recruiting.openings.team.edit_title')"
    :form-id="formId"
    :submit-label="t('huvela.recruiting.openings.form.save')"
    :loading="commands.team.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.recruiting.openings.team.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <ul class="flex flex-col divide-y divide-default">
        <li
          v-for="(member, index) in members"
          :key="`${member.personId}:${member.role}`"
          class="flex min-h-16 flex-wrap items-center gap-2 py-2"
        >
          <span class="flex-1 font-medium text-highlighted">{{ member.name }}</span>
          <UBadge
            color="neutral"
            variant="subtle"
            :label="t(`huvela.recruiting.openings.roles.${member.role}`)"
          />
          <UBadge
            v-if="member.lead"
            color="primary"
            variant="subtle"
            :label="t('huvela.recruiting.openings.team.lead')"
          />
          <UButton
            v-else-if="member.role === 'recruiter'"
            color="neutral"
            variant="ghost"
            :label="t('huvela.recruiting.openings.team.make_lead')"
            @click="makeLead(index)"
          />
          <ImansIconButton
            icon="i-lucide-user-minus"
            :label="t('huvela.recruiting.openings.team.remove')"
            @click="remove(index)"
          />
        </li>
      </ul>
      <ImansFormSection :title="t('huvela.recruiting.openings.team.add_title')">
        <div class="flex flex-col gap-3">
          <UFormField
            name="role"
            :label="t('huvela.recruiting.openings.fields.role')"
          >
            <USelect
              v-model="role"
              class="w-full"
              :items="roleItems"
            />
          </UFormField>
          <UFormField
            name="search"
            :label="t('huvela.recruiting.openings.team.search')"
          >
            <div class="flex gap-2">
              <UInput
                v-model="search"
                icon="i-lucide-search"
                class="flex-1"
                @keydown.enter.prevent="find"
              />
              <UButton
                color="neutral"
                variant="outline"
                :label="t('huvela.recruiting.openings.team.find')"
                @click="find"
              />
            </div>
          </UFormField>
          <ul
            v-if="found.length > 0"
            class="flex flex-col divide-y divide-default"
          >
            <li
              v-for="person in found"
              :key="person.personId"
            >
              <button
                type="button"
                class="flex min-h-16 w-full items-center gap-2 py-2 text-left"
                @click="add(person)"
              >
                <UIcon
                  name="i-lucide-user-plus"
                  class="size-4 text-muted"
                />
                <span>{{ person.name }}</span>
              </button>
            </li>
          </ul>
        </div>
      </ImansFormSection>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
