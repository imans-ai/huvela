import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as vue from 'vue';
import { compileScript, parse } from 'vue/compiler-sfc';

/** Render the actual SFC templates in Node, substituting only Nuxt imports and UI primitives. */
export function component(path: string, imports: Record<string, unknown>, globals: Record<string, unknown> = {}): vue.Component {
  const filename = new URL(`../../app/${path}`, import.meta.url);
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename: filename.pathname });
  const { content } = compileScript(descriptor, { id: path, inlineTemplate: true });
  const { outputText } = ts.transpileModule(content, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {} as { default: vue.Component };
  new Function('require', 'exports', ...Object.keys(globals), outputText)((id: string) => {
    if (id === 'vue') return vue;
    if (Object.hasOwn(imports, id)) return imports[id];
    throw new Error(`Unstubbed component import: ${id}`);
  }, exports, ...Object.values(globals));
  return exports.default;
}

export const translate = (key: string) => key.split('.').at(-1)!;
export const useI18n = () => ({ t: translate, locale: vue.ref('pt-br') });

class Node {
  readonly children: Node[] = [];
  readonly props: Record<string, unknown> = {};
  parent: Node | null = null;
  text = '';

  constructor(readonly tag: string) {}

  remove() {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }

  find(tag: string, where: (node: Node) => boolean = () => true): Node | undefined {
    if (this.tag === tag && where(this)) return this;
    for (const child of this.children) {
      const result = child.find(tag, where);
      if (result) return result;
    }
  }

  async fire(event: string, ...args: unknown[]) {
    const handler = this.props[event] as (...args: unknown[]) => unknown;
    await handler(...args);
    await vue.nextTick();
  }
}

export function mount(component: vue.Component, props: Record<string, unknown>, stubs: Record<string, vue.Component>) {
  const text = (value: string) => Object.assign(new Node('#text'), { text: value });
  const renderer = vue.createRenderer<Node, Node>({
    createElement: tag => new Node(tag),
    createText: text,
    createComment: () => new Node('#comment'),
    setText: (node, value) => { node.text = value; },
    setElementText: (node, value) => {
      node.children.length = 0;
      node.text = value;
    },
    parentNode: node => node.parent,
    nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
    patchProp: (node, key, _, value) => { node.props[key] = value; },
    remove: node => node.remove(),
    insert(node, parent, anchor) {
      node.remove();
      parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, node);
      node.parent = parent;
    },
  });
  const root = new Node('root');
  const app = renderer.createApp(component, props);
  for (const [name, stub] of Object.entries(stubs)) app.component(name, stub);
  app.mount(root);
  return { root, unmount: () => app.unmount() };
}

export const primitive = (tag: string) => vue.defineComponent({ setup: (_, { slots }) => () => vue.h(tag, slots.default?.()) });
