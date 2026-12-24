<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

interface Item {
  id: string;
  state: 'proposed' | 'approved';
  validFrom: string;
  previousFrom: string | null;
  active: boolean;
  submitted: boolean;
  legalEntityName: string;
  elementCode: string;
  elementLabelKey: string | null;
  elementNames: Record<string, string>;
}

const { t, locale } = useI18n();
const key = 'huvela.pay.classificationWorklist';
const query = useHuvelaQuery<Item[]>('/api/huvela/ui/pay/classifications', { isEmpty: items => items.length === 0 });
const groups = ['proposed', 'approved'] as const;
const nameOf = (item: Item) => item.elementNames[locale.value] ?? item.elementNames['pt-br'] ?? (item.elementLabelKey ? t(item.elementLabelKey) : item.elementCode);
const dateOf = (date: string) => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
</script>

<template>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-tags', title: t(`${key}.empty`), description: t(`${key}.emptyDescription`) }"
  >
    <template #default="{ data }">
      <section
        v-for="group in groups"
        :key="group"
        class="mb-6"
      >
        <ImansSectionHeader :title="t(`${key}.${group}`)" />
        <p
          v-if="!data.some(item => item.state === group)"
          class="text-sm text-muted"
        >
          {{ t(`${key}.none`) }}
        </p>
        <ul
          v-else
          class="grid gap-3 @3xl:grid-cols-2"
        >
          <li
            v-for="item in data.filter(item => item.state === group)"
            :key="item.id"
          >
            <UCard>
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p class="font-medium">
                    {{ nameOf(item) }}
                  </p>
                  <p class="text-sm text-muted">
                    {{ item.legalEntityName }} · {{ item.elementCode }}
                  </p>
                </div>
                <UBadge
                  v-if="group === 'proposed'"
                  color="warning"
                  variant="subtle"
                >
                  {{ t(`${key}.${item.submitted ? 'submitted' : 'draft'}`) }}
                </UBadge>
              </div>
              <p class="mt-2 text-sm">
                {{ t(`${key}.effective`, { date: dateOf(item.validFrom) }) }}
              </p>
              <p
                v-if="item.previousFrom"
                class="text-sm text-muted"
              >
                {{ t(`${key}.previous`, { date: dateOf(item.previousFrom) }) }}
              </p>
              <p
                v-if="!item.active"
                class="text-sm text-muted"
              >
                {{ t(`${key}.inactive`) }}
              </p>
              <UButton
                v-if="group === 'proposed' && item.submitted"
                to="/huvela/inbox"
                class="mt-3"
                size="sm"
                color="neutral"
                variant="outline"
              >
                {{ t(`${key}.inbox`) }}
              </UButton>
            </UCard>
          </li>
        </ul>
      </section>
    </template>
  </HuvelaRegion>
</template>
