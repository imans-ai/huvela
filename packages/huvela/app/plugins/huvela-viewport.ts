import { installShellViewport } from '../kernel/screens';

export default defineNuxtPlugin(({ vueApp }) => {
  installShellViewport(vueApp);
});
