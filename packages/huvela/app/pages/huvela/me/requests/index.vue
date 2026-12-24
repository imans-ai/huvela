<script setup lang="ts">
/**
 * For me › My requests (`/huvela/me/requests`): every request the person made, from every area, in
 * one list, newest first, with the same four states for all. Two tabs, open and closed; twenty rows
 * a page with "Older requests" and "Back to the newest". When an area could not answer, the page
 * says which, and shows the rest. Phone first: one column, large rows, no table. A viewer not
 * linked to a Person sees why nothing is here.
 */
import { computed, ref, watch } from 'vue';
import { MY_REQUEST_SCOPES, type MyRequestScope, MyRequestsList, useMyRequests } from '../../../../areas/services';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.services.nav.my_requests' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const scope = ref<MyRequestScope>('open');
const cursor = ref<string | null>(null);
const requests = useMyRequests(scope, cursor);
const tab = computed<string>({
  get: () => scope.value,
  set: (value) => {
    scope.value = value === 'closed' ? 'closed' : 'open';
  },
});
const tabs = computed(() => MY_REQUEST_SCOPES.map(value => ({ label: t(`huvela.services.offer.my_requests.scopes.${value}`), value })));

watch(scope, () => {
  cursor.value = null;
});

function older(next: string) {
  cursor.value = next;
}
</script>

<template>
  <ImansPage
    id="huvela-me-requests"
    width="medium"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            :label="t('huvela.services.nav.my_services')"
            icon="i-lucide-life-buoy"
            color="neutral"
            variant="outline"
            to="/huvela/me/services"
          />
        </template>
      </ImansToolbar>
    </template>
    <div class="flex flex-col gap-6">
      <UTabs
        v-model="tab"
        :items="tabs"
        :content="false"
      />
      <HuvelaRegion
        :query="requests"
        :empty="{
          icon: 'i-lucide-ticket',
          title: t(`huvela.services.offer.my_requests.empty.${scope}.title`),
          description: t(`huvela.services.offer.my_requests.empty.${scope}.description`),
        }"
      >
        <template #default="{ data }">
          <HuvelaNothingForYou
            v-if="!data.linked"
            icon="i-lucide-ticket"
            :title="t('huvela.services.offer.my_requests.unlinked.title')"
            :description="t('huvela.services.offer.my_requests.unlinked.description')"
          />
          <div
            v-else
            class="flex flex-col gap-4"
          >
            <UAlert
              v-if="data.unavailable.length > 0"
              color="warning"
              variant="subtle"
              icon="i-lucide-triangle-alert"
              :title="t('huvela.services.offer.my_requests.unavailable', { sources: data.unavailable.map(item => t(item.labelKey)).join(', ') })"
            />
            <p
              v-if="data.items.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.services.offer.my_requests.none_here') }}
            </p>
            <MyRequestsList
              v-else
              :items="data.items"
            />
            <div
              v-if="data.next || cursor"
              class="flex flex-col gap-3 @3xl:flex-row"
            >
              <UButton
                v-if="cursor"
                :label="t('huvela.services.offer.my_requests.newest')"
                icon="i-lucide-arrow-up"
                color="neutral"
                variant="outline"
                class="justify-center"
                @click="cursor = null"
              />
              <UButton
                v-if="data.next"
                :label="t('huvela.services.offer.my_requests.older')"
                icon="i-lucide-arrow-down"
                color="neutral"
                variant="outline"
                class="justify-center"
                @click="older(data.next)"
              />
            </div>
          </div>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
