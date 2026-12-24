<script setup lang="ts">
import { useTimeFormat } from '../../../kernel/time';
import { useAccess } from '../../../kernel/access';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ view: 'overview' | 'plans' | 'plan' | 'pools' | 'reviews' | 'person' | 'proposals' | 'intake'; recordId?: string }>();
const { t } = useI18n();
const format = useTimeFormat();
const k = 'huvela.succession';
const path = '/api/huvela/ui/succession';
const access = useAccess();
const canManage = computed(() => access.mayUse('huvela.succession.manage') && access.mayUse('huvela.talent.manage'));
interface Row { id: string; version: number; state: string }
interface NamedPlan { id: string; title: string; unit: string }
interface Nominee { id: string | null; name: string | null; version?: number; readiness: string; readinessRetired: boolean; state: string; proposedByViewer?: boolean }
interface Plan extends Row, NamedPlan { rationale: string; incumbents: { name: string | null }[]; successors: Nominee[]; stale: boolean; successorsWanted: number }
interface Pool extends Row { name: string; purpose: string; members: (Row & { name: string | null })[] }
interface Review extends Row { date: string; discussedCount: number }
interface Person { displayName: string | null; placements: { relationshipId: string; label: string; placedOn: string; stale: boolean }[]; exitRisks: { id: string; level: string; note: string; reviewBy: string; stale: boolean }[] }
interface Proposal extends Row { kind: string }
interface Intake { id: string; version: number; submission: { kind: string; input: { rationale?: string; justification?: string; note?: string; poolName?: string } } }
interface Overview { noConfirmed: NamedPlan[]; nobodyReady: NamedPlan[]; singleSuccessor: NamedPlan[]; pastReview: NamedPlan[] }
type Data = Overview | Plan[] | Plan | Pool[] | Review[] | Person | Proposal[] | Intake[] | null;

const query = useHuvelaQuery<Data>(props.view === 'proposals' ? `${path}/proposals` : `${path}/planner`, {
  query: () => props.view === 'proposals'
    ? {}
    : { view: props.view,
        ...(props.view === 'plan' ? { planId: props.recordId } : {}), ...(props.view === 'person' ? { personId: props.recordId } : {}) },
  isEmpty: value => value === null || (Array.isArray(value) && !value.length),
});
const command = useHuvelaCommand<{ action: string; input: Record<string, unknown> }, unknown>('POST', props.view === 'proposals' ? `${path}/proposals` : `${path}/manage`);
const disclose = useHuvelaCommand<{ mode: 'export' | 'print'; reason: string; planId?: string }, Plan[]>('POST', `${path}/disclose`);
const lists = ['noConfirmed', 'nobodyReady', 'singleSuccessor', 'pastReview'] as const;
const benchRows = (value: Data) => (props.view === 'plan' ? [value] : value) as Plan[];
const categories = {
  declare: ['post', 'unitId', 'jobId', 'positionId', 'criteria', 'rationale'],
  nominate: ['relationshipId', 'readiness', 'justification'],
  successor: ['post', 'unitId', 'jobId', 'positionId', 'relationshipId', 'readiness', 'justification'],
  exitRisk: ['relationshipId', 'level', 'impact', 'reasons', 'note'],
  membership: ['relationshipId', 'justification'],
  proposeMembership: ['relationshipId', 'unitId', 'poolName', 'justification'],
  pool: ['name', 'unitId', 'ownerRelationshipId', 'purpose', 'reviewBy'],
  review: ['unitId', 'date'],
  export: ['reason'],
  print: ['reason'],
  acceptProposal: ['planId', 'poolId'],
} as const;
type Form = keyof typeof categories;
const form = ref<Form | null>(null);
const formId = useId();
const fields = ref<Record<string, string>>({});
const target = ref<string>();
const formKey = ref('');
const proposal = ref<Intake>();
function acceptProposal(row: Intake) {
  proposal.value = row;
  open('acceptProposal');
}
const formFields = computed(() => (form.value ? categories[form.value] : []).filter(field =>
  field === 'planId'
    ? proposal.value?.submission.kind === 'successor'
    : field === 'poolId'
      ? proposal.value?.submission.kind === 'membership'
      : field === 'positionId' ? fields.value.post === 'position' : (field === 'unitId' || field === 'jobId') && fields.value.post === 'position' ? false : true));
const actions = computed<Form[]>(() => {
  if (props.view === 'proposals') return ['declare', 'successor', 'exitRisk', 'proposeMembership'];
  if (props.view === 'plans' || props.view === 'plan') {
    const items: Form[] = access.mayUse('huvela.succession.export') ? ['export', 'print'] : [];
    if (props.view === 'plans' && canManage.value) items.unshift('declare');
    return items;
  }
  if (!canManage.value) return [];
  if (props.view === 'pools') return ['pool'];
  if (props.view === 'reviews') return ['review'];
  if (props.view === 'person') return ['exitRisk'];
  return [];
});
const choices: Record<string, string[]> = { post: ['job_in_unit', 'position'], readiness: ['ready_now', 'ready_1_2_years', 'ready_3_plus_years'],
  level: ['low', 'medium', 'high'], impact: ['low', 'medium', 'high'] };
function open(action: Form, id?: string) {
  target.value = id;
  fields.value = { post: 'job_in_unit', readiness: 'ready_now', level: 'medium', impact: 'medium', criteria: 'impact', reasons: 'growth' };
  formKey.value = crypto.randomUUID();
  form.value = action;
}
const codes = (value?: string) => (value ?? '').split(',').map(part => part.trim()).filter(Boolean);
function deliver(rows: Plan[], mode: 'export' | 'print') {
  if (mode === 'export') {
    const url = URL.createObjectURL(new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'succession-plans.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    return;
  }
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.title = t(`${k}.intake.print`);
  document.body.append(frame);
  const win = frame.contentWindow;
  if (!win) {
    frame.remove();
    return;
  }
  win.document.title = t(`${k}.nav.plans`);
  for (const row of rows) {
    const heading = win.document.createElement('h2');
    heading.textContent = `${row.title} · ${row.unit}`;
    const body = win.document.createElement('p');
    body.textContent = row.rationale;
    const bench = win.document.createElement('p');
    bench.textContent = row.successors.map(person => `${person.name ?? t(`${k}.hidden`)} · ${t(`${k}.states.${person.state}`)}`).join(', ');
    win.document.body.append(heading, body, bench);
  }
  win.addEventListener('afterprint', () => frame.remove(), { once: true });
  win.print();
}
async function submit() {
  if (!form.value) return;
  const f = fields.value;
  if (form.value === 'export' || form.value === 'print') {
    const mode = form.value;
    const rows = await disclose.run({ mode, reason: f.reason ?? '', planId: props.view === 'plan' ? props.recordId : undefined });
    if (rows) {
      deliver(rows, mode);
      form.value = null;
    }
    return;
  }
  const post = f.post === 'position' ? { kind: 'position', positionId: f.positionId } : { kind: 'job_in_unit', jobId: f.jobId, unitId: f.unitId };
  let action: string = form.value;
  let input: Record<string, unknown>;
  switch (form.value) {
    case 'declare':
      input = { post, criteria: codes(f.criteria), rationale: f.rationale };
      break;
    case 'successor':
      action = 'nominate';
      input = { post, readiness: f.readiness, justification: f.justification, relationshipId: f.relationshipId };
      break;
    case 'nominate':
      input = { planId: target.value, readiness: f.readiness, justification: f.justification, relationshipId: f.relationshipId };
      break;
    case 'exitRisk':
      input = { relationshipId: f.relationshipId, level: f.level, impact: f.impact, reasons: codes(f.reasons), note: f.note };
      break;
    case 'proposeMembership':
      action = 'membership';
      input = { unitId: f.unitId, poolName: f.poolName, relationshipId: f.relationshipId, justification: f.justification };
      break;
    case 'membership':
      input = { poolId: target.value, relationshipId: f.relationshipId, justification: f.justification };
      break;
    case 'pool':
      input = { unitId: f.unitId, name: f.name, purpose: f.purpose, ownerRelationshipId: f.ownerRelationshipId, reviewBy: f.reviewBy };
      break;
    case 'review':
      input = { unitIds: [f.unitId], date: f.date };
      break;
    case 'acceptProposal':
      if (!proposal.value) return;
      await transition('resolveProposal', { proposalId: proposal.value.id, decision: 'accept', planId: f.planId, poolId: f.poolId }, proposal.value.version, true);
      return;
  }
  if (await command.run({ action, input }, { idempotencyKey: formKey.value })) {
    form.value = null;
    await query.refresh();
  }
}
async function transition(action: string, input: Record<string, unknown>, expectedVersion?: number, closeForm = false) {
  if (await command.run({ action, input }, { expectedVersion })) {
    if (closeForm) form.value = null;
    await query.refresh();
  }
}
</script>

<template>
  <div class="space-y-4">
    <div
      v-if="actions.length"
      class="flex flex-wrap gap-2"
    >
      <UButton
        v-for="action in actions"
        :key="action"
        :label="t(`${k}.${['export', 'print'].includes(action) ? 'intake' : 'actions'}.${action}`)"
        @click="open(action)"
      />
    </div>
    <ImansFormError
      v-if="command.message && !form"
      :message="command.message"
    />
    <ImansFormSlideover
      :open="!!form"
      :title="form ? t(`${k}.${['export', 'print', 'acceptProposal'].includes(form) ? 'intake' : 'actions'}.${form}`) : ''"
      :loading="command.pending || disclose.pending"
      :form-id="formId"
      :submit-label="t(`${k}.submit`)"
      @update:open="(value) => { if (!value) form = null; }"
    >
      <UForm
        :id="formId"
        :state="fields"
        class="space-y-3"
        @submit="submit"
      >
        <p>{{ t(`${k}.notice`) }}</p>
        <ImansFormError
          v-if="(form === 'export' || form === 'print') ? disclose.message : command.message"
          :message="(form === 'export' || form === 'print') ? disclose.message : command.message"
        />
        <UFormField
          v-for="field in formFields"
          :key="field"
          :label="t(`${k}.${['reason', 'planId', 'poolId'].includes(field) ? 'intake' : 'fields'}.${field}`)"
          :name="field"
          required
        >
          <USelect
            v-if="choices[field]"
            v-model="fields[field]"
            :items="choices[field]?.map((value) => ({ value, label: t(`${k}.catalog.${value}`) }))"
            class="w-full"
          />
          <UTextarea
            v-else-if="['rationale', 'justification', 'note', 'purpose', 'reason'].includes(field)"
            v-model="fields[field]"
            class="w-full"
            required
          />
          <UInput
            v-else
            v-model="fields[field]"
            :type="field === 'date' || field === 'reviewBy' ? 'date' : 'text'"
            class="w-full"
            required
          />
        </UFormField>
      </UForm>
    </ImansFormSlideover>
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-network', title: t(`${k}.empty`) }"
    >
      <template #default="{ data }">
        <div
          v-if="view === 'overview'"
          class="grid gap-3 @3xl:grid-cols-2"
        >
          <UCard
            v-for="group in lists"
            :key="group"
          >
            <h2>{{ t(`${k}.bench.${group}`) }} · {{ (data as Overview)[group].length }}</h2>
            <ul>
              <li
                v-for="row in (data as Overview)[group]"
                :key="row.id"
              >
                <NuxtLink :to="`/huvela/succession/plans/${row.id}`">{{ row.title }} · {{ row.unit }}</NuxtLink>
              </li>
            </ul>
          </UCard>
        </div>
        <template v-else-if="view === 'plans' || view === 'plan'">
          <UCard
            v-for="row in benchRows(data)"
            :key="row.id"
            class="mb-3"
          >
            <h2><NuxtLink :to="`/huvela/succession/plans/${row.id}`">{{ row.title }} · {{ row.unit }}</NuxtLink></h2>
            <p>{{ row.rationale }}</p>
            <UBadge
              v-if="row.stale"
              :label="t(`${k}.stale`)"
            />
            <div class="mt-3 grid gap-3 @3xl:grid-cols-2">
              <section>
                <h3>{{ t(`${k}.incumbent`) }}</h3>
                <p v-if="!row.incumbents.length">
                  {{ t(`${k}.vacant`) }}
                </p>
                <ul>
                  <li
                    v-for="(person, index) in row.incumbents"
                    :key="index"
                  >
                    {{ person.name ?? t(`${k}.hidden`) }}
                  </li>
                </ul>
              </section>
              <section>
                <h3>{{ t(`${k}.successors`) }}</h3>
                <ul class="space-y-2">
                  <li
                    v-for="(person, index) in row.successors"
                    :key="person.id ?? index"
                  >
                    <p>{{ t(`${k}.catalog.${person.readiness}`, t(`${k}.catalog.readiness`)) }} · {{ person.name ?? t(`${k}.hidden`) }} · {{ t(`${k}.states.${person.state}`) }}</p>
                    <p v-if="person.readinessRetired">
                      {{ t(`${k}.stale`) }}
                    </p>
                    <UButton
                      v-if="view === 'plan' && canManage && person.id && person.state === 'proposed' && !person.proposedByViewer"
                      :label="t(`${k}.actions.confirm`)"
                      @click="transition('confirm', { nominationId: person.id }, person.version)"
                    />
                    <UButton
                      v-if="view === 'plan' && canManage && person.id && person.state === 'proposed' && person.proposedByViewer"
                      :label="t(`${k}.intake.soleAuthority`)"
                      @click="transition('confirm', { nominationId: person.id, soleAuthority: true }, person.version)"
                    />
                    <UButton
                      v-if="view === 'plan' && canManage && person.id && ['proposed', 'confirmed'].includes(person.state)"
                      :label="t(`${k}.actions.withdraw`)"
                      @click="transition('withdraw', { nominationId: person.id }, person.version)"
                    />
                  </li>
                  <li
                    v-for="gap in Math.max(0, row.successorsWanted - row.successors.filter((person) => person.state === 'confirmed').length)"
                    :key="`gap-${gap}`"
                  >
                    {{ t(`${k}.gap`) }}
                  </li>
                </ul>
              </section>
            </div>
            <div
              v-if="view === 'plan' && canManage && row.state === 'active'"
              class="mt-3 flex flex-wrap gap-2"
            >
              <UButton
                :label="t(`${k}.actions.nominate`)"
                @click="open('nominate', row.id)"
              />
              <UButton
                :label="t(`${k}.actions.retire`)"
                @click="transition('retire', { planId: row.id }, row.version)"
              />
            </div>
          </UCard>
        </template>
        <template v-else-if="view === 'pools'">
          <UCard
            v-for="row in data as Pool[]"
            :key="row.id"
            class="mb-3"
          >
            <h2>{{ row.name }}</h2>
            <p>{{ row.purpose }}</p>
            <ul>
              <li
                v-for="member in row.members"
                :key="member.id"
              >
                {{ member.name ?? t(`${k}.hidden`) }} · {{ t(`${k}.states.${member.state}`) }}
                <UButton
                  v-if="canManage && member.state === 'proposed'"
                  :label="t(`${k}.actions.confirm`)"
                  @click="transition('decideMembership', { membershipId: member.id, accept: true }, member.version)"
                />
                <UButton
                  v-if="canManage && member.state !== 'ended'"
                  :label="t(`${k}.actions.withdraw`)"
                  @click="transition('decideMembership', { membershipId: member.id, accept: false }, member.version)"
                />
              </li>
            </ul>
            <UButton
              v-if="canManage"
              :label="t(`${k}.actions.membership`)"
              @click="open('membership', row.id)"
            />
          </UCard>
        </template>
        <template v-else-if="view === 'reviews'">
          <UCard
            v-for="row in data as Review[]"
            :key="row.id"
            class="mb-3"
          >
            <h2>{{ format.date(row.date) }}</h2>
            <p>{{ t(`${k}.states.${row.state}`) }}</p>
            <UButton
              v-if="canManage && row.state !== 'closed'"
              :label="t(`${k}.actions.closeReview`)"
              @click="transition('closeReview', { reviewId: row.id }, row.version)"
            />
          </UCard>
        </template>
        <template v-else-if="view === 'person'">
          <h2>{{ (data as Person).displayName }}</h2>
          <UCard
            v-for="placement in (data as Person).placements"
            :key="placement.relationshipId"
            class="mb-3"
          >
            <p>{{ t(`${k}.placement`) }} · {{ placement.label }} · {{ placement.placedOn }}</p>
            <UBadge
              v-if="placement.stale"
              :label="t(`${k}.stale`)"
            />
          </UCard>
          <UCard
            v-for="risk in (data as Person).exitRisks"
            :key="risk.id"
            class="mb-3"
          >
            <p>{{ t(`${k}.catalog.${risk.level}`) }} · {{ risk.reviewBy }}</p>
            <UBadge
              v-if="risk.stale"
              :label="t(`${k}.stale`)"
            />
            <p>{{ risk.note }}</p>
          </UCard>
        </template>
        <template v-else-if="view === 'intake'">
          <UCard
            v-for="row in data as Intake[]"
            :key="row.id"
            class="mb-3"
          >
            <h2>{{ t(`${k}.proposal.${row.submission.kind}`) }}</h2>
            <p>{{ row.submission.input.poolName }}</p>
            <p>{{ row.submission.input.rationale ?? row.submission.input.justification ?? row.submission.input.note }}</p>
            <div class="flex flex-wrap gap-2">
              <UButton
                :label="t(`${k}.intake.acceptProposal`)"
                @click="acceptProposal(row)"
              />
              <UButton
                :label="t(`${k}.intake.declineProposal`)"
                @click="transition('resolveProposal', { proposalId: row.id, decision: 'decline' }, row.version)"
              />
            </div>
          </UCard>
        </template>
        <ul
          v-else
          class="space-y-2"
        >
          <li
            v-for="row in data as Proposal[]"
            :key="row.id"
            class="flex min-h-16 items-center gap-3"
          >
            {{ t(`${k}.proposal.${row.kind}`) }} · {{ t(`${k}.states.${row.state}`) }}
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </div>
</template>
