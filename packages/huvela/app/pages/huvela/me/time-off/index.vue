<script setup lang="ts">
/**
 * For me › My time off (`/huvela/me/time-off`): the viewer's balances in plain sentences with what
 * must be used by when, the request form (a request, or a notice of a protected absence), upcoming
 * absences, requests and past absences. Phone first: large rows and cards, no tables. A viewer with
 * no linked Person sees why nothing is here; someone with relationships in two Legal Entities sees
 * one section per entity.
 */
import { computed, ref } from 'vue';
import { AbsenceList, BalanceCard, type MyRelationshipTimeOff, RequestForm, RequestList, type RequestResult, useMyTimeOff } from '../../../../areas/time-off';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.time_off.nav.my_time_off' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const toast = useToast();
const mine = useMyTimeOff();
const formOpen = ref(false);
const forRelationship = ref<MyRelationshipTimeOff | null>(null);
const pastOpen = ref(false);
const single = computed(() => (mine.data?.relationships.length ?? 0) <= 1);
/** The one relationship the toolbar's button asks for, when the viewer has exactly one that offers a type. */
const onlyRelationship = computed(() => {
  const relationships = mine.data?.relationships ?? [];
  const [first] = relationships;
  return relationships.length === 1 && first && first.types.length > 0 ? first : null;
});

function askOnly() {
  if (onlyRelationship.value) ask(onlyRelationship.value);
}

function ask(relationship: MyRelationshipTimeOff) {
  forRelationship.value = relationship;
  formOpen.value = true;
}

async function saved(result: RequestResult) {
  toast.add({
    title: t(result.state === 'draft' ? 'huvela.time_off_requests.toasts.draft_saved' : 'huvela.time_off_requests.toasts.sent'),
    color: 'success',
    icon: 'i-lucide-check',
  });
  await mine.refresh();
}

const requestLink = (request: { id: string }) => `/huvela/me/time-off/${request.id}`;
</script>

<template>
  <ImansPage
    id="huvela-me-time-off"
    width="medium"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            v-if="onlyRelationship"
            :label="t('huvela.time_off_requests.me.ask')"
            icon="i-lucide-plus"
            color="primary"
            @click="askOnly"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="mine"
      :empty="{ icon: 'i-lucide-tree-palm', title: t('huvela.time_off_requests.me.empty.title'), description: t('huvela.time_off_requests.me.empty.description') }"
    >
      <template #default="{ data }">
        <HuvelaNothingForYou
          v-if="!data.linked || data.relationships.length === 0"
          icon="i-lucide-tree-palm"
          :title="t('huvela.time_off_requests.me.unlinked.title')"
          :description="t('huvela.time_off_requests.me.unlinked.description')"
        />
        <div
          v-else
          class="flex flex-col gap-8"
        >
          <div
            v-for="relationship in data.relationships"
            :key="relationship.relationshipId"
            class="flex flex-col gap-6"
          >
            <div
              v-if="!single"
              class="flex flex-col gap-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
            >
              <ImansSectionHeader :title="relationship.legalEntityName" />
              <UButton
                v-if="relationship.types.length > 0"
                :label="t('huvela.time_off_requests.me.ask')"
                icon="i-lucide-plus"
                color="primary"
                class="justify-center"
                @click="ask(relationship)"
              />
            </div>

            <section class="flex flex-col gap-3">
              <ImansSectionHeader :title="t('huvela.time_off_requests.me.balances')" />
              <p
                v-if="relationship.balances.length === 0"
                class="text-sm text-muted"
              >
                {{ t('huvela.time_off_requests.me.no_balances') }}
              </p>
              <div
                v-else
                class="grid grid-cols-1 gap-3 @3xl:grid-cols-2"
              >
                <BalanceCard
                  v-for="balance in relationship.balances"
                  :key="balance.absenceTypeCode"
                  :balance="balance"
                />
              </div>
            </section>

            <section class="flex flex-col gap-3">
              <ImansSectionHeader :title="t('huvela.time_off_requests.me.upcoming')" />
              <p
                v-if="relationship.upcoming.length === 0"
                class="text-sm text-muted"
              >
                {{ t('huvela.time_off_requests.me.no_upcoming') }}
              </p>
              <AbsenceList
                v-else
                :absences="relationship.upcoming"
              />
            </section>

            <section class="flex flex-col gap-3">
              <ImansSectionHeader :title="t('huvela.time_off_requests.me.requests')" />
              <p
                v-if="relationship.requests.length === 0"
                class="text-sm text-muted"
              >
                {{ t('huvela.time_off_requests.me.no_requests') }}
              </p>
              <RequestList
                v-else
                :requests="relationship.requests"
                :link="requestLink"
              />
            </section>

            <section
              v-if="relationship.past.length > 0"
              class="flex flex-col gap-3"
            >
              <UCollapsible v-model:open="pastOpen">
                <UButton
                  :label="t('huvela.time_off_requests.me.past', relationship.past.length)"
                  color="neutral"
                  variant="ghost"
                  :trailing-icon="pastOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
                />
                <template #content>
                  <AbsenceList
                    class="mt-3"
                    :absences="relationship.past"
                  />
                </template>
              </UCollapsible>
            </section>
          </div>
        </div>
        <RequestForm
          v-if="forRelationship"
          v-model:open="formOpen"
          :types="forRelationship.types"
          :relationship-id="forRelationship.relationshipId"
          :today="data.today"
          @saved="saved"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
