<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { AudiencesForm, type StructureRow } from '../structures';

const { t } = useI18n();
const format = useTimeFormat();
const key = 'huvela.compensation.settings';
const label = (name: string) => t(`${key}.${name}`);
const modes = ['warn', 'require_exception_stage', 'block'] as const;
const defaultsSchema = z.object({ overBudget: z.enum(modes), minimum: z.number().int().min(5).max(1000), managerEntities: z.array(z.uuid()).max(500),
  letter: z.object({ title: z.string().max(160), introduction: z.string().max(1000), closing: z.string().max(1000) }) });
type Defaults = z.infer<typeof defaultsSchema>;
type DefaultsView = Defaults & { version: number; entities: { id: string; name: string }[] };
const defaults = useHuvelaQuery<DefaultsView>('/api/huvela/ui/compensation/defaults');
const saveDefaults = useHuvelaCommand<Defaults, unknown>('PUT', '/api/huvela/ui/compensation/defaults');
const defaultsOpen = ref(false);
const defaultsId = useId();
const defaultsDraft = ref<DefaultsView>();
const savedMinimum = ref(5);
function editDefaults(data: DefaultsView) {
  savedMinimum.value = data.minimum;
  defaultsDraft.value = { ...data, managerEntities: [...data.managerEntities], letter: { ...data.letter } };
  defaultsOpen.value = true;
}
async function submitDefaults() {
  if (!defaultsDraft.value) return;
  const { version, overBudget, minimum, managerEntities, letter } = defaultsDraft.value;
  if (minimum > savedMinimum.value && !await confirm({ title: label('minimumGroup'), description: label('raiseOnly') })) return;
  if (!await saveDefaults.run({ overBudget, minimum, managerEntities, letter }, { expectedVersion: version })) return;
  defaultsOpen.value = false;
  await defaults.refresh();
}
const decimal = z.string().regex(/^\d{1,15}(\.\d{1,6})?$/);
const schema = z.object({
  name: z.string().trim().min(1).max(160), from: z.iso.date(), rate: decimal, fixedMonthly: decimal,
  paymentsPerYear: z.number().int().min(12).max(24), reason: z.string().trim().max(1000),
});
type Form = z.infer<typeof schema>;
interface Entity {
  id: string;
  name: string;
  currency: string;
  assumption: (Omit<Form, 'reason'> & { currency: string }) | null;
}
type Structure = Pick<StructureRow, 'id' | 'name' | 'version' | 'audiences'>;

const query = useHuvelaQuery<Entity[]>('/api/huvela/ui/compensation/loading-settings', { isEmpty: rows => !rows.length });
const structures = useHuvelaQuery<Structure[]>('/api/huvela/ui/compensation/structures', { isEmpty: rows => !rows.length });
const audienceStructure = shallowRef<Structure>();
const audiencesOpen = ref(false);
const confirm = useImansConfirm();
const session = useImansSession();
const selected = shallowRef<Entity>();
const open = ref(false);
const formId = useId();
const state = reactive<Form>({ name: '', from: '', rate: '0', fixedMonthly: '0', paymentsPerYear: 12, reason: '' });
const command = useHuvelaCommand<Form & { legalEntityId: string; currency: string }, unknown>('POST', '/api/huvela/ui/compensation/loading-settings');
let requestKey = '';

function edit(entity: Entity) {
  selected.value = entity;
  const value = entity.assumption;
  Object.assign(state, { name: value?.name ?? '', from: '', rate: value?.rate ?? '0', fixedMonthly: value?.fixedMonthly ?? '0', paymentsPerYear: value?.paymentsPerYear ?? 12, reason: '' });
  requestKey = crypto.randomUUID();
  open.value = true;
}

async function submit() {
  const row = selected.value;
  if (!row || !await confirm({ title: t(`${key}.change`), description: t(`${key}.confirmLoading`, { date: state.from }) })) return;
  if (!await command.run({ ...state, legalEntityId: row.id, currency: row.assumption?.currency ?? row.currency }, { idempotencyKey: requestKey })) return;
  open.value = false;
  await query.refresh();
}

function editAudiences(row: Structure) {
  audienceStructure.value = row;
  audiencesOpen.value = true;
}
</script>

<template>
  <section class="mb-6">
    <ImansSectionHeader :title="label('defaults')" />
    <HuvelaRegion :query="defaults">
      <template #default="{ data }">
        <dl class="mb-3 grid gap-3 @3xl:grid-cols-2">
          <div>
            <dt>{{ label('overBudget') }}</dt><dd class="text-sm text-muted">
              {{ label(`mode_${data.overBudget}`) }}
            </dd>
          </div>
          <div>
            <dt>{{ label('minimumGroup') }}</dt><dd class="text-sm text-muted">
              {{ data.minimum }}
            </dd>
          </div>
          <div>
            <dt>{{ label('managerStarts') }}</dt><dd class="text-sm text-muted">
              {{ data.entities.filter(row => data.managerEntities.includes(row.id)).map(row => row.name).join(', ') || label('managerNone') }}
            </dd>
          </div>
          <div>
            <dt>{{ label('letterTemplate') }}</dt><dd class="text-sm text-muted">
              {{ data.letter.title || label('standardLetter') }}
            </dd>
          </div>
        </dl>
        <UButton
          size="sm"
          variant="outline"
          :label="label('editDefaults')"
          @click="editDefaults(data)"
        />
      </template>
    </HuvelaRegion>
  </section>
  <ImansFormSlideover
    v-model:open="defaultsOpen"
    :title="label('editDefaults')"
    :form-id="defaultsId"
    :loading="saveDefaults.pending"
  >
    <UForm
      v-if="defaultsDraft"
      :id="defaultsId"
      :schema="defaultsSchema"
      :state="defaultsDraft"
      class="space-y-4"
      @submit="submitDefaults"
    >
      <UFormField
        name="overBudget"
        :label="label('overBudget')"
        :description="label('budgetHelp')"
      >
        <USelect
          v-model="defaultsDraft.overBudget"
          :items="modes.map(value => ({ value, label: label(`mode_${value}`) }))"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="managerEntities"
        :label="label('managerStarts')"
        :description="label('managerHelp')"
      >
        <USelectMenu
          v-model="defaultsDraft.managerEntities"
          :items="defaultsDraft.entities.map(row => ({ value: row.id, label: row.name }))"
          value-key="value"
          multiple
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="minimum"
        :label="label('minimumGroup')"
        :description="label('raiseOnly')"
      >
        <UInputNumber
          v-model="defaultsDraft.minimum"
          :min="savedMinimum"
          :max="1000"
        />
      </UFormField>
      <fieldset class="space-y-3">
        <legend>{{ label('letterTemplate') }}</legend>
        <p class="text-sm text-muted">
          {{ label('letterHelp') }}
        </p>
        <UFormField
          name="letter.title"
          :label="label('letterTitle')"
        >
          <UInput
            v-model="defaultsDraft.letter.title"
            maxlength="160"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="letter.introduction"
          :label="label('letterIntroduction')"
        >
          <UTextarea
            v-model="defaultsDraft.letter.introduction"
            maxlength="1000"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="letter.closing"
          :label="label('letterClosing')"
        >
          <UTextarea
            v-model="defaultsDraft.letter.closing"
            maxlength="1000"
            class="w-full"
          />
        </UFormField>
      </fieldset>
      <ImansFormError :message="saveDefaults.message" />
    </UForm>
  </ImansFormSlideover>
  <section class="mb-6">
    <ImansSectionHeader :title="t(`${key}.loading`)" />
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-building-2', title: t(`${key}.noEntities`) }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="flex flex-wrap items-start justify-between gap-2 py-3"
          >
            <div>
              <p class="font-medium">
                {{ row.name }}
              </p>
              <p
                v-if="row.assumption"
                class="text-sm text-muted"
              >
                {{ row.assumption.name }} · {{ t(`${key}.summary`, { ...row.assumption, from: format.date(row.assumption.from), rate: Number(row.assumption.rate) * 100 }) }}
              </p>
              <p
                v-else
                class="text-sm text-muted"
              >
                {{ t(`${key}.unset`) }}
              </p>
            </div>
            <UButton
              size="sm"
              :label="t(`${key}.change`)"
              variant="outline"
              @click="edit(row)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
  <section>
    <ImansSectionHeader :title="t(`${key}.audiences`)" />
    <HuvelaRegion
      :query="structures"
      :empty="{ icon: 'i-lucide-wallet', title: t(`${key}.noStructures`) }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="flex flex-wrap items-start justify-between gap-2 py-3"
          >
            <div>
              <p class="font-medium">
                {{ row.name }}
              </p>
              <p class="text-sm text-muted">
                {{ row.audiences.map(value => t(`${key}.${value}`)).join(', ') }}
              </p>
            </div>
            <UButton
              v-if="session.can('huvela.pay_structures.manage')"
              size="sm"
              variant="outline"
              :label="t(`${key}.editAudiences`)"
              @click="editAudiences(row)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
  <AudiencesForm
    v-if="audienceStructure"
    :key="audienceStructure.id"
    v-model:open="audiencesOpen"
    :structure="audienceStructure"
    @saved="structures.refresh()"
  />
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${key}.change`)"
    :form-id="formId"
    :loading="command.pending"
  >
    <UForm
      :id="formId"
      :schema="schema"
      :state="state"
      class="space-y-4"
      @submit="submit"
    >
      <UFormField
        name="name"
        :label="t(`${key}.name`)"
        required
      >
        <UInput
          v-model="state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="from"
        :label="t(`${key}.from`)"
        required
      >
        <UInput
          v-model="state.from"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="rate"
        :label="t(`${key}.rate`)"
        :description="t(`${key}.rateHint`)"
        required
      >
        <UInput
          v-model="state.rate"
          inputmode="decimal"
        />
      </UFormField>
      <UFormField
        name="fixedMonthly"
        :label="t(`${key}.fixed`, { currency: selected?.assumption?.currency ?? selected?.currency })"
        required
      >
        <UInput
          v-model="state.fixedMonthly"
          inputmode="decimal"
        />
      </UFormField>
      <UFormField
        name="paymentsPerYear"
        :label="t(`${key}.payments`)"
        required
      >
        <UInputNumber
          v-model="state.paymentsPerYear"
          :min="12"
          :max="24"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t(`${key}.reason`)"
      >
        <UTextarea
          v-model="state.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="command.message" />
    </UForm>
  </ImansFormSlideover>
</template>
