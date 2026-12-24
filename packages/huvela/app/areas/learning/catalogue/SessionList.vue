<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ teaching?: boolean }>();
const { t, d } = useI18n();
const base = computed(() => props.teaching ? '/huvela/me/teaching' : '/huvela/learning/sessions');
const query = useHuvelaQuery<{ id: string; title: string | null; state: string; plan: { dates: { from: string; place: string }[] } }[]>(
  () => `/api/huvela/ui/learning/${props.teaching ? 'teaching' : 'sessions'}`, { isEmpty: rows => !rows.length },
);
</script>

<template>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-calendar-check', title: t('huvela.learning.screen.empty') }"
  >
    <template #default="{ data }">
      <ul class="divide-y divide-default">
        <li
          v-for="session in data"
          :key="session.id"
          class="flex min-h-16 items-center justify-between gap-3 py-2"
        >
          <div>
            <UButton
              variant="link"
              :to="`${base}/${session.id}`"
            >
              {{ session.title ?? t('huvela.learning.screen.discreet') }}
            </UButton>
            <p
              v-if="session.plan.dates[0]"
              class="text-muted"
            >
              {{ d(new Date(session.plan.dates[0].from), 'short') }} · {{ session.plan.dates[0].place }}
            </p>
          </div>
          <UBadge variant="subtle">
            {{ t(`huvela.learning.state.${session.state}`) }}
          </UBadge>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
