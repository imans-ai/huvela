<script setup lang="ts">
definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.services.breadcrumbs.accessibility' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const key = 'huvela.services.accessibility';
</script>

<template>
  <ImansPage
    id="huvela-accessibility"
    width="medium"
  >
    <div class="flex flex-col gap-6">
      <ImansSectionHeader
        :title="t(`${key}.title`)"
        :description="t(`${key}.target`)"
      />
      <section
        v-for="part in ['checks', 'automated', 'gaps', 'contact']"
        :key="part"
        class="flex flex-col gap-2"
      >
        <ImansSectionHeader :title="t(`${key}.${part}.title`)" />
        <p>{{ t(`${key}.${part}.body`) }}</p>
        <div v-if="part === 'contact'">
          <UButton
            to="/huvela/me/services"
            :label="t(`${key}.contact.link`)"
          />
        </div>
      </section>
    </div>
  </ImansPage>
</template>
