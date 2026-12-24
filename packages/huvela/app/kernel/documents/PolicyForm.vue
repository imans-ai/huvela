<script setup lang="ts">
/**
 * Creates a Policy Document, publishes a new version of one, or adds people to its member list, in
 * a slideover. The text is written as it will be shown (blank lines separate paragraphs) and is
 * never translated. A new version needs the reason for it, and asks every member again: an earlier
 * Acceptance does not count for the new text. The member list is chosen by searching people, or,
 * for a holder of `huvela.audiences.use`, taken from a saved Audience whose members are stored at
 * each publication.
 */
import { computed, ref, watch } from 'vue';
import { StructurePicker } from '../structure';
import {
  ACCEPTANCE_LEVELS, type AudienceRef, type PersonMatch, type PolicyFormState, type PolicyMemberSource, type PolicyView, policySchema, policyState,
} from './acceptance';
import { useAddPolicyMembers, useCreatePolicy, useMemberCandidates, usePublishPolicy } from './acceptance-queries';
import PolicyAudienceChoice from './PolicyAudienceChoice.vue';

const props = withDefaults(defineProps<{
  /** `create` a policy, publish a new `version` of `policy`, or add `members` to it. */
  mode: 'create' | 'version' | 'members';
  policy?: PolicyView | null;
}>(), { policy: null });
const emit = defineEmits<{ saved: [policy: PolicyView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const session = useImansSession();
const form = useImansForm(policySchema, policyState(props.policy) as PolicyFormState);
const search = ref('');
const chosen = ref<PersonMatch[]>([]);
const source = ref<PolicyMemberSource>('list');
const audience = ref<AudienceRef | null>(null);
const membersError = ref<string | undefined>(undefined);
let idempotencyKey = crypto.randomUUID();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(props.mode === 'create' ? policyState(null) : { ...policyState(props.policy), text: props.mode === 'members' ? '-' : '' });
  search.value = '';
  chosen.value = [];
  source.value = 'list';
  audience.value = null;
  membersError.value = undefined;
  idempotencyKey = crypto.randomUUID();
});

/** A saved Audience is offered only on a new policy, to those who may use Audiences. */
const offersAudience = computed(() => props.mode === 'create' && session.can('huvela.audiences.use'));
const sourceItems = computed(() => (['list', 'audience'] as const).map(value => ({
  value,
  label: t(`huvela.acceptance.policy_form.source.${value}`),
})));

function setSource(value: unknown) {
  if (value === 'list' || value === 'audience') source.value = value;
}

const byName = computed(() => props.mode === 'members' || (props.mode === 'create' && source.value === 'list'));

const candidates = useMemberCandidates(() => (search.value.trim().length >= 2 ? search.value.trim() : ''));
const offered = computed(() => (candidates.data ?? []).filter(match => !chosen.value.some(item => item.personId === match.personId)));
const levelItems = computed(() => ACCEPTANCE_LEVELS.map(level => ({ value: level, label: t(`huvela.acceptance.levels.${level}`) })));

const create = useCreatePolicy();
const publish = usePublishPolicy(() => props.policy?.id ?? '');
const addMembers = useAddPolicyMembers(() => props.policy?.id ?? '');
const command = computed(() => {
  if (props.mode === 'create') return create;
  return props.mode === 'version' ? publish : addMembers;
});

const title = computed(() => t(`huvela.acceptance.policy_form.title.${props.mode}`));
const list = () => chosen.value.map(item => (item.relationshipId ? { relationshipId: item.relationshipId } : { personId: item.personId }));

function choose(match: PersonMatch) {
  chosen.value = [...chosen.value, match];
}

function drop(match: PersonMatch) {
  chosen.value = chosen.value.filter(item => item.personId !== match.personId);
}

async function onSubmit() {
  form.formError.value = null;
  membersError.value = undefined;
  if (props.mode === 'members' && chosen.value.length === 0) {
    membersError.value = t('huvela.acceptance.policy_form.members_required');
    return;
  }
  const fromAudience = props.mode === 'create' && source.value === 'audience';
  if (fromAudience && audience.value === null) {
    membersError.value = t('huvela.acceptance.policy_form.saved_audience_required');
    return;
  }
  let saved: PolicyView | undefined;
  if (props.mode === 'create') {
    saved = await create.run({
      legalEntityId: form.state.legalEntityId,
      title: form.state.title,
      level: form.state.level,
      text: form.state.text,
      members: fromAudience && audience.value ? { audience: audience.value } : { list: list() },
    }, { idempotencyKey });
  }
  else if (props.mode === 'version') {
    saved = await publish.run({ title: form.state.title, text: form.state.text, reason: form.state.reason }, { expectedVersion: props.policy?.version ?? 0 });
  }
  else {
    saved = await addMembers.run({ members: list() }, { expectedVersion: props.policy?.version ?? 0 });
  }
  if (!saved) {
    form.formError.value = command.value.message ?? null;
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
    :title="title"
    :form-id="form.id"
    :submit-label="t(`huvela.acceptance.policy_form.submit.${mode}`)"
    :loading="command.pending"
    :dirty="form.isDirty.value || chosen.length > 0 || audience !== null"
  >
    <template #intro>
      {{ t(`huvela.acceptance.policy_form.intro.${mode}`) }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <template v-if="mode === 'create'">
        <StructurePicker
          v-model="form.state.legalEntityId"
          kind="legal_entity"
          name="legalEntityId"
          :label="t('huvela.acceptance.policy_form.legal_entity')"
          required
        />
        <UFormField
          name="level"
          :label="t('huvela.acceptance.policy_form.level')"
          :description="t('huvela.acceptance.policy_form.level_help')"
          required
        >
          <USelect
            v-model="form.state.level"
            class="w-full"
            :items="levelItems"
          />
        </UFormField>
      </template>
      <template v-if="mode !== 'members'">
        <UFormField
          name="title"
          :label="t('huvela.acceptance.policy_form.policy_title')"
          required
        >
          <UInput
            v-model="form.state.title"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="text"
          :label="t('huvela.acceptance.policy_form.text')"
          :description="t('huvela.acceptance.policy_form.text_help')"
          required
        >
          <UTextarea
            v-model="form.state.text"
            class="w-full"
            :rows="12"
          />
        </UFormField>
      </template>
      <UFormField
        v-if="mode === 'version'"
        name="reason"
        :label="t('huvela.acceptance.policy_form.reason')"
        :description="t('huvela.acceptance.policy_form.reason_help')"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        v-if="offersAudience"
        name="source"
        :label="t('huvela.acceptance.policy_form.source.label')"
      >
        <URadioGroup
          :model-value="source"
          :items="sourceItems"
          :ui="{ item: 'min-h-11' }"
          @update:model-value="setSource"
        />
      </UFormField>
      <PolicyAudienceChoice
        v-if="offersAudience && source === 'audience'"
        v-model="audience"
        :error="membersError"
      />
      <template v-if="byName">
        <UFormField
          name="members"
          :label="t('huvela.acceptance.policy_form.members')"
          :description="t('huvela.acceptance.policy_form.members_help')"
          :error="membersError"
        >
          <UInput
            v-model="search"
            class="w-full"
            icon="i-lucide-search"
            :placeholder="t('huvela.acceptance.policy_form.search')"
          />
        </UFormField>
        <ul
          v-if="offered.length > 0"
          role="list"
          class="flex flex-col gap-2"
        >
          <li
            v-for="match in offered"
            :key="match.personId"
            class="flex items-center gap-3"
          >
            <span class="min-w-0 flex-1 truncate">{{ match.displayName }}</span>
            <UButton
              :label="t('huvela.acceptance.policy_form.add')"
              :aria-label="t('huvela.acceptance.policy_form.add_named', { name: match.displayName })"
              icon="i-lucide-plus"
              color="neutral"
              variant="outline"
              @click="choose(match)"
            />
          </li>
        </ul>
        <div
          v-if="chosen.length > 0"
          class="flex flex-col gap-2"
        >
          <p class="text-sm font-medium text-highlighted">
            {{ t('huvela.acceptance.policy_form.chosen', { count: chosen.length }) }}
          </p>
          <ul
            role="list"
            class="flex flex-col gap-2"
          >
            <li
              v-for="match in chosen"
              :key="match.personId"
              class="flex items-center gap-3"
            >
              <span class="min-w-0 flex-1 truncate">{{ match.displayName }}</span>
              <UButton
                :label="t('huvela.acceptance.policy_form.remove')"
                :aria-label="t('huvela.acceptance.policy_form.remove_named', { name: match.displayName })"
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                @click="drop(match)"
              />
            </li>
          </ul>
        </div>
      </template>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
