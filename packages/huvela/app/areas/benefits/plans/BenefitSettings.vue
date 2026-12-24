<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { useStructureChoices } from '../../../kernel/structure';
import { AudienceGroups, CRITERION_KINDS, criterionComplete, toCriterion, toDraft, useCriterionOptions, type Criterion, type DraftCriterion } from '../../../kernel/audience';

const kinds = ['transport', 'meal', 'food', 'health', 'dental', 'life_insurance', 'private_pension', 'childcare', 'wellbeing', 'education', 'other'] as const;
const deliveries = ['card', 'provider', 'reimbursement', 'in_kind'] as const;
const sources = ['law', 'collective_clause', 'policy', 'contract'] as const;
const modes = ['self_service', 'hr_only', 'automatic', 'offer_required'] as const;
const counts = ['planned_working_days', 'planned_presential_days', 'calendar_days', 'fixed_monthly', 'manual'] as const;
type Option = { code: string; name: string; employer: string; employee: string; parameter?: string; requiresApproval?: boolean };
interface Terms {
  currency: string;
  options: Option[];
  predicateGroups?: Criterion[][];
  providerId?: string;
  contractReference?: string;
  waitingDays?: number;
  exclusions?: string[];
  contributionElement?: string;
}

interface Plan {
  id: string;
  name: string;
  version: number;
  versions: {
    id: string;
    legalEntityId: string;
    source: typeof sources[number];
    mode: typeof modes[number];
    counting: typeof counts[number];
    terms: Terms;
    entityName: string | null;
    from: string;
    until: string | null;
    publishedUntil: string | null;
    waitingDays: number;
    predicateGroups: { kind: string; values?: string[] }[][];
    providerName: string | null;
    hasProvider: boolean;
    contractReference: string | null;
    options: { code: string; name: string }[];
  }[];
}

const { t, locale } = useI18n();
const key = 'huvela.benefits.settings';
const label = (name: string) => t(`${key}.${name}`);
const items = <T extends string>(values: readonly T[]) => values.map(value => ({ value, label: label(value) }));
const query = useHuvelaQuery<Plan[]>('/api/huvela/ui/benefits/settings', { isEmpty: plans => plans.length === 0 });
const providers = useHuvelaQuery<{ id: string; name: string }[]>('/api/huvela/ui/benefits/settings/providers');
const structure = useStructureChoices();
const entities = computed(() => structure.data?.legalEntities.map(row => ({ label: row.name, value: row.id })) ?? []);
const criterionOptions = useCriterionOptions();
const noProvider = 'none';
const providerOptions = computed(() => [
  { label: label('noProvider'), value: noProvider },
  ...providers.data?.map(row => ({ label: row.name, value: row.id })) ?? [],
]);
const confirm = useImansConfirm();
const open = ref(false);
const creating = ref(false);
const selected = shallowRef<Plan>();
const formId = useId();
const schema = z.object({ name: z.string().trim().min(1).max(160), kind: z.enum(kinds), delivery: z.enum(deliveries), regulatoryProfile: z.string().max(80) });
const state = reactive<z.infer<typeof schema>>({ name: '', kind: 'meal', delivery: 'card', regulatoryProfile: '' });
const command = useHuvelaCommand<{ name: string }, unknown>('PATCH', () => `/api/huvela/ui/benefits/settings/${selected.value?.id}`);
const create = useHuvelaCommand<typeof state, unknown>('POST', '/api/huvela/ui/benefits/settings');
const publicationOpen = ref(false);
const publicationId = useId();
const previous = shallowRef<Plan['versions'][number]>();
const replacing = computed(() => previous.value && previous.value.until === previous.value.publishedUntil);
const amount = z.string().regex(/^\d{1,12}(?:\.\d{1,6})?$/);
const publicationSchema = z.object({
  legalEntityId: z.uuid(), from: z.iso.date(), until: z.union([z.literal(''), z.iso.date()]), source: z.enum(sources), mode: z.enum(modes), counting: z.enum(counts),
  currency: z.string().regex(/^[A-Z]{3}$/), providerId: z.string(), contractReference: z.string().max(160), waitingDays: z.number().int().min(0).max(3660),
  options: z.array(z.object({ code: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), name: z.string().trim().min(1).max(160), employer: amount, employee: amount })).min(1).max(40),
  predicateGroups: z.array(z.array(z.object({ kind: z.enum(CRITERION_KINDS), values: z.array(z.string()), descendants: z.boolean() })).min(1).max(40)).max(20),
}).refine(value => !value.until || value.from < value.until, { path: ['until'], message: label('invalidUntil') });
const emptyOption = (): Option => ({ code: '', name: '', employer: '0', employee: '0' });
type VersionForm = Omit<z.infer<typeof publicationSchema>, 'options' | 'predicateGroups'> & { options: Option[]; predicateGroups: DraftCriterion[][] };
const publication = reactive<VersionForm>({ legalEntityId: '', from: '', until: '', source: 'policy', mode: 'hr_only', counting: 'fixed_monthly', currency: '', providerId: noProvider, contractReference: '', waitingDays: 0, options: [emptyOption()], predicateGroups: [] });
const incomplete = computed(() => publication.predicateGroups.some(group => !group.every(criterionComplete)));
const unrestricted = ref(true);
const publish = useHuvelaCommand<unknown, unknown>('POST', '/api/huvela/ui/benefits/settings/versions');
let requestId = '';
const dateOf = (date: string) => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

function edit(plan?: Plan) {
  selected.value = plan;
  creating.value = !plan;
  Object.assign(state, { name: plan?.name ?? '', kind: 'meal', delivery: 'card', regulatoryProfile: '' });
  requestId = crypto.randomUUID();
  open.value = true;
}

async function submit() {
  const saved = selected.value
    ? await command.run({ name: state.name }, { expectedVersion: selected.value.version })
    : await create.run(state, { idempotencyKey: requestId });
  if (!saved) return;
  open.value = false;
  await query.refresh();
}

function beginPublication(plan: Plan, version?: Plan['versions'][number]) {
  selected.value = plan;
  previous.value = version;
  const terms = version?.terms;
  unrestricted.value = terms?.predicateGroups?.length !== 0;
  Object.assign(publication, {
    legalEntityId: version?.legalEntityId ?? entities.value[0]?.value ?? '', from: '', until: version?.publishedUntil ?? '', source: version?.source ?? 'policy', mode: version?.mode ?? 'hr_only', counting: version?.counting ?? 'fixed_monthly',
    currency: terms?.currency ?? '', providerId: terms?.providerId ?? noProvider, contractReference: terms?.contractReference ?? '', waitingDays: terms?.waitingDays ?? 0,
    options: terms?.options.map(option => ({ ...option })) ?? [emptyOption()], predicateGroups: terms?.predicateGroups?.some(group => !group.length) ? [] : terms?.predicateGroups?.map(group => group.map(toDraft)) ?? [],
  });
  requestId = crypto.randomUUID();
  publicationOpen.value = true;
}

async function submitPublication() {
  if (!selected.value || incomplete.value || !await confirm({ title: label('publish'), confirmLabel: label('publish'), description: t(`${key}.${replacing.value ? 'confirmReplacement' : 'confirmPublication'}`, { date: dateOf(publication.from) }) })) return;
  const { until, providerId, contractReference, predicateGroups, ...fields } = publication;
  const saved = await publish.run({
    ...previous.value?.terms, ...fields, planId: selected.value.id, replacesId: replacing.value ? previous.value?.id : undefined,
    until: until || undefined, providerId: providerId === noProvider ? undefined : providerId, contractReference: contractReference || undefined,
    predicateGroups: predicateGroups.length ? predicateGroups.map(group => group.map(toCriterion)) : unrestricted.value ? undefined : [],
  }, { idempotencyKey: requestId });
  if (!saved) return;
  publicationOpen.value = false;
  await query.refresh();
}
</script>

<template>
  <ImansSectionHeader :title="label('plans')">
    <template #actions>
      <UButton
        size="sm"
        :label="label('create')"
        @click="edit()"
      />
    </template>
  </ImansSectionHeader>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-gift', title: t(`${key}.empty`), description: t(`${key}.emptyDescription`) }"
  >
    <template #default="{ data: plans }">
      <div class="space-y-4">
        <UCard
          v-for="plan in plans"
          :key="plan.id"
        >
          <ImansSectionHeader :title="plan.name">
            <template #actions>
              <UButton
                size="sm"
                color="neutral"
                variant="outline"
                :label="t(`${key}.rename`)"
                @click="edit(plan)"
              />
              <UButton
                size="sm"
                :label="label('publish')"
                :disabled="!entities.length"
                @click="beginPublication(plan)"
              />
            </template>
          </ImansSectionHeader>
          <p
            v-if="!plan.versions.length"
            class="text-sm text-muted"
          >
            {{ t(`${key}.noVersions`) }}
          </p>
          <div
            v-for="version in plan.versions"
            :key="version.id"
            class="border-t border-default py-3 text-sm"
          >
            <p class="font-medium">
              {{ version.entityName }} · {{ t(`${key}.effective`, { date: dateOf(version.from) }) }}
            </p>
            <p
              v-if="version.until"
              class="text-muted"
            >
              {{ t(`${key}.ends`, { date: dateOf(version.until) }) }}
            </p>
            <dl class="mt-2 grid gap-3 @3xl:grid-cols-3">
              <div>
                <dt class="font-medium">
                  {{ t(`${key}.options`) }}
                </dt>
                <dd>{{ version.options.map(option => option.name).join(', ') }}</dd>
              </div>
              <div>
                <dt class="font-medium">
                  {{ t(`${key}.eligibility`) }}
                </dt>
                <dd>{{ t(`${key}.waiting`, { count: version.waitingDays }) }}</dd>
                <dd>{{ t(`${key}.groups`, { count: version.predicateGroups.length }) }}</dd>
              </div>
              <div>
                <dt class="font-medium">
                  {{ t(`${key}.provider`) }}
                </dt>
                <dd>{{ version.providerName ?? t(`${key}.${version.hasProvider ? 'unknownProvider' : 'noProvider'}`) }}</dd>
                <dd v-if="version.contractReference">
                  {{ version.contractReference }}
                </dd>
              </div>
            </dl>
            <UButton
              v-if="!plan.versions.some(later => later.legalEntityId === version.legalEntityId && later.from > version.from)"
              class="mt-2"
              size="sm"
              variant="outline"
              :label="label('revise')"
              @click="beginPublication(plan, version)"
            />
          </div>
        </UCard>
      </div>
    </template>
  </HuvelaRegion>
  <ImansFormSlideover
    v-model:open="open"
    :title="label(creating ? 'create' : 'rename')"
    :form-id="formId"
    :loading="command.pending || create.pending"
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
      <template v-if="creating">
        <UFormField
          name="kind"
          :label="label('kind')"
        >
          <USelect
            v-model="state.kind"
            class="w-full"
            :items="items(kinds)"
          />
        </UFormField>
        <UFormField
          name="delivery"
          :label="label('delivery')"
        >
          <USelect
            v-model="state.delivery"
            class="w-full"
            :items="items(deliveries)"
          />
        </UFormField>
        <UFormField
          name="regulatoryProfile"
          :label="label('regulatoryProfile')"
        >
          <UInput
            v-model="state.regulatoryProfile"
            class="w-full"
          />
        </UFormField>
      </template>
      <ImansFormError :message="creating ? create.message : command.message" />
    </UForm>
  </ImansFormSlideover>
  <ImansFormSlideover
    v-model:open="publicationOpen"
    :title="label(previous ? 'revise' : 'publish')"
    :form-id="publicationId"
    :loading="publish.pending"
    :submit-label="label('publish')"
  >
    <UForm
      :id="publicationId"
      :schema="publicationSchema"
      :state="publication"
      class="space-y-4"
      @submit="submitPublication"
    >
      <UFormField
        name="legalEntityId"
        :label="label('entity')"
        required
      >
        <USelect
          v-model="publication.legalEntityId"
          :items="entities"
          :disabled="!!previous"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="from"
        :label="label('from')"
        required
      >
        <UInput
          v-model="publication.from"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="!replacing"
        name="until"
        :label="label('until')"
      >
        <UInput
          v-model="publication.until"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="source"
        :label="label('source')"
      >
        <USelect
          v-model="publication.source"
          :items="items(sources)"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="mode"
        :label="label('mode')"
      >
        <USelect
          v-model="publication.mode"
          :items="items(modes)"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="counting"
        :label="label('counting')"
      >
        <USelect
          v-model="publication.counting"
          :items="items(counts)"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="currency"
        :label="label('currency')"
        required
      >
        <UInput
          v-model="publication.currency"
          maxlength="3"
        />
      </UFormField>
      <HuvelaRegion :query="providers">
        <template #default>
          <UFormField
            name="providerId"
            :label="label('provider')"
          >
            <USelect
              v-model="publication.providerId"
              :items="providerOptions"
              class="w-full"
            />
          </UFormField>
        </template>
      </HuvelaRegion>
      <UFormField
        name="contractReference"
        :label="label('contract')"
      >
        <UInput
          v-model="publication.contractReference"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="waitingDays"
        :label="label('waitingDays')"
      >
        <UInputNumber
          v-model="publication.waitingDays"
          :min="0"
          :max="3660"
        />
      </UFormField>
      <fieldset class="space-y-3">
        <legend class="font-medium">
          {{ label('options') }}
        </legend>
        <div
          v-for="(option, index) in publication.options"
          :key="index"
          class="space-y-2 border-t border-default py-2"
        >
          <UFormField
            :name="`options.${index}.code`"
            :label="label('code')"
          >
            <UInput v-model="option.code" />
          </UFormField>
          <UFormField
            :name="`options.${index}.name`"
            :label="label('name')"
          >
            <UInput v-model="option.name" />
          </UFormField>
          <UFormField
            :name="`options.${index}.employer`"
            :label="label('employer')"
          >
            <UInput
              v-model="option.employer"
              inputmode="decimal"
            />
          </UFormField>
          <UFormField
            :name="`options.${index}.employee`"
            :label="label('employeeCost')"
          >
            <UInput
              v-model="option.employee"
              inputmode="decimal"
            />
          </UFormField>
          <UFormField
            v-if="publication.source === 'collective_clause'"
            :label="label('parameter')"
          >
            <USelect
              v-model="option.parameter"
              :items="items(['meal_daily_value', 'food_monthly_value', 'childcare_cap'])"
            />
          </UFormField>
          <UButton
            v-if="publication.options.length > 1"
            size="sm"
            variant="ghost"
            :label="label('remove')"
            @click="publication.options.splice(index, 1)"
          />
        </div>
        <UButton
          size="sm"
          variant="outline"
          :disabled="publication.options.length >= 40"
          :label="label('addOption')"
          @click="publication.options.push(emptyOption())"
        />
      </fieldset>
      <fieldset class="space-y-3">
        <legend class="font-medium">
          {{ label('eligibility') }}
        </legend>
        <p class="text-sm text-muted">
          {{ label('eligibilityHelp') }}
        </p>
        <AudienceGroups
          v-model="publication.predicateGroups"
          mode="include"
          :options="criterionOptions"
          :max-groups="20"
          :max-criteria="40"
          remove-empty-groups
        />
        <USwitch
          v-if="!publication.predicateGroups.length"
          v-model="unrestricted"
          :label="label('unrestrictedEligibility')"
        />
        <ImansFormError
          v-if="incomplete"
          :message="label('incompleteCriterion')"
        />
      </fieldset>
      <ImansFormError :message="publish.message" />
    </UForm>
  </ImansFormSlideover>
</template>
