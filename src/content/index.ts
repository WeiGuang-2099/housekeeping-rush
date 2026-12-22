/**
 * 语言包的对外入口（硬约束 8：界面文字放 src/content，不写死在组件里）。src/ui 和应用的入口只从这里导入语言包
 * （tests/ui-boundary.test.ts 检查），src/content 自己的文件不从这里导入。
 *
 * - 组件一律经 useText() 取当前语言的界面文字，经 useLanguage() 取当前语言和切换的接口（context.ts）。当前语言由
 *   src/ui/LanguageProvider.tsx 提供，记在本机存储里；没套 Provider 时是默认语言。现在只有中文，英文到阶段 3 再写。
 * - 不是组件的纯函数（例如 src/ui/format.ts）不调用 useText，由调用它的组件把文案表传进去；测试直接用 zh/ui.ts 的表，
 *   或者 tests/helpers/language.tsx 的测试语言包。
 * - 语言的注册表在 languages.ts；房间描述、留言卡的目录（编号和标签，和语言无关）在 descriptions.ts、notes.ts，正文在各语言的
 *   目录里。
 */

export type * from './types';
export { LanguageContext, useLanguage, useText, type LanguageState } from './context';
export {
  DEFAULT_LANGUAGE,
  LANGUAGE_REGISTRY,
  LANGUAGES,
  PACKS,
  packOf,
  resolveLanguage,
  type Language,
  type LanguageRegistry,
} from './languages';
export {
  DESCRIPTION_IDS,
  GENERAL_DESCRIPTIONS,
  GENERAL_POOL,
  isDescriptionId,
  type DescriptionId,
} from './descriptions';
export { NOTE_IDS, NOTES, noteTags, type NoteDeed, type NoteFrom, type NoteId, type NoteTags } from './notes';
