/**
 * 查接线的两种办法，tests/ui-app.test.tsx 和 tests/ui-settlement-render.test.tsx 共用（从 tests/ui-app.test.tsx 挪过来）：
 *
 * 1. 探针：react-dom/server 不输出事件处理函数，也不执行 effect，所以把组件当函数调（callInRender，在一个探针组件的渲染里调，
 *    组件里的 hook 才有地方挂），沿返回的元素树查属性（elementsIn、onlyElement）：按钮的 onClick 是哪个回调，子组件收到的
 *    回调是哪个。返回的元素树里，子组件只是元素，没有渲染。
 * 2. 照源码查：effect 和 useCallback、useMemo 的依赖在服务端渲染里看不到，照源码比（compact 去掉注释、空白和多行写法末尾的
 *    逗号，missingWiring 列出缺了哪几行接线）。用到的测试另有自检，把写错的样子写进源码试过，都会被抓到。
 */

import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { stripComments } from './source';

/**
 * 在一次服务端渲染里把 component 当函数调一次，返回它给出的元素树。在探针组件的渲染里调，component 里的 hook
 * （useText、useState、useReducer 这些）才有地方挂；返回的元素树里，子组件只是元素，没有渲染。
 */
export function callInRender<P>(component: (props: P) => ReactNode, props: P): ReactNode {
  const results: ReactNode[] = [];
  function Probe() {
    results.push(component(props));
    return null;
  }
  renderToStaticMarkup(<Probe />);
  if (results.length !== 1) throw new Error(`探针渲染了 ${results.length} 次`);
  return results[0];
}

/** 元素树里的全部元素，深度优先，含 node 本身。只展开 props.children，不渲染子组件。 */
export function elementsIn(node: ReactNode): ReactElement[] {
  if (Array.isArray(node)) return node.flatMap((child: ReactNode) => elementsIn(child));
  if (!isValidElement(node)) return [];
  const { children } = node.props as { readonly children?: ReactNode };
  return [node, ...elementsIn(children)];
}

/** 元素树里唯一一个类型是 type 的元素；没有或者不止一个就让测试失败。 */
export function onlyElement(node: ReactNode, type: unknown): ReactElement {
  const found = elementsIn(node).filter((element) => element.type === type);
  const [element] = found;
  if (element === undefined || found.length !== 1) throw new Error(`应当正好有一个，实际有 ${found.length} 个`);
  return element;
}

/** 元素的属性，按名字读。 */
export function propsOf(element: ReactElement): Readonly<Record<string, unknown>> {
  return element.props as Readonly<Record<string, unknown>>;
}

/** 元素树里 className 含 name 这个类名的元素，按出现的顺序。 */
export function withClass(node: ReactNode, name: string): ReactElement[] {
  return elementsIn(node).filter((element) => {
    const className = propsOf(element).className;
    return typeof className === 'string' && className.split(/\s+/).includes(name);
  });
}

/** 去掉注释、所有空白和右括号前多行写法末尾的逗号，用来比对接线，不受换行和缩进影响。 */
export function compact(source: string): string {
  return stripComments(source)
    .replace(/\s+/g, '')
    .replace(/,(?=[)\]}])/g, '');
}

/** source 里缺了哪几行接线（按 compact 以后比），没有缺的是空数组。 */
export function missingWiring(source: string, required: readonly (readonly [string, string])[]): string[] {
  const code = compact(source);
  return required.filter(([, snippet]) => !code.includes(compact(snippet))).map(([label]) => `缺少：${label}`);
}
