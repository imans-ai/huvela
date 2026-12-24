<script setup lang="ts">
import { HuvelaRegion } from '../../../kernel/screens';
import { useSpeakUp } from './listening';

const { t } = useI18n();
const doors = useSpeakUp();
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t('huvela.climate.listening.title')"
      :level="2"
    />
    <HuvelaRegion :query="doors">
      <template #default="{ data }">
        <ul class="flex flex-col gap-3">
          <li
            v-for="door in data.doors"
            :key="door.kind"
            class="flex min-h-16 flex-col gap-2 rounded-md border border-default p-4"
          >
            <UButton
              v-if="door.href"
              :to="door.href"
              :label="t(`huvela.climate.listening.doors.${door.kind}.title`)"
              color="neutral"
              variant="outline"
              class="self-start"
            />
            <h3
              v-else
              class="font-medium text-highlighted"
            >
              {{ t(`huvela.climate.listening.doors.${door.kind}.title`) }}
            </h3>
            <p class="text-sm text-muted">
              {{ t(`huvela.climate.listening.doors.${door.kind}.description`) }}
            </p>
            <p
              v-if="!door.href && door.kind !== 'suggestion'"
              class="wrap-anywhere text-sm"
            >
              {{ door.address || t(`huvela.climate.listening.doors.${door.kind}.fallback`) }}
            </p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
</template>
