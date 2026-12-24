<script setup lang="ts">
/**
 * The body of a landing page: the rows of a Nav section the viewer may open, as large links (a
 * phone-first list, never a table), read from the Manifest so the page and the sidebar agree. When
 * no row applies it shows "nothing here for you".
 *
 * `opens`, when given, narrows the rows further than the Host Permission (the For me landing
 * passes the access module's `mayOpen`, so a pre-hire or a former worker sees only what their
 * Actor Stage opens).
 *
 * A row's optional one-line description is the copy at `<its labelKey>_description`. A row whose
 * page is not built yet (disabled in the Manifest) is shown as "coming soon" and is not a link.
 *
 * @example
 * <ImansPage id="huvela-me" width="medium">
 *   <HuvelaSectionLanding section="me" :nothing-for-you="{ title: t('…'), description: t('…') }" />
 * </ImansPage>
 */
import HuvelaNothingForYou from './HuvelaNothingForYou.vue';
import { sectionRows } from './landing';

const props = withDefaults(defineProps<{
  /** A section id of `manifest/navigation.ts`. */
  section: string;
  /** Copy for when no row applies; says what this section will hold. */
  nothingForYou?: { title: string; description: string };
  /** Whether a row's Permission opens it for the viewer; default the Host Permission alone. */
  opens?: (permission: string) => boolean;
}>(), {
  nothingForYou: undefined,
  opens: undefined,
});

const { t, te } = useI18n();
const route = useRoute();
const appConfig = useAppConfig();
const session = useImansSession();

const rows = computed(() =>
  sectionRows(appConfig.imansApps ?? [], {
    app: 'huvela',
    section: props.section,
    can: permission => (props.opens ? props.opens(permission) : session.can(permission as `${string}.${string}.${string}`)),
    exclude: route.path,
  }).map((row) => {
    const descriptionKey = `${row.labelKey}_description`;
    return { ...row, label: t(row.labelKey), description: te(descriptionKey) ? t(descriptionKey) : undefined };
  }),
);
</script>

<template>
  <HuvelaNothingForYou
    v-if="rows.length === 0"
    v-bind="nothingForYou"
  />
  <ul
    v-else
    role="list"
    class="grid grid-cols-1 gap-3 @3xl:grid-cols-2"
  >
    <li
      v-for="row in rows"
      :key="row.id"
    >
      <div
        v-if="row.comingSoon"
        class="flex min-h-16 items-center gap-4 rounded-md border border-dashed border-default p-4"
      >
        <UIcon
          :name="row.icon ?? 'i-lucide-circle-dot'"
          class="size-6 shrink-0 text-dimmed"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="flex flex-wrap items-center gap-2 font-heading text-base font-medium text-muted">
            {{ row.label }}
            <UBadge
              :label="t('huvela.nav.landing.coming_soon')"
              color="neutral"
              variant="outline"
            />
          </span>
          <span
            v-if="row.description"
            class="mt-1 block text-sm text-muted"
          >
            {{ row.description }}
          </span>
        </span>
      </div>
      <NuxtLink
        v-else
        :to="row.to"
        class="group flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors"
      >
        <UIcon
          :name="row.icon ?? 'i-lucide-circle-dot'"
          class="size-6 shrink-0 text-dimmed"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="block font-heading text-base font-medium text-highlighted">
            {{ row.label }}
          </span>
          <span
            v-if="row.description"
            class="mt-1 block text-sm text-muted"
          >
            {{ row.description }}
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
</template>
