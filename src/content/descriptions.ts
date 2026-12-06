/**
 * 房间描述的目录：每条描述的编号和标签，和语言无关（docs/DESIGN.md 的"写作规范"和"格式"）。正文按语言分开写，
 * 中文在 zh/descriptions.ts，形状是 types.ts 的 UiText.descriptions，哪种语言漏写一条类型检查就报错。
 *
 * 1. 编号写成"房型.线索.档位.序号"，例如 stayover.family.disaster.2。房型只有 departure 和 stayover 两种：
 *    请勿打扰房摘了牌、开了门以后就是一间续住房，用续住房的描述。序号从 1 起，删掉一条不用重新编号。
 *    编号和标签一致由 tests/content-descriptions.test.ts 检查。编号不存进任何地方（世界每次都按种子重新生成），
 *    改了标签就跟着改编号，各语言的键由类型检查逐个提示。
 * 2. 标签（引擎的 DescriptionTags）只用房型、线索、脏乱档位三样：开门时和脏乱档位一起揭晓，不比它多透露任何东西。
 * 3. 交给 generate 的是 GENERAL_POOL（src/ui/shift.ts 的 startShift 传进去），generate 按标签等概率挑一条
 *    （src/engine/generate.ts 开头第 5 条）。一组（标签相同的条目）里条目的先后和条数决定挑到哪一条，改了只影响这一组的房间。
 * 4. 现在是通用内容包的 27 条草稿：21 个组合（退房 3 种线索、续住 4 种线索，各乘 3 档）每个至少一条，
 *    每班预计出现约一间以上的六个组合各两条。每个组合都有条目，所以开过门的房间一定看得到描述。
 * 5. 以后的故事线描述另放一张表 STORY_DESCRIPTIONS，编号写成 story.客人.星期，标签照写；DescriptionId 改成两张表编号的并集，
 *    每种语言都得写这些正文。故事线描述不进 GENERAL_POOL，不参加随机抽，由剧本指定给哪间房（阶段 3）。
 */

import type { DescriptionEntry, DescriptionTags } from '../engine';

/** 通用内容包（docs/DESIGN.md 的"文本量"），每日班次按标签抽。对象字面量的键重复会报 TS1117，所以编号天然不重复。 */
export const GENERAL_DESCRIPTIONS = {
  'departure.oneNight.tidy.1': { kind: 'departure', clue: 'oneNight', mess: 'tidy' },
  'departure.oneNight.tidy.2': { kind: 'departure', clue: 'oneNight', mess: 'tidy' },
  'departure.oneNight.normal.1': { kind: 'departure', clue: 'oneNight', mess: 'normal' },
  'departure.oneNight.normal.2': { kind: 'departure', clue: 'oneNight', mess: 'normal' },
  'departure.oneNight.disaster.1': { kind: 'departure', clue: 'oneNight', mess: 'disaster' },
  'departure.threeNightsPlus.tidy.1': { kind: 'departure', clue: 'threeNightsPlus', mess: 'tidy' },
  'departure.threeNightsPlus.normal.1': { kind: 'departure', clue: 'threeNightsPlus', mess: 'normal' },
  'departure.threeNightsPlus.disaster.1': { kind: 'departure', clue: 'threeNightsPlus', mess: 'disaster' },
  'departure.partyOrFamily.tidy.1': { kind: 'departure', clue: 'partyOrFamily', mess: 'tidy' },
  'departure.partyOrFamily.normal.1': { kind: 'departure', clue: 'partyOrFamily', mess: 'normal' },
  'departure.partyOrFamily.disaster.1': { kind: 'departure', clue: 'partyOrFamily', mess: 'disaster' },
  'stayover.business.tidy.1': { kind: 'stayover', clue: 'business', mess: 'tidy' },
  'stayover.business.tidy.2': { kind: 'stayover', clue: 'business', mess: 'tidy' },
  'stayover.business.normal.1': { kind: 'stayover', clue: 'business', mess: 'normal' },
  'stayover.business.normal.2': { kind: 'stayover', clue: 'business', mess: 'normal' },
  'stayover.business.disaster.1': { kind: 'stayover', clue: 'business', mess: 'disaster' },
  'stayover.tourist.tidy.1': { kind: 'stayover', clue: 'tourist', mess: 'tidy' },
  'stayover.tourist.normal.1': { kind: 'stayover', clue: 'tourist', mess: 'normal' },
  'stayover.tourist.normal.2': { kind: 'stayover', clue: 'tourist', mess: 'normal' },
  'stayover.tourist.disaster.1': { kind: 'stayover', clue: 'tourist', mess: 'disaster' },
  'stayover.family.tidy.1': { kind: 'stayover', clue: 'family', mess: 'tidy' },
  'stayover.family.normal.1': { kind: 'stayover', clue: 'family', mess: 'normal' },
  'stayover.family.disaster.1': { kind: 'stayover', clue: 'family', mess: 'disaster' },
  'stayover.family.disaster.2': { kind: 'stayover', clue: 'family', mess: 'disaster' },
  'stayover.longStay.tidy.1': { kind: 'stayover', clue: 'longStay', mess: 'tidy' },
  'stayover.longStay.normal.1': { kind: 'stayover', clue: 'longStay', mess: 'normal' },
  'stayover.longStay.disaster.1': { kind: 'stayover', clue: 'longStay', mess: 'disaster' },
} as const satisfies Readonly<Record<string, DescriptionTags>>;

/** 描述的编号。 */
export type DescriptionId = keyof typeof GENERAL_DESCRIPTIONS;

/** id 是不是目录里的编号。只认目录自己的键，不认原型链上的名字（例如 toString）。 */
export function isDescriptionId(id: string): id is DescriptionId {
  return Object.hasOwn(GENERAL_DESCRIPTIONS, id);
}

/** 全部编号，按目录的顺序。 */
export const DESCRIPTION_IDS: readonly DescriptionId[] = Object.keys(GENERAL_DESCRIPTIONS).filter(isDescriptionId);

/** 交给 generate 的通用内容包，按目录的顺序。一组里条目的先后和条数决定挑到哪一条，改了只影响这一组的房间。 */
export const GENERAL_POOL: readonly DescriptionEntry[] = DESCRIPTION_IDS.map((id) => ({ id, ...GENERAL_DESCRIPTIONS[id] }));
