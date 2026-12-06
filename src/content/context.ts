/**
 * 当前语言的 React context 和两个 hook。src/content 里只有这个文件导入 React；入口 index.ts 转出这里的两个 hook，
 * 别的语言包文件既不导入这里，也不导入入口，所以不依赖 React（tests/ui-boundary.test.ts 检查）。context 的值由
 * src/ui/language.ts 的 languageState 造出，由 src/ui/LanguageProvider.tsx 提供，存储和 document 这些浏览器 API 都在 src/ui。
 *
 * 组件一律经 useText() 取当前语言的界面文字（名字、导入的地方 '../content' 和返回类型都和加 context 以前一样）。
 * 它是 hook，只在组件里调用；不是组件的纯函数（src/ui/format.ts）收 t: UiText，由组件把 useText() 的结果传进去。
 */

import { createContext, useContext } from 'react';
import { DEFAULT_LANGUAGE, LANGUAGE_REGISTRY, packOf } from './languages';
import type { LanguagePack, UiText } from './types';

/** 当前语言和切换的接口。 */
export interface LanguageState {
  /** 当前语言的编号。 */
  readonly language: string;
  /** 能切换到的语言（注册表的 order），阶段 3 的切换控件用。 */
  readonly languages: readonly string[];
  /** 当前语言的全部文字。 */
  readonly pack: LanguagePack;
  /** 切换到 language 并记住；不认识的编号什么也不做。 */
  readonly setLanguage: (language: string) => void;
}

/** 没套 Provider 时用默认语言，也不能切换。渲染测试大多不套 Provider，照样画出中文。 */
export const LanguageContext = createContext<LanguageState>({
  language: DEFAULT_LANGUAGE,
  languages: LANGUAGE_REGISTRY.order,
  pack: packOf(LANGUAGE_REGISTRY, DEFAULT_LANGUAGE),
  setLanguage: () => undefined,
});

/** 当前语言的界面文字。它是 hook，只在组件里调用。 */
export function useText(): UiText {
  return useContext(LanguageContext).pack.ui;
}

/** 当前语言和切换的接口。 */
export function useLanguage(): LanguageState {
  return useContext(LanguageContext);
}
