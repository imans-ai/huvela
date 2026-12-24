<script setup lang="ts">
/**
 * For me › My record (`/huvela/me/record`): the signed-in person's own personal data, under the
 * self rule, phone-first. Each field group says plainly what the person may do: change it now
 * (pencil), ask HR (send: the request, its state and the decider's comment show on the card), or
 * nothing because only HR changes it (lock). A returned request is flagged at the top. Below: their
 * employment relationships, the documents the company asks of them with their state, their
 * Dependants, their career history, their documents (in My documents), their privacy choices, and
 * every change and request with its outcome. Large actions, no tables. A user linked to no Person
 * is told so by the error state.
 */
import { computed, ref } from 'vue';
import {
  CareerHistory, ChangeForm, type ChangeRequest, FieldGroupCard, MyDependantsSection, MyRequiredDocuments, type PersonalDataGroup, RECORD_SECTIONS, RequestList, groupOf, policyIcon,
  useMyPersonalData, useWithdrawChangeRequest,
} from '../../../areas/people';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.people.nav.my_record' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const format = useImansFormat();
const toast = useToast();
const confirm = useImansConfirm();
const KEY = 'huvela.people.identity_personal_data';
const LEGEND = ['direct', 'request', 'hr_only'] as const;
const mine = useMyPersonalData();

const editing = ref<PersonalDataGroup | null>(null);
const resubmitting = ref<ChangeRequest | null>(null);
const formOpen = ref(false);
const withdrawingId = ref('');
const withdraw = useWithdrawChangeRequest(withdrawingId);

const editedView = computed(() => (editing.value && mine.data ? groupOf(mine.data, editing.value) ?? null : null));
const returned = computed(() => (mine.data?.requests ?? []).filter(request => request.state === 'returned'));
const name = computed(() => mine.data?.civil?.socialName ?? mine.data?.civil?.legalName ?? '');

function change(group: PersonalDataGroup) {
  editing.value = group;
  resubmitting.value = null;
  formOpen.value = true;
}

function resubmit(request: ChangeRequest) {
  editing.value = request.group;
  resubmitting.value = request;
  formOpen.value = true;
}

async function withdrawRequest(request: ChangeRequest) {
  const confirmed = await confirm({
    title: t(`${KEY}.withdraw.title`),
    description: t(`${KEY}.withdraw.description`),
    confirmLabel: t(`${KEY}.withdraw.confirm`),
    destructive: true,
  });
  if (!confirmed) return;
  withdrawingId.value = request.id;
  if (await withdraw.run({}, { expectedVersion: request.version })) {
    toast.add({ title: t(`${KEY}.withdraw.done`), color: 'success', icon: 'i-lucide-check' });
    await mine.refresh();
  }
  else if (withdraw.message) toast.add({ title: withdraw.message, color: 'error', icon: 'i-lucide-circle-alert' });
}

async function saved(outcome: 'applied' | 'requested') {
  toast.add({ title: t(outcome === 'applied' ? `${KEY}.saved.applied` : `${KEY}.saved.requested`), color: 'success', icon: 'i-lucide-check' });
  await mine.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-record"
    width="medium"
  >
    <HuvelaRegion :query="mine">
      <template #default="{ data }">
        <div class="flex flex-col gap-8">
          <section class="flex flex-col gap-3">
            <h2 class="font-heading text-xl font-medium text-highlighted">
              {{ name }}
            </h2>
            <p class="text-muted">
              {{ t(`${KEY}.mine.intro`) }}
            </p>
            <ul
              role="list"
              class="grid grid-cols-1 gap-2 text-sm text-muted @md:grid-cols-3"
            >
              <li
                v-for="policy in LEGEND"
                :key="policy"
                class="flex items-center gap-2"
              >
                <UIcon
                  :name="policyIcon(policy)"
                  class="size-4 shrink-0"
                  aria-hidden="true"
                />
                {{ t(`${KEY}.policy_help.${policy}`) }}
              </li>
            </ul>
          </section>
          <UAlert
            v-if="returned.length > 0"
            color="warning"
            variant="subtle"
            icon="i-lucide-message-square-warning"
            :title="t(`${KEY}.mine.returned`, { count: returned.length })"
            :description="t(`${KEY}.mine.returned_help`)"
          />
          <section
            v-for="section in RECORD_SECTIONS"
            :key="section.key"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader :title="t(`${KEY}.sections.${section.key}`)" />
            <div class="grid grid-cols-1 gap-3">
              <template
                v-for="group in section.groups"
                :key="group"
              >
                <FieldGroupCard
                  v-if="groupOf(data, group)"
                  :group="group"
                  :view="groupOf(data, group)!"
                  :data="data"
                  mode="self"
                  @change="change(group)"
                  @withdraw="withdrawRequest"
                  @resubmit="resubmit"
                />
              </template>
            </div>
          </section>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t(`${KEY}.mine.relationships`)"
              :description="t(`${KEY}.mine.relationships_help`)"
            />
            <p
              v-if="data.relationships.length === 0"
              class="text-sm text-muted"
            >
              {{ t(`${KEY}.mine.no_relationships`) }}
            </p>
            <ul
              v-else
              role="list"
              class="grid grid-cols-1 gap-3"
            >
              <li
                v-for="relationship in data.relationships"
                :key="relationship.id"
                class="flex min-h-16 flex-col gap-1 rounded-md border border-default bg-default p-4"
              >
                <span class="font-heading text-base font-medium text-highlighted">{{ relationship.legalEntityName }}</span>
                <span class="text-sm text-muted">
                  {{ t(`${KEY}.relationship_kinds.${relationship.kind}`) }}<template v-if="relationship.registrationNumber"> · {{ t(`${KEY}.mine.registration`, { number: relationship.registrationNumber }) }}</template>
                </span>
                <span class="text-sm text-muted">
                  {{ relationship.end ? t(`${KEY}.mine.period`, { from: format.date(relationship.start), to: format.date(relationship.end) }) : t(`${KEY}.mine.since`, { from: format.date(relationship.start) }) }}
                </span>
              </li>
            </ul>
          </section>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.people.movements_history.mine_title')"
              :description="t('huvela.people.movements_history.mine_description')"
            />
            <CareerHistory :source="{ view: 'self' }" />
          </section>
          <MyRequiredDocuments />
          <MyDependantsSection />
          <section class="grid grid-cols-1 gap-3 @md:grid-cols-2">
            <NuxtLink
              to="/huvela/me/documents"
              class="flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors"
            >
              <UIcon
                name="i-lucide-folder-open"
                class="size-6 shrink-0 text-dimmed"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block font-medium text-highlighted">{{ t(`${KEY}.mine.documents`) }}</span>
                <span class="block text-sm text-muted">{{ t(`${KEY}.mine.documents_help`) }}</span>
              </span>
            </NuxtLink>
            <NuxtLink
              to="/huvela/me/privacy"
              class="flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors"
            >
              <UIcon
                name="i-lucide-eye"
                class="size-6 shrink-0 text-dimmed"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block font-medium text-highlighted">{{ t(`${KEY}.mine.privacy`) }}</span>
                <span class="block text-sm text-muted">{{ t(`${KEY}.mine.privacy_help`) }}</span>
              </span>
            </NuxtLink>
          </section>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t(`${KEY}.history.title`)"
              :description="t(`${KEY}.history.description_mine`)"
            />
            <RequestList
              :requests="data.requests"
              mode="self"
            />
          </section>
          <ChangeForm
            v-if="editing && editedView"
            v-model:open="formOpen"
            :group="editing"
            :view="editedView"
            :data="data"
            mode="self"
            :request="resubmitting"
            @saved="saved"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
