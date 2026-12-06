/**
 * 中文语言包：界面文字（./ui.ts，含 ./descriptions.ts 的房间描述）加上 <html lang> 的语言标签。
 * 在 ../languages.ts 注册。阶段 3 的英文照这个目录写一个 en/。
 */

import type { LanguagePack } from '../types';
import { zhUi } from './ui';

export const zhPack: LanguagePack = { htmlLang: 'zh-CN', ui: zhUi };
