<script setup lang="ts">
import { computed, ref } from 'vue';
import { useEvaluationManagement } from './queries';

const props = defineProps<{ candidacyId: string; team: readonly { personId: string; name: string | null }[]; actions: readonly string[] }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const key = 'huvela.recruiting.evaluation';
const { request, schedule } = useEvaluationManagement();
const form = ref<'schedule' | 'request' | null>(null);
const selected = ref<string[]>([]);
const team = computed(() => props.team.map(member => ({ value: member.personId, label: member.name ?? '—' })));
const mode = ref<'phone' | 'video' | 'on_site'>('phone');
const modes = computed(() => (['phone', 'video', 'on_site'] as const).map(value => ({ value, label: t(`${key}.modes.${value}`) })));
const startsAt = ref('');
const timeZone = ref(Intl.DateTimeFormat().resolvedOptions().timeZone);
const duration = ref(45);
const place = ref('');
const link = ref('');
const dueOn = ref('');
const availability = ref('');

function open(next: typeof form.value) {
  selected.value = [];
  form.value = next;
}

async function save() {
  if (form.value === 'request') {
    if (!await request.run({ candidacyId: props.candidacyId, evaluatorPersonIds: selected.value, dueOn: dueOn.value || null })) return;
  }
  else {
    const result = await schedule.run({ candidacyId: props.candidacyId, startsAt: startsAt.value, timeZone: timeZone.value, mode: mode.value, durationMinutes: duration.value, place: place.value, link: link.value, interviewerPersonIds: selected.value });
    if (!result) return;
    availability.value = result.unavailable.length ? t(`${key}.unavailable`) : result.availabilityUnknown ? t(`${key}.unknownAvailability`) : '';
  }
  form.value = null;
  emit('changed');
}
</script>

<template>
  <div class="flex flex-wrap gap-2">
    <UButton
      v-if="actions.includes('schedule')"
      variant="outline"
      :label="t(`${key}.schedule`)"
      @click="open('schedule')"
    />
    <UButton
      v-if="actions.includes('request_scorecards')"
      variant="outline"
      :label="t(`${key}.request`)"
      @click="open('request')"
    />
  </div>
  <p
    v-if="availability"
    role="status"
  >
    {{ availability }}
  </p>
  <form
    v-if="form"
    class="flex flex-col gap-3"
    @submit.prevent="save"
  >
    <UFormField
      :label="t(`${key}.interviewers`)"
      required
    >
      <USelect
        v-model="selected"
        :items="team"
        multiple
      />
    </UFormField>
    <template v-if="form === 'schedule'">
      <UFormField
        :label="t(`${key}.startsAt`)"
        :description="t(`${key}.startsAtHint`)"
        required
      >
        <UInput
          v-model="startsAt"
          placeholder="2026-12-01T14:00:00-04:00"
          required
        />
      </UFormField>
      <UFormField
        :label="t(`${key}.timeZone`)"
        required
      >
        <UInput
          v-model="timeZone"
          required
        />
      </UFormField>
      <UFormField
        :label="t(`${key}.minutes`)"
        required
      >
        <UInput
          v-model.number="duration"
          type="number"
          required
        />
      </UFormField>
      <UFormField :label="t(`${key}.mode`)">
        <USelect
          v-model="mode"
          :items="modes"
        />
      </UFormField>
      <UFormField
        v-if="mode === 'video'"
        :label="t(`${key}.link`)"
        required
      >
        <UInput
          v-model="link"
          type="url"
          required
        />
      </UFormField>
      <UFormField
        v-else
        :label="t(`${key}.place`)"
        :required="mode === 'on_site'"
      >
        <UInput
          v-model="place"
          :required="mode === 'on_site'"
        />
      </UFormField>
    </template>
    <template v-else>
      <UFormField :label="t(`${key}.dueOn`)">
        <UInput
          v-model="dueOn"
          type="date"
        />
      </UFormField>
    </template>
    <ImansFormError :message="form === 'schedule' ? schedule.message : request.message" />
    <UButton
      type="submit"
      :loading="schedule.pending || request.pending"
      :disabled="selected.length === 0"
      :label="t(`${key}.${form}`)"
    />
  </form>
</template>
