<script setup lang="ts">
import { z } from 'zod';
import { useHuvelaCommand } from '../../../kernel/screens';

const props = defineProps<{ relationshipId: string; date: string; address: { id: string; label: string } | null }>();
const emit = defineEmits<{ saved: [] }>();
const { t } = useI18n();
const key = 'huvela.benefits.mine';
const open = ref(false);
const waiting = ref(false);
const form = useId();
const schema = z.object({ from: z.iso.date(), state: z.enum(['uses', 'waives']), days: z.array(z.number()),
  lines: z.array(z.object({ operator: z.string().trim().min(1).max(120), fare: z.string().regex(/^\d{1,6}(?:\.\d{1,4})?$/), trips: z.number().int().min(1).max(20) })),
}).refine(row => row.state === 'waives' || (!!props.address && row.days.length > 0 && row.lines.length > 0), { path: ['days'] });
const state = reactive<z.input<typeof schema>>({ from: props.date, state: 'waives', days: [], lines: [] });
const command = useHuvelaCommand<{
  relationshipId: string; from: string; state: 'uses' | 'waives'; addressId?: string;
  lines: typeof state.lines; presentialDays: number[];
}, { id: string; state: 'saved' | 'pending_signature' }>('POST', '/api/huvela/ui/benefits/me/transport');

async function submit() {
  const uses = state.state === 'uses';
  const result = await command.run({ relationshipId: props.relationshipId, state: state.state, from: state.from,
    ...(uses && props.address ? { addressId: props.address.id } : {}), lines: uses ? state.lines : [], presentialDays: uses ? [...state.days].sort() : [] });
  waiting.value = result?.state === 'pending_signature';
  if (result?.state === 'saved') {
    open.value = false;
    emit('saved');
  }
}
</script>

<template>
  <UButton
    class="min-h-16"
    :label="t(`${key}.declare_transport`)"
    @click="open = true"
  />
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${key}.declare_transport`)"
    :form-id="form"
    :submit-label="t(`${key}.submit_declaration`)"
    :loading="command.pending"
  >
    <UForm
      :id="form"
      :state="state"
      :schema="schema"
      class="space-y-4"
      @submit="submit"
    >
      <UFormField
        :label="t(`${key}.effective_date`)"
        name="from"
      >
        <UInput
          v-model="state.from"
          type="date"
        />
      </UFormField>
      <UFormField
        :label="t(`${key}.declare_transport`)"
        name="state"
      >
        <USelect
          v-model="state.state"
          :items="[{ value: 'waives', label: t(`${key}.waives`) }, { value: 'uses', label: t(`${key}.uses`), disabled: !address }]"
        />
      </UFormField>
      <p>{{ address?.label ?? t(`${key}.address_required`) }}</p>
      <template v-if="state.state === 'uses'">
        <UFormField
          :label="t(`${key}.onsite_days`)"
          name="days"
        >
          <USelect
            v-model="state.days"
            multiple
            :items="[1, 2, 3, 4, 5, 6, 7]"
          />
        </UFormField>
        <div
          v-for="(line, index) in state.lines"
          :key="index"
          class="space-y-2"
        >
          <UFormField
            :label="t(`${key}.operator`)"
            :name="`lines.${index}.operator`"
          >
            <UInput v-model="line.operator" />
          </UFormField>
          <UFormField
            :label="t(`${key}.fare`)"
            :name="`lines.${index}.fare`"
          >
            <UInput
              v-model="line.fare"
              inputmode="decimal"
            />
          </UFormField>
          <UFormField
            :label="t(`${key}.trips`)"
            :name="`lines.${index}.trips`"
          >
            <UInput
              v-model.number="line.trips"
              type="number"
              min="1"
              max="20"
            />
          </UFormField>
          <UButton
            variant="outline"
            :label="t(`${key}.remove_line`)"
            @click="state.lines.splice(index, 1)"
          />
        </div>
        <UButton
          variant="outline"
          :disabled="state.lines.length >= 20"
          :label="t(`${key}.add_line`)"
          @click="state.lines.push({ operator: '', fare: '', trips: 2 })"
        />
      </template>
      <ImansFormError :message="command.message" />
      <UAlert
        v-if="waiting"
        :description="t(`${key}.signature_pending`)"
      >
        <template #actions>
          <UButton
            to="/huvela/inbox"
            target="_blank"
            :label="t(`${key}.sign_inbox`)"
          />
        </template>
      </UAlert>
    </UForm>
  </ImansFormSlideover>
</template>
