<script setup lang="ts">
import { HuvelaRegion } from '../../../kernel/screens';
import { type Interest, exportLink, interests, useMembers } from './queries';

const { t } = useI18n();
const key = 'huvela.journeys.alumni';
const filter = ref<Interest | 'all'>('all');
const interest = () => filter.value === 'all' ? undefined : filter.value;
const query = useMembers(interest);
const reason = ref('');
const options = computed(() => [{ value: 'all' as const, label: t(`${key}.all`) }, ...interests.map(value => ({ value, label: t(`${key}.interests.${value}`) }))]);
</script>

<template>
  <div class="flex flex-col gap-4">
    <ImansPageIntro
      icon="i-lucide-users-round"
      :title="t(`${key}.title`)"
      :description="t(`${key}.description`)"
    />
    <div class="flex flex-wrap items-end gap-3">
      <UFormField :label="t(`${key}.interest`)">
        <USelect
          v-model="filter"
          :items="options"
        />
      </UFormField>
      <UFormField :label="t(`${key}.reason`)">
        <UInput
          v-model="reason"
          :maxlength="500"
        />
      </UFormField>
      <UButton
        :to="reason.trim() ? exportLink(reason.trim(), interest()) : undefined"
        :disabled="!reason.trim()"
        external
        target="_blank"
        :label="t(`${key}.export`)"
      />
    </div>
    <HuvelaRegion
      :query="query"
      :empty="{ title: t(`${key}.empty`) }"
    >
      <template #default="{ data }">
        <ul class="grid gap-3 @3xl:grid-cols-2">
          <li
            v-for="member in data"
            :key="member.id"
            class="flex min-h-16 flex-col justify-center rounded-md border border-default p-3"
          >
            <span class="font-medium">{{ member.email ?? member.phone }}</span>
            <span
              v-if="member.email && member.phone"
              class="text-sm text-muted"
            >{{ member.phone }}</span>
            <span class="text-sm text-muted">{{ member.interests.map((item) => t(`${key}.interests.${item}`)).join(' · ') }}</span>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </div>
</template>
