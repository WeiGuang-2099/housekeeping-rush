/**
 * 语言的注册表：有哪几种语言，各自的语言包，读不出记住的语言时用哪一种。不导入 React。
 *
 * 正式的注册表是 LANGUAGE_REGISTRY，现在只有中文；阶段 3 在 LANGUAGES 里加 'en'，PACKS 不写它的语言包就过不了类型检查。
 * 注册表在运行时用 string 当编号，测试才能另造一个带测试语言包的注册表（tests/helpers/language.tsx）；
 * 正式的编号类型 Language 仍由 LANGUAGES 推出来。当前语言和切换的接口在 context.ts，记住选择的存储在 src/ui/language.ts。
 */

import type { LanguagePack } from './types';
import { zhPack } from './zh';

/** 注册表里的语言编号，按以后切换控件上的顺序。阶段 3 加 'en'。 */
export const LANGUAGES = ['zh'] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'zh';
/** 每种语言一个语言包。LANGUAGES 多了一个编号而这里没写，类型检查就报错。 */
export const PACKS: Readonly<Record<Language, LanguagePack>> = { zh: zhPack };

/** 一组可以切换的语言。正式的只有 LANGUAGE_REGISTRY；测试另造带测试语言包的（tests/helpers/language.tsx）。 */
export interface LanguageRegistry {
  /** 编号，按以后切换控件上的顺序。 */
  readonly order: readonly string[];
  readonly packs: Readonly<Record<string, LanguagePack>>;
  /** 存储里没有、读不出或者不认识时用的语言，必须在 order 里。 */
  readonly fallback: string;
}

export const LANGUAGE_REGISTRY: LanguageRegistry = { order: LANGUAGES, packs: PACKS, fallback: DEFAULT_LANGUAGE };

/** 任意值（存储里读出来的字符串、null 等）对应的语言：是 order 里的字符串就是它，否则是 fallback。 */
export function resolveLanguage(registry: LanguageRegistry, value: unknown): string {
  return typeof value === 'string' && registry.order.includes(value) ? value : registry.fallback;
}

/**
 * 编号对应的语言包。注册表里没有就抛错：说明注册表写错了，resolveLanguage 不会给出这种编号。
 * 只认注册表自己的键，不认原型链上的名字（例如 toString）。
 */
export function packOf(registry: LanguageRegistry, language: string): LanguagePack {
  const pack = Object.hasOwn(registry.packs, language) ? registry.packs[language] : undefined;
  if (pack === undefined) throw new Error(`语言包：注册表里没有语言 ${language}`);
  return pack;
}
