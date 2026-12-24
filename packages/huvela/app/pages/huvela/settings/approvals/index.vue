<script setup lang="ts">
/**
 * Settings → Approval routes (ADR 0007): every Request Type with its default route in code and the
 * Organization's Route Variants, each a list of immutable versions, read on the same stage track as
 * the case page. "New variant" (from the default route) and "New version" (from the variant's
 * latest) open the route flow editor in place of the list; publishing shows what changes against
 * the version in force first, and cases already open keep the version they started with.
 */
import {
  type RequestTypeRoutes, type RouteSnapshot, type RouteStart, RouteFlowEditor, RouteView, useRoutes,
} from '../../../../kernel/approvals';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.approvals.nav.routes' }],
  permission: 'huvela.approvals.manage',
});

const { t } = useI18n();
const format = useTimeFormat();
const routes = useRoutes();

interface Editing {
  /** Remounts the editor for every new draft. */
  readonly session: number;
  readonly requestType: RequestTypeRoutes;
  readonly variant: string | null;
  readonly version: number;
  readonly start: RouteStart;
  readonly previous: RouteSnapshot;
  readonly previousLabel: string;
}

const editing = ref<Editing | null>(null);
let sessions = 0;

function newVariant(type: RequestTypeRoutes) {
  sessions += 1;
  editing.value = {
    session: sessions,
    requestType: type,
    variant: null,
    version: 0,
    start: { definition: type.defaultRoute, name: null, priority: 100, conditions: [], retired: false },
    previous: { definition: type.defaultRoute, name: null, priority: null, conditions: [], retired: false },
    previousLabel: t('huvela.approvals.routes.default'),
  };
}

function newVersion(type: RequestTypeRoutes, variant: RequestTypeRoutes['variants'][number]) {
  const latest = variant.versions[0];
  if (!latest) return;
  sessions += 1;
  const inForce = { definition: latest.definition, name: latest.name, priority: latest.priority, conditions: latest.conditions, retired: latest.retired };
  editing.value = {
    session: sessions,
    requestType: type,
    variant: variant.variant,
    version: variant.version,
    start: inForce,
    previous: inForce,
    previousLabel: t('huvela.approvals.flow.diff.in_force', { number: variant.version }),
  };
}

function onSaved() {
  editing.value = null;
  void routes.refresh();
}

const empty = computed(() => ({
  icon: 'i-lucide-route',
  title: t('huvela.approvals.routes.empty.title'),
  description: t('huvela.approvals.routes.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-approval-routes"
    width="full"
  >
    <RouteFlowEditor
      v-if="editing"
      :key="editing.session"
      :request-type="editing.requestType"
      :variant="editing.variant"
      :version="editing.version"
      :start="editing.start"
      :previous="editing.previous"
      :previous-label="editing.previousLabel"
      @saved="onSaved"
      @close="editing = null"
    />
    <HuvelaRegion
      v-else
      :query="routes"
      :empty="empty"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <section
            v-for="type in data"
            :key="type.key"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader
              :title="t(type.labelKey)"
              :description="type.batch ? t('huvela.approvals.routes.batch') : t('huvela.approvals.routes.single')"
            />
            <UCard>
              <div class="flex flex-col gap-4">
                <div class="flex flex-wrap items-center justify-between gap-3">
                  <div class="flex flex-col">
                    <h3 class="font-heading font-medium text-highlighted">
                      {{ t('huvela.approvals.routes.default') }}
                    </h3>
                    <span class="text-sm text-muted">{{ t('huvela.approvals.routes.default_applies') }}</span>
                  </div>
                  <UButton
                    :label="t('huvela.approvals.routes.new_variant')"
                    icon="i-lucide-plus"
                    color="primary"
                    @click="newVariant(type)"
                  />
                </div>
                <RouteView
                  :definition="type.defaultRoute"
                  :required-stages="type.requiredStages"
                  :title="t('huvela.approvals.routes.track_of', { name: t('huvela.approvals.routes.default') })"
                />
              </div>
            </UCard>
            <template
              v-for="variant in type.variants"
              :key="variant.variant"
            >
              <UCard
                v-for="latest in variant.versions.slice(0, 1)"
                :key="latest.id"
              >
                <div class="flex flex-col gap-4">
                  <div class="flex flex-wrap items-center justify-between gap-3">
                    <div class="flex flex-col">
                      <h3 class="font-heading font-medium text-highlighted">
                        {{ latest.name ?? variant.variant }}
                      </h3>
                      <span class="text-sm text-muted">
                        {{ t('huvela.approvals.routes.version', { number: variant.version }) }}
                        · {{ t('huvela.approvals.routes.priority', { priority: latest.priority }) }}
                      </span>
                    </div>
                    <div class="flex flex-wrap items-center gap-3">
                      <UBadge
                        v-if="latest.retired"
                        :label="t('huvela.approvals.routes.retired')"
                        color="neutral"
                        variant="subtle"
                      />
                      <UButton
                        :label="t('huvela.approvals.routes.new_version')"
                        :aria-label="t('huvela.approvals.routes.new_version_named', { name: latest.name ?? variant.variant })"
                        icon="i-lucide-pencil"
                        color="neutral"
                        variant="outline"
                        @click="newVersion(type, variant)"
                      />
                    </div>
                  </div>
                  <RouteView
                    :definition="latest.definition"
                    :conditions="latest.conditions"
                    :required-stages="type.requiredStages"
                    :title="t('huvela.approvals.routes.track_of', { name: latest.name ?? variant.variant })"
                  />
                  <details class="group">
                    <summary class="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
                      <UIcon
                        name="i-lucide-chevron-right"
                        class="size-4 group-open:rotate-90 motion-safe:transition-transform"
                        aria-hidden="true"
                      />
                      {{ t('huvela.approvals.routes.history', { count: variant.versions.length }, variant.versions.length) }}
                    </summary>
                    <ul class="flex flex-col gap-1 ps-6 text-sm text-muted">
                      <li
                        v-for="version in variant.versions"
                        :key="version.id"
                      >
                        {{ t('huvela.approvals.routes.version', { number: version.number }) }}
                        · <time :datetime="version.publishedAt">{{ format.instant(version.publishedAt) }}</time>
                        <template v-if="version.note">
                          · {{ version.note }}
                        </template>
                      </li>
                    </ul>
                  </details>
                </div>
              </UCard>
            </template>
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
