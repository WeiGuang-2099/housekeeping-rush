/**
 * 测试用的语言包和存储，只在测试里用（正式构建只从 src/main.tsx 打包，碰不到这里）。
 *
 * 1. 测试语言包 TEST_UI 由 pseudoUi 按键逐层把中文的表机械地换掉：字符串换成 [路径]（例如 [taskSheet.notKnocked]），
 *    函数换成返回 [路径 参数1 参数2 ...] 的函数（参数用 String() 转，数组写成逗号隔开的形式），布尔值（描述的 draft）
 *    原样保留。中文的表以后加了键，测试语言包自动跟着有。整个文件只在 pseudoUi 的出口处用一次 as UiText，
 *    tests/ui-language.test.tsx 的自检兜底（键和中文的表逐层相同，叶子里没有中文）。
 * 2. 证明组件真的从 context 取字：用 inTestLanguage 套一层画界面，HTML 里一个中文字符都不能有，并且出现 [title] 这类标记。
 *    哪个组件绕过 context 直接用了中文的表，或者哪里写死了中文，就会画出中文。
 * 3. 存储：memoryStore 是记在 Map 里的假存储，brokenStore 读写都抛错，storeWith 是记着一种语言的 memoryStore。
 */

import type { ReactElement } from 'react';
import { PACKS, type LanguagePack, type LanguageRegistry, type UiText } from '../../src/content';
import { zhUi } from '../../src/content/zh/ui';
import { LANGUAGE_KEY } from '../../src/ui/language';
import { LanguageProvider } from '../../src/ui/LanguageProvider';
import type { KeyValueStore } from '../../src/ui/storage';

/** value 的测试版本，path 是它在表里的路径（键用点连起来）。 */
function pseudo(value: unknown, path: string): unknown {
  if (typeof value === 'string') return `[${path}]`;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'function') return (...args: unknown[]): string => `[${[path, ...args.map(String)].join(' ')}]`;
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, pseudo(child, path === '' ? key : `${path}.${key}`)]),
    );
  }
  throw new Error(`测试语言包：${path} 是不认识的值 ${String(value)}`);
}

/** 按 source 的形状造出测试用的界面文字，规则见文件开头第 1 条。 */
export function pseudoUi(source: UiText): UiText {
  return pseudo(source, '') as UiText;
}

/** 测试语言的界面文字：中文的表逐个叶子换成标记。 */
export const TEST_UI: UiText = pseudoUi(zhUi);
/** 测试语言包。语言标签 x-test 是私用的标签，不会和真的语言撞上。 */
export const TEST_PACK: LanguagePack = { htmlLang: 'x-test', ui: TEST_UI };
/** 中文加测试语言两种，默认中文。 */
export const TEST_REGISTRY: LanguageRegistry = {
  order: ['zh', 'test'],
  packs: { zh: PACKS.zh, test: TEST_PACK },
  fallback: 'zh',
};

/** 记在 Map 里的假存储，items 是它记着的全部内容。 */
export function memoryStore(items: Record<string, string> = {}): KeyValueStore & { readonly items: Map<string, string> } {
  const map = new Map(Object.entries(items));
  return {
    items: map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

/** 读写都抛错的存储：禁用了存储、存满了。 */
export const brokenStore: KeyValueStore = {
  getItem: () => {
    throw new Error('测试：存储读不出');
  },
  setItem: () => {
    throw new Error('测试：存储写不进');
  },
};

/** 记着 language 这种语言的假存储（像上次打开时选了它）。 */
export function storeWith(language: string): ReturnType<typeof memoryStore> {
  return memoryStore({ [LANGUAGE_KEY]: language });
}

/** 用测试语言画 element：测试注册表，存储里记着 test。 */
export function inTestLanguage(element: ReactElement): ReactElement {
  return (
    <LanguageProvider registry={TEST_REGISTRY} store={storeWith('test')}>
      {element}
    </LanguageProvider>
  );
}
