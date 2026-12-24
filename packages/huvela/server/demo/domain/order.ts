/**
 * The order in which module seeds run: every seed after the seeds it depends on, otherwise in the
 * order of the list (the composition root's boot order), so a run is the same every time.
 */

export interface SeedNode {
  readonly module: string;
  readonly dependsOn: readonly string[];
}

/** Thrown when seeds depend on each other in a circle, or on a module with no seed. */
export class SeedOrderError extends Error {
  constructor(message: string, readonly modules: readonly string[]) {
    super(message);
    this.name = 'SeedOrderError';
  }
}

/** `nodes` in dependency order. A cycle or a dependency on a module that is not listed throws `SeedOrderError`. */
export function orderSeeds<T extends SeedNode>(nodes: readonly T[]): T[] {
  const byModule = new Map(nodes.map(node => [node.module, node]));
  for (const node of nodes) {
    const missing = node.dependsOn.filter(module => !byModule.has(module));
    if (missing.length > 0) {
      throw new SeedOrderError(`The demo seed of ${node.module} depends on ${missing.join(', ')}, which has no demo seed`, [node.module, ...missing]);
    }
  }

  const ordered: T[] = [];
  const done = new Set<string>();
  const visiting: string[] = [];
  const visit = (node: T) => {
    if (done.has(node.module)) return;
    const at = visiting.indexOf(node.module);
    if (at !== -1) {
      const cycle = [...visiting.slice(at), node.module];
      throw new SeedOrderError(`The demo seeds depend on each other in a cycle: ${cycle.join(' → ')}`, cycle);
    }
    visiting.push(node.module);
    for (const module of node.dependsOn) visit(byModule.get(module)!);
    visiting.pop();
    done.add(node.module);
    ordered.push(node);
  };
  for (const node of nodes) visit(node);
  return ordered;
}
