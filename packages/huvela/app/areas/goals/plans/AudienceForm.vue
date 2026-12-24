<script setup lang="ts">
/**
 * Who sees a goal and who takes part in it, in a slideover: its visibility (`restricted` or
 * `organization`; the owner of a person goal widens it, anyone who edits it narrows it) and its
 * Contributors, colleagues or units, who read the goal and nothing else. The form sends the whole
 * list and the version the goal was read at.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { UnitPicker } from '../../org';
import { PersonPicker } from '../../people';
import { type GoalDetail, OFFERED_VISIBILITIES, type Visibility } from './model';
import { useGoalActions } from './queries';

const props = defineProps<{ goal: GoalDetail }>();
const emit = defineEmits<{ saved: [goal: GoalDetail] }>();
const open = defineModel<boolean>('open', { default: false });

interface Entry {
  readonly relationshipId: string | null;
  readonly unitId: string | null;
  readonly label: string;
}

const { t } = useI18n();
const schema = z.object({ visibility: z.enum(['organization', 'restricted', 'confidential']) });
const form = useImansForm(schema, { visibility: props.goal.visibility as Visibility });
const entries = ref<Entry[]>([]);
const personId = ref<string | null>(null);
const viewerId = ref<string | null>(null);
const viewers = ref<{ relationshipId: string; name: string | null }[]>([]);
const unitId = ref<string | null>(null);

function reset(): void {
  form.reset({ visibility: props.goal.visibility });
  entries.value = props.goal.contributors.map(item => ({ relationshipId: item.relationshipId, unitId: item.unitId, label: item.label ?? t('huvela.goals.plans.owner.hidden') }));
  personId.value = null;
  viewerId.value = null;
  viewers.value = [...props.goal.namedViewers];
  unitId.value = null;
}

watch(open, (opened) => {
  if (opened) reset();
});

const visibilityItems = computed(() => [...OFFERED_VISIBILITIES, 'confidential' as const].map(value => ({
  value,
  label: t(`huvela.goals.plans.visibility.${value}`),
  ...(value !== 'confidential' ? { description: t(`huvela.goals.plans.visibility.${value}_help`) } : {}),
})));
const changed = computed(() => form.isDirty.value || entries.value.length !== props.goal.contributors.length
  || entries.value.some((entry, index) => entry.relationshipId !== props.goal.contributors[index]?.relationshipId || entry.unitId !== props.goal.contributors[index]?.unitId)
  || viewers.value.map(({ relationshipId }) => relationshipId).join() !== props.goal.namedViewers.map(({ relationshipId }) => relationshipId).join());

function addViewer(item: { relationshipId: string; name: string } | null) {
  if (item && !viewers.value.some(({ relationshipId }) => item.relationshipId === relationshipId)) viewers.value.push(item);
  viewerId.value = null;
}

function addPerson(item: { relationshipId: string; name: string } | null): void {
  if (!item || entries.value.some(entry => entry.relationshipId === item.relationshipId)) return;
  entries.value.push({ relationshipId: item.relationshipId, unitId: null, label: item.name });
  personId.value = null;
}

function addUnit(): void {
  const id = unitId.value;
  if (!id || entries.value.some(entry => entry.unitId === id)) return;
  entries.value.push({ relationshipId: null, unitId: id, label: t('huvela.goals.plans.audience.unit_added') });
  unitId.value = null;
}

function remove(index: number): void {
  entries.value.splice(index, 1);
}

const actions = useGoalActions(() => props.goal.id);
const pending = computed(() => actions.audience.pending);

async function onSubmit(): Promise<void> {
  const contributors = entries.value.map(entry => (entry.unitId ? { unitId: entry.unitId } : { relationshipId: entry.relationshipId ?? '' }));
  const namedViewers = form.state.visibility === 'confidential' ? viewers.value.map(({ relationshipId }) => relationshipId) : undefined;
  const saved = await actions.audience.run({ visibility: form.state.visibility, contributors, namedViewers }, { expectedVersion: props.goal.version });
  if (!saved) {
    form.clearErrors();
    if (actions.audience.fields.includes('visibility')) form.setServerErrors({ visibility: actions.audience.message ?? '' });
    else form.formError.value = actions.audience.message ?? '';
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
    :title="t('huvela.goals.plans.audience.title')"
    :form-id="form.id"
    :submit-label="t('huvela.goals.plans.form.save')"
    :loading="pending"
    :dirty="changed"
  >
    <template #intro>
      {{ t('huvela.goals.plans.audience.intro') }}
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
        name="visibility"
        :label="t('huvela.goals.plans.fields.visibility')"
      >
        <URadioGroup
          v-model="form.state.visibility"
          :items="visibilityItems"
        />
      </UFormField>
      <ImansSectionHeader
        :title="t('huvela.goals.plans.audience.contributors')"
        :description="t('huvela.goals.plans.audience.contributors_help')"
        :level="3"
      />
      <p
        v-if="entries.length === 0"
        class="text-sm text-muted"
      >
        {{ t('huvela.goals.plans.audience.none') }}
      </p>
      <ul
        v-else
        class="flex flex-col gap-2"
      >
        <li
          v-for="(entry, index) in entries"
          :key="entry.relationshipId ?? entry.unitId ?? index"
          class="flex min-h-12 items-center justify-between gap-2 rounded-md border border-default px-3"
        >
          <span class="flex items-center gap-2">
            <UIcon
              :name="entry.unitId ? 'i-lucide-network' : 'i-lucide-user'"
              class="size-4 text-muted"
            />
            {{ entry.label }}
          </span>
          <ImansIconButton
            icon="i-lucide-x"
            :label="t('huvela.goals.plans.audience.remove', { name: entry.label })"
            @click="remove(index)"
          />
        </li>
      </ul>
      <UFormField
        name="person"
        :label="t('huvela.goals.plans.audience.add_person')"
      >
        <PersonPicker
          v-model="personId"
          :label="t('huvela.goals.plans.audience.add_person')"
          @select="addPerson"
        />
      </UFormField>
      <UFormField
        name="unit"
        :label="t('huvela.goals.plans.audience.add_unit')"
      >
        <div class="flex gap-2">
          <UnitPicker
            v-model="unitId"
            name="unit"
            class="w-full"
          />
          <UButton
            :label="t('huvela.goals.plans.audience.add')"
            color="neutral"
            variant="outline"
            :disabled="!unitId"
            @click="addUnit"
          />
        </div>
      </UFormField>
      <template v-if="form.state.visibility === 'confidential'">
        <UFormField :label="t('huvela.goals_programme.namedViewers')">
          <PersonPicker
            v-model="viewerId"
            :label="t('huvela.goals_programme.namedViewers')"
            @select="addViewer"
          />
        </UFormField>
        <ul class="flex flex-col gap-2">
          <li
            v-for="(viewer, index) in viewers"
            :key="viewer.relationshipId"
            class="flex items-center justify-between gap-2"
          >
            <span>{{ viewer.name ?? t('huvela.goals.plans.owner.hidden') }}</span>
            <ImansIconButton
              icon="i-lucide-x"
              :label="t('huvela.goals_rituals.remove')"
              @click="viewers.splice(index, 1)"
            />
          </li>
        </ul>
      </template>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
