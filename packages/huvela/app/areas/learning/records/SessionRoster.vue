<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

type Mark = 'present' | 'absent' | 'excused' | 'partial';
type Toggle = Exclude<Mark, 'partial'>;
interface Session {
  id: string;
  version: number;
  title: string | null;
  state: string;
  plan: { dates: { id: string; from: string; place: string }[] };
}
interface Member { relationshipId: string; name: string; marks: Record<string, { state: Mark }> }

const props = defineProps<{ id: string; teaching?: boolean }>();
const { t, d } = useI18n();
const base = '/api/huvela/ui/learning';
const detail = useHuvelaQuery<Session[], Session>(() => `${base}/${props.teaching ? 'teaching' : 'sessions'}`, {
  query: () => ({ sessionId: props.id }), select: rows => rows[0]!, isEmpty: session => !session,
});
const roster = useHuvelaQuery<Member[]>(() => `${base}/${props.teaching ? 'teaching-roster' : 'roster'}`, { query: () => ({ sessionId: props.id }), isEmpty: rows => !rows.length });
const save = useHuvelaCommand<{ sessionId: string; sessionDateId: string; rows: { relationshipId: string; mark: { state: Toggle } }[] }, string[]>('POST', `${base}/attendance`);
const seal = useHuvelaCommand<{ sessionId: string }, { recordIds: string[] }>('POST', `${base}/seal`);
const day = ref<string>();
const pending = ref<Record<string, Toggle>>({});
const choices = ['present', 'absent', 'excused'] as const;
watch(day, () => {
  pending.value = {};
});

function state(row: Member, sessionDateId: string) {
  return pending.value[row.relationshipId] ?? row.marks[sessionDateId]?.state;
}

async function saveMarks(session: Session, sessionDateId: string) {
  const rows = Object.entries(pending.value).map(([relationshipId, value]) => ({ relationshipId, mark: { state: value } }));
  if (!rows.length) return;
  if (await save.run({ sessionId: session.id, sessionDateId, rows }, { expectedVersion: session.version })) {
    pending.value = {};
    await roster.refresh();
  }
}

async function sealRoster(session: Session) {
  if (await seal.run({ sessionId: session.id }, { expectedVersion: session.version })) await detail.refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="detail"
    :empty="{ icon: 'i-lucide-calendar-check', title: t('huvela.learning.screen.empty') }"
  >
    <template #default="{ data: session }">
      <section class="space-y-4">
        <h2>{{ session.title ?? t('huvela.learning.screen.discreet') }}</h2>
        <UBadge variant="subtle">
          {{ t(`huvela.learning.state.${session.state}`) }}
        </UBadge>
        <UFormField :label="t('huvela.learning.screen.meeting')">
          <USelect
            :model-value="day ?? session.plan.dates[0]?.id"
            :items="session.plan.dates.map((date) => ({ value: date.id, label: `${d(new Date(date.from), 'short')} · ${date.place}` }))"
            @update:model-value="day = $event"
          />
        </UFormField>
        <HuvelaRegion
          :query="roster"
          :empty="{ icon: 'i-lucide-users', title: t('huvela.learning.screen.empty') }"
        >
          <template #default="{ data: rows }">
            <template
              v-for="date in session.plan.dates.filter((entry) => entry.id === (day ?? session.plan.dates[0]?.id))"
              :key="date.id"
            >
              <p aria-live="polite">
                {{ t('huvela.learning.screen.present_count', { present: rows.filter((row) => state(row, date.id) === 'present').length, total: rows.length }) }}
              </p>
              <ul class="divide-y divide-default">
                <li
                  v-for="row in rows"
                  :key="row.relationshipId"
                  class="min-h-16 space-y-2 py-3"
                >
                  <p class="font-medium">
                    {{ row.name }}
                  </p>
                  <div
                    v-if="['open', 'closed', 'held'].includes(session.state)"
                    class="flex flex-wrap gap-2"
                    role="group"
                    :aria-label="row.name"
                  >
                    <UButton
                      v-for="choice in choices"
                      :key="choice"
                      class="min-h-12"
                      :aria-pressed="state(row, date.id) === choice"
                      :variant="state(row, date.id) === choice ? 'solid' : 'outline'"
                      @click="pending[row.relationshipId] = choice"
                    >
                      {{ t(`huvela.learning.state.${choice}`) }}
                    </UButton>
                  </div>
                  <p v-if="state(row, date.id) && (state(row, date.id) === 'partial' || ['sealed', 'cancelled'].includes(session.state))">
                    {{ t(`huvela.learning.state.${state(row, date.id)}`) }}
                  </p>
                </li>
              </ul>
              <UButton
                v-if="Object.keys(pending).length"
                @click="saveMarks(session, date.id)"
              >
                {{ t('huvela.learning.screen.save_roll_call') }}
              </UButton>
            </template>
          </template>
        </HuvelaRegion>
        <p
          v-if="save.message || seal.message"
          role="alert"
        >
          {{ save.message || seal.message }}
        </p>
        <UButton
          v-if="session.state === 'held'"
          :disabled="!!Object.keys(pending).length"
          @click="sealRoster(session)"
        >
          {{ t('huvela.learning.screen.seal') }}
        </UButton>
      </section>
    </template>
  </HuvelaRegion>
</template>
