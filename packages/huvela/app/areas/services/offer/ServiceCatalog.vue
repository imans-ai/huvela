<script setup lang="ts">
/**
 * The catalogue: the featured Services first, then one section per category, each Service a large
 * row that opens its owner's page. Phone first: one column, rows at least `min-h-16`, no table.
 */
import { categoryIcon, serviceName, serviceSummary } from './labels';
import type { CatalogView, ServiceView } from './types';
import ServiceBulletins from './ServiceBulletins.vue';

defineProps<{ catalog: CatalogView }>();

const { t, locale } = useI18n();
const name = (service: ServiceView) => serviceName(service, locale.value, key => t(key));
const summary = (service: ServiceView) => serviceSummary(service, locale.value, key => t(key));
</script>

<template>
  <div class="flex flex-col gap-6">
    <ServiceBulletins :bulletins="catalog.bulletins?.filter(bulletin => bulletin.surface === 'catalog') ?? []" />
    <section
      v-if="catalog.featured.length > 0"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader :title="t('huvela.services.offer.catalog.featured')" />
      <ul
        role="list"
        class="grid grid-cols-1 gap-3 @3xl:grid-cols-3"
      >
        <li
          v-for="service in catalog.featured"
          :key="service.key"
        >
          <NuxtLink
            :to="service.href"
            class="flex h-full min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors"
          >
            <UIcon
              :name="categoryIcon(service.category)"
              class="size-6 shrink-0 text-primary"
              aria-hidden="true"
            />
            <span class="block min-w-0 flex-1 font-heading text-base font-medium text-highlighted">
              {{ name(service) }}
            </span>
          </NuxtLink>
          <ServiceBulletins :bulletins="catalog.bulletins?.filter(bulletin => bulletin.surface === 'service' && bulletin.key === service.key) ?? []" />
        </li>
      </ul>
    </section>
    <section
      v-for="group in catalog.categories"
      :key="group.category"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader :title="t(`huvela.services.offer.categories.${group.category}`)" />
      <ul
        role="list"
        class="grid grid-cols-1 gap-3"
      >
        <li
          v-for="service in group.services"
          :key="service.key"
        >
          <NuxtLink
            :to="service.href"
            class="group flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors"
          >
            <UIcon
              :name="categoryIcon(service.category)"
              class="size-6 shrink-0 text-dimmed"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">
              <span class="block font-heading text-base font-medium text-highlighted">
                {{ name(service) }}
              </span>
              <span class="mt-1 block text-sm text-muted">
                {{ summary(service) }}
              </span>
            </span>
            <UIcon
              name="i-lucide-chevron-right"
              class="size-5 shrink-0 text-dimmed"
              aria-hidden="true"
            />
          </NuxtLink>
        </li>
      </ul>
    </section>
  </div>
</template>
