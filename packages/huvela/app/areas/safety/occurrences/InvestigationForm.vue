<script setup lang="ts">
import { PersonPicker } from '../../people';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{
  id: string;
  investigation?: { version: number; closedAt: string | null; conclusion: string | null; waiver: string | null; method: string | null; timeline: { on: string; fact: string }[] | null; measures: string | null };
  recordedCauses?: { level: string; barrier: string; factor: string; text: string }[];
}>();
const emit = defineEmits<{ saved: [] }>();
const { t, locale } = useI18n();
const key = 'huvela.safetyOccurrences';
const mode = ref<'open' | 'conclude' | 'waive'>('open');
const open = ref(false);
const team = ref<{ personId: string | null }[]>([{ personId: null }]);
const method = ref('');
const reason = ref('');
const timeline = ref([{ on: '', fact: '' }]);
const causes = ref([{ level: 'immediate', barrier: 'engineering', factor: '', text: '' }]);
const conclusion = ref('');
const measures = ref('');
const evidence = ref('');
const controls = ['elimination', 'substitution', 'engineering', 'administrative', 'protective_equipment'];
const factors = useHuvelaQuery<{ defaultLocale: string; items: { code: string; labelKey: string | null; labels: Record<string, string> }[] }>('/api/huvela/ui/safety/cause-factors', { isEmpty: data => !data.items.length });
const command = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', () => `/api/huvela/ui/safety/investigation-${mode.value}`);

function begin(action: typeof mode.value) {
  mode.value = action;
  open.value = true;
}

async function submit() {
  const body = mode.value === 'open'
    ? { team: team.value.flatMap(({ personId }) => personId ? [personId] : []), method: method.value || undefined }
    : mode.value === 'waive'
      ? { reason: reason.value }
      : { timeline: timeline.value, causes: causes.value, conclusion: conclusion.value, measures: measures.value, evidence: evidence.value.trim().split(/\s+/).filter(Boolean) };
  if (await command.run({ id: props.id, ...body }, { expectedVersion: props.investigation?.version ?? 0 })) {
    open.value = false;
    emit('saved');
  }
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader :title="t(`${key}.investigation`)" />
    <div
      v-if="investigation?.closedAt"
      class="grid gap-3"
    >
      <p>{{ investigation.conclusion ?? investigation.waiver }}</p>
      <p v-if="investigation.measures">
        {{ investigation.measures }}
      </p>
      <ul v-if="investigation.timeline?.length">
        <li
          v-for="(entry, index) in investigation.timeline"
          :key="index"
        >
          {{ entry.on }} · {{ entry.fact }}
        </li>
      </ul>
      <ul v-if="recordedCauses?.length">
        <li
          v-for="(cause, index) in recordedCauses"
          :key="index"
        >
          {{ t(`${key}.levels.${cause.level}`) }} · {{ t(`huvela.safetyActions.controls.${cause.barrier}`) }} · {{ cause.text }}
        </li>
      </ul>
    </div>
    <div
      v-else
      class="flex flex-wrap gap-2"
    >
      <p
        v-if="investigation?.method"
        class="w-full"
      >
        {{ investigation.method }}
      </p>
      <UButton
        v-if="!investigation"
        :label="t(`${key}.investigate.open`)"
        @click="begin('open')"
      />
      <UButton
        v-else
        :label="t(`${key}.investigate.conclude`)"
        @click="begin('conclude')"
      />
      <UButton
        variant="outline"
        :label="t(`${key}.investigate.waive`)"
        @click="begin('waive')"
      />
    </div>
    <ImansFormSlideover
      v-model:open="open"
      form-id="huvela-safety-investigation-form"
      :title="t(`${key}.investigate.${mode}`)"
      :submit-label="t(`${key}.save`)"
      :loading="command.pending"
    >
      <form
        id="huvela-safety-investigation-form"
        class="grid gap-4"
        @submit.prevent="submit"
      >
        <template v-if="mode === 'open'">
          <div
            v-for="(member, index) in team"
            :key="index"
            class="grid gap-2"
          >
            <PersonPicker
              v-model="member.personId"
              :label="t(`${key}.investigator`)"
            />
            <UButton
              v-if="team.length > 1"
              variant="ghost"
              :label="t(`${key}.remove`)"
              @click="team.splice(index, 1)"
            />
          </div>
          <UButton
            variant="outline"
            :label="t(`${key}.addInvestigator`)"
            @click="team.push({ personId: null })"
          />
          <UFormField :label="t(`${key}.method`)">
            <UInput
              v-model="method"
              class="w-full"
            />
          </UFormField>
        </template>
        <UFormField
          v-else-if="mode === 'waive'"
          :label="t(`${key}.waiverReason`)"
        >
          <UTextarea
            v-model="reason"
            required
            class="w-full"
          />
        </UFormField>
        <template v-else>
          <div
            v-for="(entry, index) in timeline"
            :key="index"
            class="grid gap-2"
          >
            <UFormField :label="t(`${key}.factDate`)">
              <UInput
                v-model="entry.on"
                type="date"
                required
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t(`${key}.fact`)">
              <UTextarea
                v-model="entry.fact"
                required
                class="w-full"
              />
            </UFormField>
            <UButton
              v-if="timeline.length > 1"
              variant="ghost"
              :label="t(`${key}.remove`)"
              @click="timeline.splice(index, 1)"
            />
          </div>
          <UButton
            variant="outline"
            :label="t(`${key}.addFact`)"
            @click="timeline.push({ on: '', fact: '' })"
          />
          <HuvelaRegion :query="factors">
            <template #default="{ data }">
              <div class="grid gap-4">
                <p>{{ t(`${key}.noBlame`) }}</p>
                <div
                  v-for="(cause, index) in causes"
                  :key="index"
                  class="grid gap-2"
                >
                  <UFormField :label="t(`${key}.causeLevel`)">
                    <USelect
                      v-model="cause.level"
                      :items="['immediate', 'underlying', 'organisational'].map(value => ({ value, label: t(`${key}.levels.${value}`) }))"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField :label="t(`${key}.barrier`)">
                    <USelect
                      v-model="cause.barrier"
                      :items="controls.map(value => ({ value, label: t(`huvela.safetyActions.controls.${value}`) }))"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField :label="t(`${key}.factor`)">
                    <USelect
                      v-model="cause.factor"
                      :items="data.items.map(item => ({ value: item.code, label: item.labelKey ? t(item.labelKey) : item.labels[locale] ?? item.labels[data.defaultLocale] ?? Object.values(item.labels)[0] ?? item.code }))"
                      required
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField :label="t(`${key}.causeText`)">
                    <UTextarea
                      v-model="cause.text"
                      required
                      class="w-full"
                    />
                  </UFormField>
                  <UButton
                    v-if="causes.length > 1"
                    variant="ghost"
                    :label="t(`${key}.remove`)"
                    @click="causes.splice(index, 1)"
                  />
                </div>
                <UButton
                  variant="outline"
                  :label="t(`${key}.addCause`)"
                  @click="causes.push({ level: 'immediate', barrier: 'engineering', factor: '', text: '' })"
                />
              </div>
            </template>
          </HuvelaRegion>
          <UFormField :label="t('huvela.safetyActions.evidence')">
            <UTextarea
              v-model="evidence"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${key}.conclusion`)">
            <UTextarea
              v-model="conclusion"
              required
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${key}.measures`)">
            <UTextarea
              v-model="measures"
              required
              class="w-full"
            />
          </UFormField>
        </template>
        <ImansFormError :message="command.message" />
      </form>
    </ImansFormSlideover>
  </section>
</template>
