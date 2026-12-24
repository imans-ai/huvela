import { moduleDefaults } from '../../server/composition';
import { demoSeeds } from '../../server/demo/seeds';
import { registerDefaults } from '../../server/kernel/seeding';

/** Match the defaults registered at application boot, without changing ordinary test contexts. */
export function registerDemoDefaults(): () => void {
  const undo = moduleDefaults.map(({ module, defaults }) => registerDefaults(module, defaults));
  return () => {
    for (const off of undo.reverse()) off();
  };
}

/** Load the named areas with their seed dependencies; leave unrelated stories to full-story.test. */
export function demoSeedsFor(...modules: string[]) {
  const byModule = new Map(demoSeeds.map(entry => [entry.module, entry]));
  const wanted = new Set<string>();
  function visit(module: string): void {
    if (wanted.has(module)) return;
    wanted.add(module);
    for (const dependency of byModule.get(module)?.demo?.dependsOn ?? []) visit(dependency);
  }
  for (const module of modules) visit(module);
  return demoSeeds.filter(entry => wanted.has(entry.module));
}
