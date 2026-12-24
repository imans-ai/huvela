<script setup lang="ts">
/**
 * For me › My time off › Away sick (`/huvela/me/time-off/certificate`): the phone page where a
 * person tells HR they are away sick or had an accident at work and sends the certificate by photo,
 * now or later; with `?absence=<id>` it sends the certificate of an absence already told. Below,
 * their leaves and certificates. Phone-first, no tables.
 */
import { computed, ref } from 'vue';
import { CertificateUploadForm, MyLeavesSection } from '../../../../areas/time-off';

definePageMeta({
  layout: 'shell',
  section: 'me',
  breadcrumb: [{ labelKey: 'huvela.time_off.nav.my_time_off', to: '/huvela/me/time-off' }, { labelKey: 'huvela.time_off.leaves.my.page_title' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const route = useRoute();
const absenceId = computed(() => (typeof route.query.absence === 'string' ? route.query.absence : null));
const list = ref<InstanceType<typeof MyLeavesSection> | null>(null);
</script>

<template>
  <ImansPage
    id="huvela-me-time-off-certificate"
    width="medium"
  >
    <div class="flex flex-col gap-8">
      <section class="flex flex-col gap-4">
        <ImansSectionHeader
          :title="t(absenceId ? 'huvela.time_off.leaves.my.send_file' : 'huvela.time_off.leaves.my.page_title')"
          :description="t('huvela.time_off.leaves.my.page_intro')"
        />
        <CertificateUploadForm
          :absence-id="absenceId"
          @sent="list?.refresh()"
        />
      </section>
      <MyLeavesSection ref="list" />
    </div>
  </ImansPage>
</template>
