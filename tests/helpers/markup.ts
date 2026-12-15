/**
 * 在服务端渲染出来的 HTML 里按一小撮 CSS 选择器找元素：动效的选择器（src/ui/motion.ts）对不对得上画出来的主界面
 * （tests/ui-motion.property.test.tsx）。浏览器里放动画时按同样的选择器找（animate.ts 的 querySelectorAll），这里在 Node 里
 * 照服务端渲染的结果查一遍，选择器写错了就找不到元素，动画悄悄不放，测试抓得到。
 *
 * 只认动效用到的写法：逗号分开的几个选择器，每个是一串用 > 连起来的复合选择器（子元素），复合选择器是可选的标签名，后面跟
 * 若干个 .类名 和 [属性="值"]。别的写法（后代、相邻、伪类）抛错，免得认错了还以为找到了。
 * HTML 由 react-dom/server 画出来：标签都成对（SVG 的元素没有子元素时也写成一对），只有 HTML 的空元素（input、br 这些）
 * 和写成 /> 的不成对；注释（相邻文字之间的 <!-- -->）跳过。不成对的结束标签抛错。
 */

/** 解析出来的一个元素。 */
export interface MarkupElement {
  readonly tag: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly parent: MarkupElement | null;
  readonly children: MarkupElement[];
}

/** HTML 的空元素：没有结束标签。 */
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

const TOKEN = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>/g;
const ATTRIBUTE = /([^\s=>/]+)(?:="([^"]*)")?/g;

/** 把 HTML 解析成元素树，返回一个虚拟的根（tag 为空），文档里的元素都在它下面，按出现的顺序。 */
export function parseMarkup(html: string): MarkupElement {
  const root: MarkupElement = { tag: '', attributes: new Map(), parent: null, children: [] };
  let current = root;
  for (const match of html.matchAll(TOKEN)) {
    const [, closing, opening, rawAttributes, selfClosing] = match;
    if (closing !== undefined) {
      if (current.tag !== closing.toLowerCase()) throw new Error(`HTML：</${closing}> 对不上 <${current.tag}>`);
      current = current.parent ?? root;
      continue;
    }
    if (opening === undefined) continue;
    const attributes = new Map<string, string>();
    for (const attribute of (rawAttributes ?? '').matchAll(ATTRIBUTE)) {
      if (attribute[1] !== undefined) attributes.set(attribute[1], unescape(attribute[2] ?? ''));
    }
    const element: MarkupElement = { tag: opening.toLowerCase(), attributes, parent: current, children: [] };
    current.children.push(element);
    if (selfClosing !== '/' && !VOID.has(element.tag)) current = element;
  }
  if (current !== root) throw new Error(`HTML：<${current.tag}> 没有结束`);
  return root;
}

/** 复合选择器：可选的标签名、几个类名和几个属性的值。 */
interface Compound {
  readonly tag: string | null;
  readonly classes: readonly string[];
  readonly attributes: readonly (readonly [string, string])[];
}

const COMPOUND = /^([a-z][\w-]*)?((?:\.[\w-]+|\[[\w-]+="[^"]*"\])*)$/;
const PART = /\.([\w-]+)|\[([\w-]+)="([^"]*)"\]/g;

/** 解析一个复合选择器；不认的写法抛错。 */
function compoundOf(text: string): Compound {
  const match = COMPOUND.exec(text);
  if (match === null || text === '') throw new Error(`选择器：不认识 ${JSON.stringify(text)}`);
  const classes: string[] = [];
  const attributes: [string, string][] = [];
  for (const part of (match[2] ?? '').matchAll(PART)) {
    if (part[1] !== undefined) classes.push(part[1]);
    else if (part[2] !== undefined) attributes.push([part[2], part[3] ?? '']);
  }
  return { tag: match[1] ?? null, classes, attributes };
}

function matches(element: MarkupElement, compound: Compound): boolean {
  if (compound.tag !== null && element.tag !== compound.tag) return false;
  const classes = (element.attributes.get('class') ?? '').split(/\s+/);
  return (
    compound.classes.every((name) => classes.includes(name)) &&
    compound.attributes.every(([name, value]) => element.attributes.get(name) === value)
  );
}

/** element 合不合一串用 > 连起来的复合选择器（最后一个对 element 自己，前面的依次对父元素）。 */
function matchesChain(element: MarkupElement, chain: readonly Compound[]): boolean {
  let node: MarkupElement | null = element;
  for (let index = chain.length - 1; index >= 0; index--) {
    const compound = chain[index];
    if (node === null || node.tag === '' || compound === undefined || !matches(node, compound)) return false;
    node = node.parent;
  }
  return true;
}

/** 文档里合 selector 的全部元素，按出现的顺序，不重复（同 querySelectorAll）。 */
export function selectAll(root: MarkupElement, selector: string): MarkupElement[] {
  const chains = selector.split(',').map((one) => {
    const parts = one.trim().split('>').map((part) => part.trim());
    if (parts.some((part) => /\s/.test(part))) throw new Error(`选择器：只认 > 连起来的写法，${JSON.stringify(one)}`);
    return parts.map(compoundOf);
  });
  const found: MarkupElement[] = [];
  const visit = (element: MarkupElement): void => {
    if (element.tag !== '' && chains.some((chain) => matchesChain(element, chain))) found.push(element);
    for (const child of element.children) visit(child);
  };
  visit(root);
  return found;
}

/** 属性值里的几种转义（react-dom/server 会转义 & < > " '）。 */
function unescape(value: string): string {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}
