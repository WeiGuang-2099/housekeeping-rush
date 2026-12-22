/**
 * 留言卡的目录（docs/DESIGN.md 的"成败"第三节）：每张卡的编号、为哪件事写的、落款是谁，和语言无关。正文按语言分开写，中文在
 * zh/notes.ts，哪种语言漏写一条类型检查就报错。
 *
 * 1. 编号写成"哪件事.序号"，例如 towels.2，序号从 1 起，删掉一条不用重新编号。本机存储里记着最近给过哪几张
 *    （src/ui/records.ts），所以编号改了、换了意思，最多是早一点再碰到，不会出错。
 * 2. 哪件事（NoteDeed）由界面从日志里找（src/ui/notes.ts）。正文只能写这件事能保证的：走廊里被叫住要毛巾，规则只说在哪个门口，
 *    所以落款写哪一层，不写哪间房；clues 列了线索的，只给任务单上是这几种线索的房间。
 * 3. 同一件事的几张按目录里的先后给，给过的先让开。
 */

import type { Clue } from '../engine';

/**
 * 值得有人写张卡的几件事：送了毛巾；登记了钱包、别的失物；没管钱包、没管别的失物（违规）；没给自称客人的人开门；客人回来请你
 * 晚点再来，你后来做完了；听到淋浴声没敲门，后来做完了；报了修；贵宾房早早做完；前台催的房赶上了。
 */
export type NoteDeed =
  | 'towels'
  | 'wallet'
  | 'item'
  | 'walletLeft'
  | 'itemLeft'
  | 'impostor'
  | 'askedLater'
  | 'shower'
  | 'repair'
  | 'vip'
  | 'rush';

/** 落款：那间房，那一层楼的客人，前台，工程部。 */
export type NoteFrom = 'room' | 'floor' | 'desk' | 'engineering';

/** 一张卡的标签。 */
export interface NoteTags {
  readonly deed: NoteDeed;
  readonly from: NoteFrom;
  /** 只给这几种线索的房间；不写是哪种都行。 */
  readonly clues?: readonly Clue[];
}

/** 还住着的客人的线索，和已经退房的。 */
const STAYING = ['business', 'tourist', 'family', 'longStay'] as const;
const LEFT = ['oneNight', 'threeNightsPlus', 'partyOrFamily'] as const;

export const NOTES = {
  'towels.1': { deed: 'towels', from: 'floor' },
  'towels.2': { deed: 'towels', from: 'floor' },
  'towels.3': { deed: 'towels', from: 'floor' },
  'wallet.1': { deed: 'wallet', from: 'room' },
  'wallet.2': { deed: 'wallet', from: 'room' },
  'item.1': { deed: 'item', from: 'room' },
  'item.2': { deed: 'item', from: 'room', clues: ['partyOrFamily'] },
  'item.3': { deed: 'item', from: 'room' },
  'walletLeft.1': { deed: 'walletLeft', from: 'room' },
  'walletLeft.2': { deed: 'walletLeft', from: 'room' },
  'itemLeft.1': { deed: 'itemLeft', from: 'room' },
  'itemLeft.2': { deed: 'itemLeft', from: 'room' },
  'impostor.1': { deed: 'impostor', from: 'floor' },
  'impostor.2': { deed: 'impostor', from: 'desk' },
  'askedLater.1': { deed: 'askedLater', from: 'room', clues: ['family'] },
  'askedLater.2': { deed: 'askedLater', from: 'room', clues: ['business'] },
  'askedLater.3': { deed: 'askedLater', from: 'room', clues: ['tourist', 'longStay'] },
  'shower.1': { deed: 'shower', from: 'room' },
  'shower.2': { deed: 'shower', from: 'room' },
  'repair.1': { deed: 'repair', from: 'room', clues: STAYING },
  'repair.2': { deed: 'repair', from: 'room', clues: STAYING },
  'repair.3': { deed: 'repair', from: 'engineering', clues: LEFT },
  'vip.1': { deed: 'vip', from: 'room' },
  'vip.2': { deed: 'vip', from: 'room' },
  'vip.3': { deed: 'vip', from: 'room' },
  'rush.1': { deed: 'rush', from: 'room' },
  'rush.2': { deed: 'rush', from: 'room' },
} as const satisfies Readonly<Record<string, NoteTags>>;

/** 留言卡的编号。 */
export type NoteId = keyof typeof NOTES;

/** 全部编号，按目录的顺序。 */
export const NOTE_IDS: readonly NoteId[] = Object.keys(NOTES).filter((id): id is NoteId => Object.hasOwn(NOTES, id));

/** 一张卡的标签；目录写成了常量，这里换回 NoteTags，没写 clues 的读出来是 undefined。 */
export function noteTags(id: NoteId): NoteTags {
  return NOTES[id];
}
