<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import { useExternalParties } from '../../people';
import type { ExamWorklistRow } from './worklist';

const props = defineProps<{ row: ExamWorklistRow | undefined }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ saved: [] }>();
const { t } = useI18n();
const session = useImansSession();
const key = 'huvela.occupational_health.exam_action';
const text = z.string().trim().min(1).max(200);
const validAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('schedule'), date: z.iso.date(), time: z.iso.time({ precision: -1 }), place: text, state: z.enum(['scheduled', 'no_show', 'cancelled']) }),
  z.object({ action: z.literal('performed'), date: z.iso.date(), procedures: z.array(z.object({ code: text, performedOn: z.iso.date() })).max(50) }),
  z.object({ action: z.literal('exempt') }),
  z.object({ action: z.literal('referral'), clinicId: z.uuid(), workerName: text }),
]);
const schema = z.object({ action: z.string(), date: z.string(), time: z.string(), place: z.string(), state: z.string(), clinicId: z.string(), workerName: z.string(), procedures: z.array(z.object({ code: z.string(), performedOn: z.string() })) })
  .superRefine((value, ctx) => {
    const result = validAction.safeParse(value);
    if (!result.success) {
      for (const issue of result.error.issues) ctx.addIssue({ code: 'custom', path: issue.path.length ? issue.path : ['action'], message: issue.message });
    }
  });
const options = (values: string[]) => values.map(value => ({ value, label: t(`${key}.${value}`) }));
const state = reactive({ action: '', date: '', time: '', place: '', state: 'scheduled', clinicId: '', workerName: '', procedures: [] as { code: string; performedOn: string }[] });
const clinics = session.can('huvela.people.manage') ? useExternalParties({ role: 'occupational_clinic', text: '', includeArchived: false }) : undefined;
const actions = computed(() => options(['schedule', 'performed', ...(props.row?.purpose === 'termination' ? ['exempt'] : []), ...(clinics && !props.row?.referred ? ['referral'] : [])]));
const command = useHuvelaCommand<Record<string, unknown>, { id: string }>('PATCH', '/api/huvela/ui/occupational-health/exams');
watch(open, (value) => {
  if (value) Object.assign(state, { action: '', date: '', time: '', place: '', state: 'scheduled', clinicId: '', workerName: props.row?.name ?? '', procedures: [] });
});
async function submit() {
  if (!props.row?.version) return;
  const args = { examId: props.row.id, version: props.row.version, action: state.action };
  const input = state.action === 'schedule'
    ? { ...args, at: `${state.date}T${state.time}:00Z`, place: state.place, state: state.state }
    : state.action === 'performed'
      ? { ...args, performedOn: state.date, procedures: state.procedures }
      : state.action === 'referral' ? { ...args, clinicId: state.clinicId, workerName: state.workerName } : args;
  if (!await command.run(input)) return;
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${key}.title`)"
    form-id="exam-worklist-action"
    :loading="command.pending"
  >
    <template #intro>
      {{ row?.name }}
    </template>
    <UForm
      id="exam-worklist-action"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="submit"
    >
      <UFormField
        name="action"
        :label="t(`${key}.action`)"
        required
      >
        <USelect
          v-model="state.action"
          class="w-full"
          :items="actions"
        />
      </UFormField>
      <UFormField
        v-if="state.action === 'schedule' || state.action === 'performed'"
        name="date"
        :label="t(`${key}.date`)"
        required
      >
        <UInput
          v-model="state.date"
          type="date"
        />
      </UFormField>
      <template v-if="state.action === 'schedule'">
        <UFormField
          name="time"
          :label="t(`${key}.time`)"
          required
        >
          <UInput
            v-model="state.time"
            type="time"
          />
        </UFormField>
        <UFormField
          name="place"
          :label="t(`${key}.place`)"
          required
        >
          <UInput
            v-model="state.place"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="state"
          :label="t(`${key}.outcome`)"
          required
        >
          <USelect
            v-model="state.state"
            class="w-full"
            :items="options(['scheduled', 'no_show', 'cancelled'])"
          />
        </UFormField>
      </template>
      <template v-if="state.action === 'performed'">
        <div
          v-for="(procedure, index) in state.procedures"
          :key="index"
          class="flex flex-col gap-3"
        >
          <UFormField
            :name="`procedures.${index}.code`"
            :label="t(`${key}.procedure`)"
            required
          >
            <UInput
              v-model="procedure.code"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :name="`procedures.${index}.performedOn`"
            :label="t(`${key}.date`)"
            required
          >
            <UInput
              v-model="procedure.performedOn"
              type="date"
            />
          </UFormField>
          <UButton
            variant="ghost"
            :label="t(`${key}.remove_procedure`)"
            @click="state.procedures.splice(index, 1)"
          />
        </div>
        <UButton
          v-if="state.procedures.length < 50"
          variant="outline"
          :label="t(`${key}.add_procedure`)"
          @click="state.procedures.push({ code: '', performedOn: state.date })"
        />
      </template>
      <p v-if="state.action === 'exempt'">
        {{ t(`${key}.exemption_help`) }}
      </p>
      <template v-if="state.action === 'referral' && clinics">
        <UFormField
          name="workerName"
          :label="t('huvela.occupational_health.worklist.name')"
          required
        >
          <UInput v-model="state.workerName" />
        </UFormField>
        <HuvelaRegion
          :query="clinics"
          :empty="{ icon: 'i-lucide-stethoscope', title: t(`${key}.no_clinics`) }"
        >
          <template #default="{ data }">
            <UFormField
              name="clinicId"
              :label="t(`${key}.clinic`)"
              required
            >
              <USelect
                v-model="state.clinicId"
                :items="data.parties.map(party => ({ value: party.id, label: party.name }))"
                class="w-full"
              />
            </UFormField>
          </template>
        </HuvelaRegion>
      </template>
      <ImansFormError :message="command.message" />
    </UForm>
  </ImansFormSlideover>
</template>
