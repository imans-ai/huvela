/** Preserve the explicit Account-menu choice across full navigations, without browser detection. */
export default defineNuxtPlugin({
  name: 'huvela:locale-preference',
  dependsOn: ['i18n:plugin'],
  async setup(app) {
    const preference = useCookie<string | null>('huvela_locale', { path: '/', sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 });
    const supported = (locale: string | null) => locale === 'pt-br' || locale === 'en' || locale === 'es';
    const saved = preference.value;
    if (saved && supported(saved)) await app.$i18n.setLocale(saved);
    if (import.meta.client) {
      app.hook('i18n:localeSwitched', ({ newLocale }) => {
        if (supported(newLocale)) preference.value = newLocale;
      });
    }
  },
});
