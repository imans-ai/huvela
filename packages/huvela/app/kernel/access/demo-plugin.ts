import { defineHomeCard } from '../screens';
import PersonasCard from './PersonasCard.vue';
import DemoPersonaBanner from './DemoPersonaBanner.vue';
import { installPersonaPermissions } from './persona-session';

export interface PersonaSession {
  readonly permissions: readonly string[] | null;
  readonly persona: { readonly key: string; readonly name: string } | null;
  readonly personas: readonly { key: string; name: string; current: boolean }[];
}

export default defineNuxtPlugin({
  name: 'huvela-persona-permissions',
  dependsOn: ['imans-host-session', 'imans-shell-session-mock'],
  async setup(nuxtApp) {
    // Private runtime config is read on the server, and the boolean rides the SSR payload.
    const installation = useState('huvela-demo-installation', () => import.meta.server && useRuntimeConfig().huvelaDemo === 'on' && !import.meta.dev);
    if (!import.meta.dev && !installation.value) return;
    nuxtApp.vueApp.provide('huvela-demo-home-card', defineHomeCard({ id: 'access.personas', component: PersonasCard }));
    nuxtApp.vueApp.provide('huvela-demo-banner', DemoPersonaBanner);
    const session = nuxtApp.vueApp.runWithContext(() => useImansSession());
    if (!session.user.value || !session.organization.value || !session.can('huvela.demo.switch')) return;

    // SSR loads this before resolving the route; hydration reuses the same permission view.
    const personaSession = useState<PersonaSession>('huvela-persona-session');
    if (!personaSession.value) {
      personaSession.value = await useRequestFetch()<PersonaSession>('/api/huvela/ui/access/personas/permissions');
    }
    const { permissions } = personaSession.value;
    if (permissions === null) return;

    const deniesPage = installPersonaPermissions(session, permissions);
    if (import.meta.server) {
      nuxtApp.runWithContext(() => addRouteMiddleware('huvela-persona-permissions', (to) => {
        if (deniesPage(to.meta.permission)) return navigateTo('/403');
      }, { global: true }));
    }
  },
});
