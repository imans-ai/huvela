<script setup lang="ts">
/**
 * One Service Request through the Desk lens (`/huvela/services/requests/[id]`). The thread with
 * Replies and Internal Notes in order, a composer that replies, asks the person for something or
 * adds an Internal Note, and the request's facts beside it: the person (and whom it is about), how
 * it came, the Desk, the version and class, whether the person can sign in, and its history. Hold,
 * resume, resolve (with a closing Reply and a code) and cancel (with a reason); a Reply to someone
 * who cannot sign in shows "To tell" until a delivery is recorded. A request the viewer may not
 * read is not found: nothing is redacted. The facts drop below the thread under `@3xl`. The viewer
 * can also: take the request, or (a Desk Lead) give it to an agent who could read it; insert a
 * Reply Template into the composer; the requester panel among the facts; a routing gap is said.
 */
import { computed, ref } from 'vue';
import {
  AGENT_HOLD_REASONS, AGENT_RESOLUTION_CODES, DELIVERY_OUTCOMES, type DeskMessageView, RECORDED_METHODS, ReplyTemplateMenu, RequestThread, RequesterPanel, answerText,
  deskServiceName, deskStateColor, localDate, localDateTime, localized, useAssignment, useDeskActions, useDeskRequest,
} from '../../../../areas/services';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.services.nav.desk', to: '/huvela/services' }, { labelKey: 'huvela.services.breadcrumbs.request' }],
  permission: 'huvela.services.handle',
});

type Mode = 'reply' | 'ask' | 'note';

const { t, locale } = useI18n();
const toast = useToast();
const route = useRoute();
const id = computed(() => String(route.params.id ?? ''));
const request = useDeskRequest(id);
const actions = useDeskActions(id);
const assignment = useAssignment(id);
const WORK = 'huvela.services.worklist';

const mode = ref<string>('reply');
const body = ref('');
const failure = ref<string | null>(null);
const modes = computed(() => (['reply', 'ask', 'note'] as const).map(item => ({ value: item, label: t(`huvela.services.requests.desk.modes.${item}`) })));
const active = computed(() => ['open', 'waiting_requester', 'on_hold'].includes(request.data?.state ?? ''));
const priorityReason = ref('');

async function changePriority() {
  const data = request.data;
  if (!data) return;
  const priority = data.priority === 'urgent' ? 'normal' : 'urgent';
  const done = await actions.priority.run({ priority, reason: priorityReason.value }, { expectedVersion: data.version });
  failure.value = done ? null : actions.priority.message ?? null;
  if (done) {
    priorityReason.value = '';
    await request.refresh();
  }
}
const holdItems = computed(() => [AGENT_HOLD_REASONS.map(reason => ({ label: t(`huvela.services.requests.hold_reasons.${reason}`), onSelect: () => run('hold', { reason }) }))]);

const resolveOpen = ref(false);
const resolveCode = ref<(typeof AGENT_RESOLUTION_CODES)[number]>('answered');
const resolveBody = ref('');
const cancelOpen = ref(false);
const cancelReason = ref('');
const deliveryOpen = ref(false);
const deliveryMessage = ref<DeskMessageView | null>(null);
const deliveryMethod = ref<(typeof RECORDED_METHODS)[number]>('in_person');
const deliveryOutcome = ref<(typeof DELIVERY_OUTCOMES)[number]>('delivered');
const codeItems = computed(() => AGENT_RESOLUTION_CODES.map(code => ({ value: code, label: t(`huvela.services.requests.resolution_codes.${code}`) })));
const methodItems = computed(() => RECORDED_METHODS.map(method => ({ value: method, label: t(`huvela.services.requests.methods.${method}`) })));
const outcomeItems = computed(() => DELIVERY_OUTCOMES.map(outcome => ({ value: outcome, label: t(`huvela.services.requests.outcomes.${outcome}`) })));

type ActionName = keyof ReturnType<typeof useDeskActions>;

/** Runs one action with the version read, then reads the request again; `false` on a refusal. */
async function run(name: ActionName, input: Record<string, string>): Promise<boolean> {
  const loaded = request.data;
  if (!loaded) return false;
  failure.value = null;
  const command = actions[name] as unknown as { run: (input: Record<string, string>, options: { expectedVersion: number }) => Promise<unknown>; message: string | undefined };
  const done = await command.run(input, { expectedVersion: loaded.version });
  if (!done) {
    failure.value = command.message ?? null;
    return false;
  }
  toast.add({ title: t('huvela.services.requests.desk.sent'), color: 'success', icon: 'i-lucide-check' });
  await request.refresh();
  return true;
}

/** Takes the request, or (a Desk Lead) gives it to an agent or to nobody, with the version read. */
async function hand(personId: string | null | 'me') {
  const loaded = request.data;
  if (!loaded) return;
  failure.value = null;
  const done = personId === 'me'
    ? await assignment.claim.run({}, { expectedVersion: loaded.version })
    : await assignment.assign.run({ personId }, { expectedVersion: loaded.version });
  if (!done) {
    failure.value = (personId === 'me' ? assignment.claim.message : assignment.assign.message) ?? null;
    return;
  }
  toast.add({ title: t(`${WORK}.assigned_toast`), color: 'success', icon: 'i-lucide-check' });
  await request.refresh();
}

const assignItems = computed(() => {
  const loaded = request.data;
  if (!loaded) return [];
  return [
    loaded.assignees.map(agent => ({ label: agent.name, icon: 'i-lucide-user', onSelect: () => void hand(agent.personId) })),
    loaded.assignee ? [{ label: t(`${WORK}.unassign`), icon: 'i-lucide-user-x', onSelect: () => void hand(null) }] : [],
  ];
});

/** Puts a Reply Template's filled text into the composer, after what is already typed. */
function insert(text: string) {
  body.value = body.value.trim() === '' ? text : `${body.value.trimEnd()}\n\n${text}`;
  if (mode.value === 'note' && active.value) mode.value = 'reply';
}

/** The words of a history entry; assignment has its own words. */
const eventLabel = (kind: string) => (kind === 'assigned' ? t(`${WORK}.events.assigned`) : t(`huvela.services.requests.events.${kind}`));

async function send() {
  const chosen: Mode = active.value && (mode.value === 'reply' || mode.value === 'ask') ? mode.value : 'note';
  if (await run(chosen, { body: body.value })) body.value = '';
}

async function resolve() {
  if (await run('resolve', { code: resolveCode.value, body: resolveBody.value })) {
    resolveOpen.value = false;
    resolveBody.value = '';
  }
}

async function cancelRequest() {
  if (await run('cancel', { reason: cancelReason.value })) {
    cancelOpen.value = false;
    cancelReason.value = '';
  }
}

function openDelivery(message: DeskMessageView) {
  deliveryMessage.value = message;
  deliveryMethod.value = 'in_person';
  deliveryOutcome.value = 'delivered';
  deliveryOpen.value = true;
}

async function recordDelivery() {
  if (!deliveryMessage.value) return;
  if (await run('deliver', { messageId: deliveryMessage.value.id, method: deliveryMethod.value, outcome: deliveryOutcome.value })) deliveryOpen.value = false;
}
</script>

<template>
  <ImansPage
    id="huvela-services-requests-id"
    width="full"
  >
    <HuvelaRegion
      :query="request"
      :not-found="{
        icon: 'i-lucide-ticket',
        title: t('huvela.services.requests.desk.not_found.title'),
        description: t('huvela.services.requests.desk.not_found.description'),
      }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <header class="flex flex-col gap-3 @3xl:flex-row @3xl:items-start @3xl:justify-between">
            <div class="flex flex-col gap-1">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="font-heading text-xl font-medium text-highlighted">
                  {{ deskServiceName(data.labels, locale, t) }}
                </h2>
                <UBadge
                  :color="deskStateColor(data.state)"
                  variant="subtle"
                  :label="t(`huvela.services.requests.desk_states.${data.state}`)"
                />
                <UBadge
                  v-if="data.holdReason"
                  color="neutral"
                  variant="outline"
                  :label="t(`huvela.services.requests.hold_reasons.${data.holdReason}`)"
                />
                <UBadge
                  v-if="data.resolutionCode"
                  color="neutral"
                  variant="outline"
                  :label="t(`huvela.services.requests.resolution_codes.${data.resolutionCode}`)"
                />
                <UBadge
                  v-if="data.restricted"
                  color="warning"
                  variant="subtle"
                  icon="i-lucide-lock"
                  :label="t('huvela.services.requests.desk.restricted')"
                />
              </div>
              <p class="text-sm text-muted">
                {{ t('huvela.services.requests.mine.protocol', { protocol: data.protocol }) }} · {{ localDateTime(data.submittedAt, locale) }}
              </p>
            </div>
            <div
              v-if="active"
              class="flex flex-wrap gap-2"
            >
              <UButton
                v-if="data.canClaim"
                icon="i-lucide-hand"
                :label="t(`${WORK}.claim`)"
                :loading="assignment.claim.pending"
                @click="hand('me')"
              />
              <UDropdownMenu
                v-if="data.canAssign"
                :items="assignItems"
              >
                <UButton
                  variant="outline"
                  color="neutral"
                  icon="i-lucide-user-plus"
                  trailing-icon="i-lucide-chevron-down"
                  :label="t(`${WORK}.assign`)"
                  :loading="assignment.assign.pending"
                />
              </UDropdownMenu>
              <UDropdownMenu
                v-if="data.state !== 'on_hold'"
                :items="holdItems"
              >
                <UButton
                  variant="outline"
                  color="neutral"
                  icon="i-lucide-pause"
                  trailing-icon="i-lucide-chevron-down"
                  :label="t('huvela.services.requests.desk.hold')"
                />
              </UDropdownMenu>
              <UButton
                v-else-if="data.holdReason !== 'approval'"
                variant="outline"
                color="neutral"
                icon="i-lucide-play"
                :label="t('huvela.services.requests.desk.resume')"
                @click="run('resume', {})"
              />
              <UButton
                v-if="data.holdReason !== 'approval'"
                icon="i-lucide-check"
                :label="t('huvela.services.requests.desk.resolve')"
                @click="resolveOpen = true"
              />
              <UButton
                variant="outline"
                color="neutral"
                icon="i-lucide-x"
                :label="t('huvela.services.requests.desk.cancel')"
                @click="cancelOpen = true"
              />
            </div>
          </header>
          <ImansFormError
            v-if="failure"
            :message="failure"
          />
          <div class="grid grid-cols-1 gap-6 @3xl:grid-cols-3">
            <div class="flex flex-col gap-6 @3xl:col-span-2">
              <section class="flex flex-col gap-3">
                <ImansSectionHeader :title="t('huvela.services.requests.desk.answers')" />
                <dl class="flex flex-col gap-3">
                  <div
                    v-for="item in data.answers"
                    :key="item.id"
                    class="flex flex-col gap-1"
                  >
                    <dt class="flex flex-wrap items-center gap-2 text-sm text-muted">
                      {{ localized(item.text, locale) }}
                      <UBadge
                        v-if="item.otherParty"
                        color="neutral"
                        variant="outline"
                        icon="i-lucide-eye-off"
                        :label="t('huvela.services.requests.desk.other_party')"
                      />
                    </dt>
                    <dd class="text-sm whitespace-pre-line text-default">
                      {{ answerText(item, locale) ?? t('huvela.services.requests.mine.not_answered') }}
                    </dd>
                  </div>
                </dl>
              </section>
              <section class="flex flex-col gap-3">
                <ImansSectionHeader :title="t('huvela.services.requests.mine.conversation')" />
                <RequestThread
                  v-if="data.messages.length > 0"
                  :messages="data.messages"
                  lens="desk"
                  @deliver="openDelivery"
                />
                <p
                  v-else
                  class="text-sm text-muted"
                >
                  {{ t('huvela.services.requests.mine.no_messages') }}
                </p>
              </section>
              <form
                v-if="data.state !== 'closed' && data.state !== 'cancelled'"
                class="flex flex-col gap-3"
                @submit.prevent="send"
              >
                <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-center @3xl:justify-between">
                  <UTabs
                    v-model="mode"
                    :items="active ? modes : modes.filter(item => item.value === 'note')"
                    :content="false"
                  />
                  <ReplyTemplateMenu
                    :request-id="data.id"
                    @insert="insert"
                  />
                </div>
                <UFormField
                  name="body"
                  :label="t('huvela.services.requests.desk.composer')"
                >
                  <UTextarea
                    v-model="body"
                    class="w-full"
                    :rows="4"
                    :maxlength="5000"
                    autoresize
                  />
                </UFormField>
                <UButton
                  type="submit"
                  class="self-end"
                  :icon="mode === 'note' ? 'i-lucide-lock' : 'i-lucide-send'"
                  :label="t('huvela.services.requests.desk.send')"
                  :disabled="body.trim() === ''"
                  :loading="actions.reply.pending || actions.ask.pending || actions.note.pending"
                />
              </form>
            </div>
            <aside class="flex flex-col gap-4 rounded-md border border-default p-4">
              <ImansSectionHeader :title="t('huvela.services.requests.desk.facts')" />
              <UBadge
                v-if="data.targetStatus"
                :label="t(`huvela.services.levels.${data.targetStatus}`)"
                color="warning"
                variant="subtle"
              />
              <p
                v-if="data.firstResponseDueOn"
                class="text-sm text-muted"
              >
                {{ t('huvela.services.levels.first_response', { date: localDate(data.firstResponseDueOn, locale) }) }}
              </p>
              <p
                v-if="data.resolutionDueOn"
                class="text-sm text-muted"
              >
                {{ t('huvela.services.levels.resolution', { date: localDate(data.resolutionDueOn, locale) }) }}
              </p>
              <form
                v-if="active"
                class="flex flex-col gap-2"
                @submit.prevent="changePriority"
              >
                <p class="text-sm text-muted">
                  {{ t('huvela.services.levels.priority') }}: {{ t(`huvela.services.levels.${data.priority}`) }}
                </p>
                <UFormField
                  name="priorityReason"
                  :label="t('huvela.services.levels.priority_reason')"
                >
                  <UInput
                    v-model="priorityReason"
                    class="w-full"
                    maxlength="500"
                  />
                </UFormField>
                <UButton
                  type="submit"
                  variant="outline"
                  :disabled="!priorityReason.trim()"
                  :loading="actions.priority.pending"
                  :label="t('huvela.services.levels.set_priority')"
                />
              </form>
              <div
                v-if="data.rating"
                class="flex flex-col gap-1 text-sm"
              >
                <p>{{ t(`huvela.services.levels.${data.rating.value}`) }}</p>
                <p
                  v-if="data.rating.comment"
                  class="whitespace-pre-line text-muted"
                >
                  {{ data.rating.comment }}
                </p>
              </div>
              <UAlert
                v-if="data.uncovered"
                color="warning"
                variant="subtle"
                icon="i-lucide-route-off"
                :title="t(`${WORK}.gap`)"
                :description="t(`${WORK}.gap_detail`)"
              />
              <dl class="flex flex-col gap-3 text-sm">
                <div>
                  <dt class="text-muted">
                    {{ t(`${WORK}.columns.assignee`) }}
                  </dt>
                  <dd :class="data.assignee ? 'text-highlighted' : 'text-muted'">
                    {{ data.assignee ? data.assignee.name : t(`${WORK}.unassigned`) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-muted">
                    {{ t('huvela.services.requests.desk.requester') }}
                  </dt>
                  <dd class="text-highlighted">
                    {{ data.requester.name }}
                  </dd>
                  <dd
                    v-if="!data.requesterSignsIn"
                    class="mt-1 text-muted"
                  >
                    {{ t('huvela.services.requests.desk.no_sign_in') }}
                  </dd>
                </div>
                <div v-if="data.subject">
                  <dt class="text-muted">
                    {{ t('huvela.services.requests.desk.subject') }}
                  </dt>
                  <dd class="text-highlighted">
                    {{ data.subject.name }}
                  </dd>
                </div>
                <div>
                  <dt class="text-muted">
                    {{ t('huvela.services.requests.desk.origin') }}
                  </dt>
                  <dd>
                    {{ t(`huvela.services.requests.origins.${data.origin}`) }}
                    <template v-if="data.openedBy">
                      · {{ t('huvela.services.requests.desk.opened_by') }} {{ data.openedBy.name }}
                    </template>
                  </dd>
                </div>
                <div>
                  <dt class="text-muted">
                    {{ t('huvela.services.requests.desk.columns.desk') }}
                  </dt>
                  <dd>{{ data.desk.name }} · {{ t('huvela.services.requests.desk.version', { number: data.versionNumber }) }}</dd>
                </div>
                <div>
                  <dt class="text-muted">
                    {{ t('huvela.services.requests.desk.data_class') }}
                  </dt>
                  <dd>{{ t(`huvela.services.desk.settings.services.classes.${data.dataClass}`) }}</dd>
                </div>
              </dl>
              <RequesterPanel :request-id="data.id" />
              <ImansSectionHeader :title="t('huvela.services.requests.desk.history')" />
              <ol
                role="list"
                class="flex flex-col gap-2 text-sm"
              >
                <li
                  v-for="(event, index) in data.events"
                  :key="index"
                  class="flex flex-col"
                >
                  <span class="text-highlighted">{{ eventLabel(event.kind) }}</span>
                  <span class="text-muted">
                    {{ localDateTime(event.at, locale) }}<template v-if="event.actorName"> · {{ event.actorName }}</template>
                  </span>
                </li>
              </ol>
            </aside>
          </div>
        </div>
        <ImansFormSlideover
          v-model:open="resolveOpen"
          :title="t('huvela.services.requests.desk.resolve_title', { protocol: data.protocol })"
          form-id="huvela-services-resolve"
          :submit-label="t('huvela.services.requests.desk.resolve')"
          :loading="actions.resolve.pending"
          :dirty="resolveBody.length > 0"
        >
          <form
            id="huvela-services-resolve"
            class="flex flex-col gap-4"
            @submit.prevent="resolve"
          >
            <UFormField
              name="code"
              :label="t('huvela.services.requests.desk.code')"
              required
            >
              <USelect
                v-model="resolveCode"
                class="w-full"
                :items="codeItems"
              />
            </UFormField>
            <UFormField
              name="body"
              :label="t('huvela.services.requests.desk.closing_reply')"
              required
            >
              <UTextarea
                v-model="resolveBody"
                class="w-full"
                :rows="5"
                :maxlength="5000"
              />
            </UFormField>
          </form>
        </ImansFormSlideover>
        <ImansFormSlideover
          v-model:open="cancelOpen"
          :title="t('huvela.services.requests.desk.cancel_title', { protocol: data.protocol })"
          form-id="huvela-services-cancel"
          :submit-label="t('huvela.services.requests.desk.cancel')"
          :loading="actions.cancel.pending"
          :dirty="cancelReason.length > 0"
        >
          <form
            id="huvela-services-cancel"
            class="flex flex-col gap-4"
            @submit.prevent="cancelRequest"
          >
            <UFormField
              name="reason"
              :label="t('huvela.services.requests.desk.reason')"
              required
            >
              <UTextarea
                v-model="cancelReason"
                class="w-full"
                :rows="3"
                :maxlength="500"
              />
            </UFormField>
          </form>
        </ImansFormSlideover>
        <ImansFormSlideover
          v-model:open="deliveryOpen"
          :title="t('huvela.services.requests.desk.delivery_title')"
          form-id="huvela-services-delivery"
          :submit-label="t('huvela.services.requests.desk.save')"
          :loading="actions.deliver.pending"
        >
          <form
            id="huvela-services-delivery"
            class="flex flex-col gap-4"
            @submit.prevent="recordDelivery"
          >
            <UFormField
              name="method"
              :label="t('huvela.services.requests.desk.method')"
              required
            >
              <URadioGroup
                v-model="deliveryMethod"
                :items="methodItems"
              />
            </UFormField>
            <UFormField
              name="outcome"
              :label="t('huvela.services.requests.desk.outcome')"
              required
            >
              <URadioGroup
                v-model="deliveryOutcome"
                :items="outcomeItems"
              />
            </UFormField>
          </form>
        </ImansFormSlideover>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
