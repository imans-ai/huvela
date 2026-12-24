<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { UnitPicker } from '../../org';
import { PersonPicker } from '../../people';

interface Setup {
  kind: string;
  cycleId: string;
  scope: { kind: 'cycle' } | { kind: 'org_unit'; unitId: string };
  facilitatorRelationshipId: string;
  participants: string[];
}
interface Meeting {
  id: string;
  kind: string;
  heldOn: string;
  notes: string | null;
  participants: string[];
  agenda: { goalId: string; title: string; reasons: string[] }[];
  decisions: { id: string; text: string; goalId: string | null }[];
  restrictedAgendaCount: number;
  next: Setup;
}
interface Decision { goalId: string; text: string; initiative: string }
const props = defineProps<{ id?: string }>();
const ns = 'huvela.goals_rituals';
const { t } = useI18n();
const format = useTimeFormat();
const router = useRouter();
const base = '/api/huvela/ui/goals/rituals';
const meetings = useHuvelaQuery<Meeting[]>(base, { query: computed(() => props.id ? { id: props.id } : {}), isEmpty: rows => !rows.length });
const cycles = useHuvelaQuery<{ id: string; name: string }[]>('/api/huvela/ui/goals/cycles');
const create = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', base);
const team = ref<{ relationshipId: string; name: string }[]>([]);
const facilitator = ref<string | null>(null);
const person = ref<string | null>(null);
const formId = useId();
const open = ref(false);
const token = ref('');
const state = reactive({ kind: 'review', cycleId: undefined as string | undefined, heldOn: '', unitId: null as string | null, notes: '', facilitatorId: '', decisions: [] as Decision[] });
const goalOptions = useHuvelaQuery<{ id: string; title: string }[]>('/api/huvela/ui/goals/collective', {
  query: computed(() => ({ cycleId: state.cycleId })),
});
const kinds = computed(() => ['planning', 'follow_up', 'review', 'retrospective'].map(value => ({ value, label: t(`${ns}.kinds.${value}`) })));

function start(previous?: Setup) {
  state.kind = previous?.kind ?? 'review';
  state.cycleId = previous?.cycleId;
  state.unitId = previous?.scope.kind === 'org_unit' ? previous.scope.unitId : null;
  state.heldOn = '';
  state.notes = '';
  state.facilitatorId = previous?.facilitatorRelationshipId ?? '';
  state.decisions = [];
  team.value = (previous?.participants ?? []).map((relationshipId, i) => ({ relationshipId, name: t(`${ns}.attendee`, { number: i + 1 }) }));
  token.value = crypto.randomUUID();
  open.value = true;
}

function add(item: { relationshipId: string; name: string } | null) {
  if (item && !team.value.some(({ relationshipId }) => item.relationshipId === relationshipId)) team.value.push(item);
  person.value = null;
}

async function save() {
  if (!state.cycleId || !state.heldOn || !state.facilitatorId || !team.value.some(({ relationshipId }) => relationshipId !== state.facilitatorId)) return;
  const result = await create.run({
    cycleId: state.cycleId, heldOn: state.heldOn, kind: state.kind, notes: state.notes,
    scope: state.unitId ? { kind: 'org_unit', unitId: state.unitId } : { kind: 'cycle' },
    facilitatorRelationshipId: state.facilitatorId, participants: team.value.map(({ relationshipId }) => relationshipId),
    decisions: state.decisions.map(({ goalId, text, initiative }) => ({ goalId: goalId === 'none' ? null : goalId, text, ...(goalId !== 'none' && initiative.trim() ? { initiative: { title: initiative } } : {}) })),
  }, { idempotencyKey: token.value });
  if (!result) return;
  open.value = false;
  await router.push(`/huvela/goals/rituals/${result.id}`);
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <UButton
      v-if="!id"
      class="self-start"
      :label="t(`${ns}.hold`)"
      @click="start()"
    />
    <HuvelaRegion
      :query="meetings"
      :empty="{ title: t(`${ns}.empty`), icon: 'i-lucide-calendar' }"
    >
      <template #default="{ data }">
        <ul
          v-if="!id"
          class="flex flex-col gap-2"
        >
          <li
            v-for="item in data"
            :key="item.id"
          >
            <NuxtLink
              :to="`/huvela/goals/rituals/${item.id}`"
              class="flex min-h-16 flex-col justify-center rounded-md border border-default p-3 hover:underline"
            >
              <strong>{{ t(`${ns}.kinds.${item.kind}`) }}</strong>
              <span class="text-sm text-muted">{{ format.date(item.heldOn) }}</span>
            </NuxtLink>
          </li>
        </ul>
        <template v-else>
          <section
            v-for="item in data"
            :key="item.id"
            class="flex flex-col gap-4"
          >
            <ImansSectionHeader
              :title="t(`${ns}.kinds.${item.kind}`)"
              :description="format.date(item.heldOn)"
              :level="2"
            />
            <p class="text-sm text-muted">
              {{ t(`${ns}.attendance`, item.participants.length + 1) }}
            </p>
            <p
              v-if="item.notes"
              class="whitespace-pre-wrap"
            >
              {{ item.notes }}
            </p>
            <ImansSectionHeader
              :title="t(`${ns}.agenda`)"
              :level="3"
            />
            <p
              v-if="!item.agenda.length && !item.restrictedAgendaCount"
              class="text-sm text-muted"
            >
              {{ t(`${ns}.noAgenda`) }}
            </p>
            <ul class="flex flex-col gap-2">
              <li
                v-for="entry in item.agenda"
                :key="entry.goalId"
                class="rounded-md border border-default p-3"
              >
                <NuxtLink
                  :to="`/huvela/goals/${entry.goalId}`"
                  class="font-medium hover:underline"
                >{{ entry.title }}</NuxtLink>
                <p
                  v-if="entry.reasons.length"
                  class="text-sm text-muted"
                >
                  {{ entry.reasons.map((reason) => t(`${ns}.reasons.${reason}`)).join(' · ') }}
                </p>
              </li>
            </ul>
            <p
              v-if="item.restrictedAgendaCount"
              class="text-sm text-muted"
            >
              {{ t(`${ns}.restricted`, item.restrictedAgendaCount) }}
            </p>
            <template v-if="item.decisions.length">
              <ImansSectionHeader
                :title="t(`${ns}.decisions`)"
                :level="3"
              />
              <ul class="flex flex-col gap-2">
                <li
                  v-for="decision in item.decisions"
                  :key="decision.id"
                  class="whitespace-pre-wrap rounded-md border border-default p-3"
                >
                  {{ decision.text }}
                </li>
              </ul>
            </template>
            <UButton
              class="self-start"
              :label="t(`${ns}.next`)"
              variant="outline"
              @click="start(item.next)"
            />
          </section>
        </template>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :title="t(`${ns}.hold`)"
      :form-id="formId"
      :loading="create.pending"
    >
      <form
        :id="formId"
        class="flex flex-col gap-4"
        @submit.prevent="save"
      >
        <ImansFormError
          v-if="create.message"
          :message="create.message"
        />
        <UFormField
          :label="t(`${ns}.cycle`)"
          required
        >
          <USelect
            v-model="state.cycleId"
            :items="(cycles.data ?? []).map(({ id: value, name: label }) => ({ value, label }))"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t(`${ns}.kind`)"
          required
        >
          <USelect
            v-model="state.kind"
            :items="kinds"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t(`${ns}.date`)"
          required
        >
          <UInput
            v-model="state.heldOn"
            type="date"
            required
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t(`${ns}.unit`)"
          :help="t(`${ns}.unitHelp`)"
        >
          <UnitPicker
            v-model="state.unitId"
            name="unit"
          />
        </UFormField>
        <UFormField
          :label="t(`${ns}.facilitator`)"
          required
        >
          <PersonPicker
            v-model="facilitator"
            :label="t(`${ns}.facilitator`)"
            @select="(item) => state.facilitatorId = item?.relationshipId ?? ''"
          />
        </UFormField>
        <UFormField
          :label="t(`${ns}.participants`)"
          required
        >
          <PersonPicker
            v-model="person"
            :label="t(`${ns}.participants`)"
            @select="add"
          />
        </UFormField>
        <ul class="flex flex-col gap-2">
          <li
            v-for="(item, index) in team"
            :key="item.relationshipId"
            class="flex items-center justify-between gap-2"
          >
            <span>{{ item.name }}</span>
            <ImansIconButton
              icon="i-lucide-x"
              :label="t(`${ns}.remove`)"
              @click="team.splice(index, 1)"
            />
          </li>
        </ul>
        <UFormField
          :label="t(`${ns}.notes`)"
          :help="t(`${ns}.narrativeHelp`)"
        >
          <UTextarea
            v-model="state.notes"
            class="w-full"
            :maxlength="4000"
          />
        </UFormField>
        <fieldset
          v-for="(decision, index) in state.decisions"
          :key="index"
          class="flex flex-col gap-2 rounded-md border border-default p-3"
        >
          <UFormField :label="t(`${ns}.goal`)">
            <USelect
              v-model="decision.goalId"
              :items="[{ value: 'none', label: t(`${ns}.noGoal`) }, ...(goalOptions.data ?? []).map(({ id: value, title: label }) => ({ value, label }))]"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :label="t(`${ns}.decision`)"
            :help="t(`${ns}.narrativeHelp`)"
          >
            <UTextarea
              v-model="decision.text"
              class="w-full"
              :maxlength="2000"
              required
            />
          </UFormField>
          <UFormField
            v-if="decision.goalId && decision.goalId !== 'none'"
            :label="t(`${ns}.initiative`)"
            :help="t(`${ns}.initiativeHelp`)"
          >
            <UInput
              v-model="decision.initiative"
              class="w-full"
              :maxlength="250"
            />
          </UFormField>
          <UButton
            :label="t(`${ns}.remove`)"
            color="neutral"
            variant="ghost"
            @click="state.decisions.splice(index, 1)"
          />
        </fieldset>
        <UButton
          :label="t(`${ns}.addDecision`)"
          color="neutral"
          variant="outline"
          :disabled="state.decisions.length >= 50"
          @click="state.decisions.push({ goalId: 'none', text: '', initiative: '' })"
        />
      </form>
    </ImansFormSlideover>
  </div>
</template>
