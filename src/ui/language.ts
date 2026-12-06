/**
 * 当前语言：开局用哪一种、切换、记住选择（"语言包结构"那一项，2026-11-25 用户定）。
 *
 * 1. 逻辑都在这里的纯函数里，存储和状态的 setter 由调用方传进来：LanguageProvider.tsx 只做接线（useState、useMemo、
 *    一个 effect），测试传假的存储和记录调用的 setter。不碰 React，也不碰 document（setDocumentLanguage 收一个对象）。
 * 2. 记住的语言存在本机存储的 LANGUAGE_KEY 下。开局时读它；没有、读不出、不认识的一律用注册表的 fallback。
 *    只有调用 setLanguage 才写存储，渲染时不写。现在正式界面上只有中文，没有调用它的控件（阶段 3 和英文一起加），
 *    所以现在不会写存储。
 * 3. 切换语言不重开这一班：班次的 reducer 在 Provider 下面，切换时不会重新挂载。
 * 4. 语言不放进网址：分享的链接按收到的人自己选的语言打开。
 */

import { packOf, resolveLanguage, type LanguagePack, type LanguageRegistry, type LanguageState } from '../content';
import { readItem, writeItem, type KeyValueStore } from './storage';

/** 记住的语言存在这个键下。GitHub Pages 上同一个账号的所有项目共用一个源，本机存储也共用，所以键带项目名。 */
export const LANGUAGE_KEY = 'housekeeping-rush.language';

/** 开局时的语言：存储里记住的那个；没有、读不出、不认识的一律给 registry.fallback。只读，不写存储。 */
export function loadLanguage(registry: LanguageRegistry, store: KeyValueStore | null): string {
  return resolveLanguage(registry, readItem(store, LANGUAGE_KEY));
}

/**
 * 切换到 next：不在 registry.order 里就返回 null，什么也不写；认识就写进存储，返回 next。
 * 写不进存储也照样切换，只是下次打开不记得。
 */
export function chooseLanguage(registry: LanguageRegistry, store: KeyValueStore | null, next: string): string | null {
  if (!registry.order.includes(next)) return null;
  writeItem(store, LANGUAGE_KEY, next);
  return next;
}

/**
 * context 的值：language、languages（registry.order）、pack（packOf）和 setLanguage。
 * setLanguage 先调 chooseLanguage，返回了编号才调 setCurrent。language 要在注册表里（loadLanguage 给的都在），否则抛错。
 */
export function languageState(
  registry: LanguageRegistry,
  store: KeyValueStore | null,
  language: string,
  setCurrent: (language: string) => void,
): LanguageState {
  return {
    language,
    languages: registry.order,
    pack: packOf(registry, language),
    setLanguage: (next) => {
      const chosen = chooseLanguage(registry, store, next);
      if (chosen !== null) setCurrent(chosen);
    },
  };
}

/** 让 <html lang> 跟着当前语言：root.lang = pack.htmlLang。正式代码传 document.documentElement，测试传普通对象。 */
export function setDocumentLanguage(root: { lang: string }, pack: LanguagePack): void {
  root.lang = pack.htmlLang;
}
