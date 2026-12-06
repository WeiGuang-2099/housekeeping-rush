/**
 * 提供当前语言的 context（src/content/context.ts 的 LanguageContext），套在 src/main.tsx 里、App 的外面。
 * 逻辑都在 language.ts 的纯函数里，这里只剩接线：开局用 loadLanguage 读记住的语言，useMemo 造 context 的值，
 * effect 让 <html lang> 跟着当前语言。
 *
 * react-dom/server 会执行 useState 的初始化函数和 useMemo，但不执行 effect，也不执行状态更新，所以渲染测试碰不到 document，
 * 也不会写存储。严格模式下初始化函数和 useMemo 会多调一次，只是多读一次存储。
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { LANGUAGE_REGISTRY, LanguageContext, type LanguageRegistry } from '../content';
import { languageState, loadLanguage, setDocumentLanguage } from './language';
import type { KeyValueStore } from './storage';

export interface LanguageProviderProps {
  readonly children: ReactNode;
  /** 能切换的语言，默认 LANGUAGE_REGISTRY；测试传测试注册表。 */
  readonly registry?: LanguageRegistry;
  /** 记住选择的存储，默认 null（不记）；main.tsx 传 browserStore()。 */
  readonly store?: KeyValueStore | null;
}

export function LanguageProvider({ children, registry = LANGUAGE_REGISTRY, store = null }: LanguageProviderProps) {
  const [language, setCurrent] = useState(() => loadLanguage(registry, store));
  const value = useMemo(() => languageState(registry, store, language, setCurrent), [registry, store, language]);
  useEffect(() => setDocumentLanguage(document.documentElement, value.pack), [value.pack]);
  return <LanguageContext value={value}>{children}</LanguageContext>;
}
