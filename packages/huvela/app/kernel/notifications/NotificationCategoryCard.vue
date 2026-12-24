<script setup lang="ts">
/**
 * One Notification Category as a collapsible card, shared by both notification preference pages.
 * The header is a button (Enter or Space opens and closes it, `aria-expanded`) with a chevron, the
 * category's icon and name, the number of types, a lock badge when a type has a Required channel
 * and a Default or Custom badge; a ghost Reset sits beside it while the category is customised. A
 * category of a single type has no header: its one row is the card. Closed by default; only the
 * chevron turns, and not under reduced motion.
 */
import { useId } from 'vue';

withDefaults(defineProps<{
  label: string;
  icon: string;
  count: number;
  /** Some type in it has a Required channel. */
  locked?: boolean;
  customised?: boolean;
  /** One type only: drawn as that single row, without a header. */
  single?: boolean;
  /** Offer Reset (the page decides: a customised category). */
  resettable?: boolean;
  resetLabel: string;
  resetting?: boolean;
}>(), {
  locked: false,
  customised: false,
  single: false,
  resettable: false,
  resetting: false,
});

const emit = defineEmits<{ reset: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const bodyId = `huvela-notification-category-${useId()}`;
</script>

<template>
  <section class="rounded-md border border-default bg-default">
    <slot v-if="single" />
    <template v-else>
      <div class="flex min-h-16 items-center gap-2 p-2">
        <button
          type="button"
          class="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-md p-2 text-start focus-visible:outline-2 focus-visible:outline-primary"
          :aria-expanded="open"
          :aria-controls="bodyId"
          @click="open = !open"
        >
          <UIcon
            name="i-lucide-chevron-right"
            class="size-5 shrink-0 text-dimmed motion-safe:transition-transform"
            :class="open ? 'rotate-90' : ''"
            aria-hidden="true"
          />
          <span class="flex size-10 shrink-0 items-center justify-center rounded-md bg-elevated text-muted">
            <UIcon
              :name="icon"
              class="size-5"
              aria-hidden="true"
            />
          </span>
          <span class="flex min-w-0 flex-col gap-1">
            <span class="flex flex-wrap items-center gap-2">
              <span class="font-heading text-base font-medium text-highlighted">{{ label }}</span>
              <UBadge
                v-if="locked"
                icon="i-lucide-lock"
                :label="t('huvela.notifications.categories_page.locked')"
                color="neutral"
                variant="subtle"
              />
              <UBadge
                :label="customised ? t('huvela.notifications.source.custom') : t('huvela.notifications.source.default')"
                :color="customised ? 'primary' : 'neutral'"
                variant="subtle"
              />
            </span>
            <span class="text-sm text-muted">{{ t('huvela.notifications.categories_page.count', { count }, count) }}</span>
          </span>
        </button>
        <UButton
          v-if="resettable"
          icon="i-lucide-rotate-ccw"
          :label="resetLabel"
          color="neutral"
          variant="ghost"
          :loading="resetting"
          class="shrink-0"
          @click="emit('reset')"
        />
      </div>
      <div
        v-show="open"
        :id="bodyId"
        class="border-t border-default"
      >
        <slot />
      </div>
    </template>
  </section>
</template>
