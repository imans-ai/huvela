<script setup lang="ts">
/**
 * For me › Services and help (`/huvela/me/services`): one search box over every area, then the
 * catalogue of what the person may ask or do, whoever owns it: the featured Services, then one
 * section per category. Each Service opens its owner's page (a Linked Service creates nothing
 * here). "My requests" is one tap away. Phone first: one column, large rows, no table. A viewer not
 * linked to a Person sees why nothing is here.
 */
import { MyContactPreference, ServiceCatalog, useServiceCatalog } from '../../../../areas/services';
import { useAccess } from '../../../../kernel/access';
import { HuvelaNothingForYou, HuvelaRegion, useScreensFetch } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.services.nav.my_services' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const catalog = useServiceCatalog();
const { mayOpen } = useAccess();
const term = ref('');
const fetch = useScreensFetch();
async function searchCatalog() {
  const text = term.value.trim();
  if (!text) return;
  // Counting a miss must not prevent someone from finding help.
  await fetch('/api/huvela/ui/services/catalog-search', { method: 'POST', body: { text } }).catch(() => undefined);
  await navigateTo({ path: '/huvela/search', query: { q: text } });
}
</script>

<template>
  <ImansPage
    id="huvela-me-services"
    width="medium"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            :label="t('huvela.services.nav.my_requests')"
            icon="i-lucide-ticket"
            color="neutral"
            variant="outline"
            to="/huvela/me/requests"
          />
          <UButton
            :label="t('huvela.services.knowledge.title')"
            icon="i-lucide-book-open"
            color="neutral"
            variant="outline"
            to="/huvela/me/help"
          />
          <UButton
            :label="t('huvela.services.appointments.title')"
            icon="i-lucide-calendar"
            color="neutral"
            variant="outline"
            to="/huvela/me/appointments"
          />
        </template>
      </ImansToolbar>
    </template>
    <div class="flex flex-col gap-6">
      <form
        role="search"
        class="flex flex-col gap-2 @md:flex-row"
        @submit.prevent="searchCatalog"
      >
        <UInput
          v-model="term"
          type="search"
          icon="i-lucide-search"
          class="min-w-0 flex-1"
          :placeholder="t('huvela.nav.search.placeholder')"
          :aria-label="t('huvela.nav.search.label')"
          maxlength="100"
        />
        <UButton
          type="submit"
          :label="t('huvela.nav.search.submit')"
          icon="i-lucide-search"
        />
      </form>
      <HuvelaRegion
        :query="catalog"
        :empty="{
          icon: 'i-lucide-life-buoy',
          title: t('huvela.services.offer.catalog.empty.title'),
          description: t('huvela.services.offer.catalog.empty.description'),
        }"
      >
        <template #default="{ data }">
          <MyContactPreference v-if="data.linked && mayOpen('huvela.services.for_me')" />
          <HuvelaNothingForYou
            v-if="!data.linked"
            icon="i-lucide-life-buoy"
            :title="t('huvela.services.offer.catalog.unlinked.title')"
            :description="t('huvela.services.offer.catalog.unlinked.description')"
          />
          <ServiceCatalog
            v-else
            :catalog="data"
          />
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
