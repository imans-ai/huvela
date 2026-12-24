<script setup lang="ts">
import { z } from 'zod';
import { AudiencePicker, definitionOf, draftAddressesAnyone, emptyDraft } from '../../../kernel/audience';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

type Role = 'mentor' | 'mentee';
interface Pair {
  id: string;
  state: string;
  version: number;
  lineManager: boolean;
  goals: string[] | null;
  myRole: Role | null;
  mentorAcceptedOn: string | null;
  menteeAcceptedOn: string | null;
  meetingCount: number | null;
}
interface View {
  relationshipId: string | null;
  programmes: { id: string; name: string; purpose: string; endsOn: string }[];
  signups: { programmeId: string; role: Role }[];
  pairs: Pair[];
}
const { t } = useI18n();
const key = 'huvela.learning_mentoring.';
const roles = ['mentor', 'mentee'] as const;
const props = defineProps<{ manage?: boolean }>();
const view = useHuvelaQuery<View>('/api/huvela/ui/learning/mentoring', { isEmpty: data => !data.programmes.length && !data.pairs.length });
const signup = useHuvelaCommand<{ programmeId: string; relationshipId: string; role: Role }, unknown>('POST', '/api/huvela/ui/learning/mentoring-sign-up');
const accept = useHuvelaCommand<{ pairId: string; relationshipId: string }, unknown>('POST', '/api/huvela/ui/learning/mentoring-accept');
const close = useHuvelaCommand<{ pairId: string; relationshipId: string }, unknown>('POST', '/api/huvela/ui/learning/mentoring-close');
const saveProgramme = useHuvelaCommand<{ ownerRelationshipId: string; name: string; purpose: string; startsOn: string; endsOn: string; audience: unknown }, unknown>('POST', '/api/huvela/ui/learning/mentoring-programme');
const open = ref(false);
const audience = ref(emptyDraft());
const form = reactive({ name: '', purpose: '', startsOn: '', endsOn: '' });
const schema = z.object({ name: z.string().trim().min(1).max(2000), purpose: z.string().trim().min(1).max(2000), startsOn: z.iso.date(), endsOn: z.iso.date() });
async function save() {
  const ownerRelationshipId = view.data?.relationshipId;
  if (ownerRelationshipId && await saveProgramme.run({ ...form, ownerRelationshipId, audience: draftAddressesAnyone(audience.value) ? definitionOf(audience.value) : null })) {
    open.value = false;
    Object.assign(form, { name: '', purpose: '', startsOn: '', endsOn: '' });
    audience.value = emptyDraft();
    await view.refresh();
  }
}
async function signUp(programmeId: string, role: Role) {
  const relationshipId = view.data?.relationshipId;
  if (relationshipId && await signup.run({ programmeId, relationshipId, role })) await view.refresh();
}
async function update(pair: Pair, action: 'accept' | 'close') {
  const relationshipId = view.data?.relationshipId;
  const command = action === 'accept' ? accept : close;
  if (relationshipId && await command.run({ pairId: pair.id, relationshipId }, { expectedVersion: pair.version })) await view.refresh();
}
</script>

<template>
  <UButton
    v-if="props.manage && view.data?.relationshipId"
    class="mb-4"
    :label="t(key + 'new')"
    @click="open = true"
  />
  <HuvelaRegion
    :query="view"
    :empty="{ icon: 'i-lucide-handshake', title: t(key + 'empty') }"
  >
    <template #default="{ data }">
      <div class="space-y-3">
        <ImansFormError
          v-if="signup.message || accept.message || close.message"
          :message="signup.message || accept.message || close.message"
        />
        <UCard
          v-for="programme in data.programmes"
          :key="programme.id"
        >
          <h3>{{ programme.name }}</h3>
          <p>{{ programme.purpose }}</p>
          <p>{{ t(key + 'ends', { date: programme.endsOn }) }}</p>
          <div
            v-if="data.relationshipId"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-for="role in roles"
              :key="role"
              class="min-h-16"
              :disabled="data.signups.some((row) => row.programmeId === programme.id && row.role === role)"
              :label="t(`${key}sign_up.${role}`)"
              :loading="signup.pending"
              @click="signUp(programme.id, role)"
            />
          </div>
        </UCard>
        <UCard
          v-for="pair in data.pairs"
          :key="pair.id"
        >
          <h3>{{ t(`${key}state.${pair.state}`) }}</h3>
          <p v-if="pair.lineManager">
            {{ t(key + 'line_manager') }}
          </p>
          <p v-if="pair.meetingCount !== null">
            {{ t(key + 'meetings', pair.meetingCount) }}
          </p>
          <ul v-if="pair.goals?.length">
            <li
              v-for="goal in pair.goals"
              :key="goal"
            >
              {{ goal }}
            </li>
          </ul>
          <div
            v-if="pair.myRole && data.relationshipId"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-if="pair.state === 'proposed' && !(pair.myRole === 'mentor' ? pair.mentorAcceptedOn : pair.menteeAcceptedOn)"
              class="min-h-16"
              :label="t(key + 'accept')"
              :loading="accept.pending"
              @click="update(pair, 'accept')"
            />
            <UButton
              v-if="pair.state === 'proposed' || pair.state === 'active'"
              class="min-h-16"
              variant="outline"
              :label="t(key + 'close')"
              :loading="close.pending"
              @click="update(pair, 'close')"
            />
          </div>
        </UCard>
      </div>
    </template>
  </HuvelaRegion>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(key + 'new')"
    form-id="mentoring-programme"
    :submit-label="t(key + 'new')"
    :loading="saveProgramme.pending"
  >
    <UForm
      id="mentoring-programme"
      :state="form"
      :schema="schema"
      class="space-y-4"
      @submit="save"
    >
      <UFormField
        name="name"
        :label="t(key + 'name')"
        required
      >
        <UInput
          v-model="form.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="purpose"
        :label="t(key + 'purpose')"
        required
      >
        <UTextarea
          v-model="form.purpose"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="startsOn"
        :label="t(key + 'starts_on')"
        required
      >
        <UInput
          v-model="form.startsOn"
          type="date"
        />
      </UFormField>
      <UFormField
        name="endsOn"
        :label="t(key + 'ends_on')"
        required
      >
        <UInput
          v-model="form.endsOn"
          type="date"
        />
      </UFormField>
      <p>{{ t(key + 'audience') }}</p>
      <AudiencePicker v-model="audience" />
      <ImansFormError
        v-if="saveProgramme.message"
        :message="saveProgramme.message"
      />
    </UForm>
  </ImansFormSlideover>
</template>
