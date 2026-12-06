/**
 * 房间描述的内容一致性（docs/DESIGN.md 测试清单的"内容一致性"）：
 *
 * 1. 目录（src/content/descriptions.ts）：编号写成"房型.线索.档位.序号"，三段和它的标签相同，线索属于这种房型。
 * 2. 覆盖：21 个组合（退房 3 种线索、续住 4 种线索，各乘 3 档，从 params 的两张线索表列出）每个至少一条，
 *    所以开过门的房间一定有描述。现在当规矩用；以后要故意留缺口，就同时改这条测试和 docs/TASKS.md。
 * 3. 每种语言的正文齐全：键的集合和目录的编号相同，正文不为空。类型检查已经逐个键提示，这里防类型断言绕过去。
 * 4. 写作规矩里能机器检查的部分（docs/DESIGN.md 的"格式"），每种语言每一条都查。规则表按 Language 写成 Record，
 *    阶段 3 加 en 时不补规则就过不了类型检查。标签和正文是否真的一致（例如普通档写成了一团乱），词表只能挡住一部分，
 *    仍然靠人工审稿。
 * 5. 生成的世界和标签相符：三档各 1000 个固定种子，带通用内容包生成，每间房的编号都在目录里，标签和这间房的真相相符
 *    （房型，请勿打扰按续住；线索；脏乱档位）。因为全覆盖，所以没有 null；每条描述至少被挑中过一次。
 */

import { beforeAll, describe, expect, it } from 'vitest';
import {
  DESCRIPTION_IDS,
  GENERAL_DESCRIPTIONS,
  GENERAL_POOL,
  isDescriptionId,
  LANGUAGES,
  PACKS,
  type Language,
} from '../src/content';
import { generate, PARAMS, type DescriptionTags, type MessLevel, type RoomTruth, type World } from '../src/engine';
import { TIERS } from './helpers/play';

const MESS_LEVELS: readonly MessLevel[] = ['tidy', 'normal', 'disaster'];

/** 编号的格式：房型.线索.档位.序号，序号是从 1 起的正整数。 */
const ID_PATTERN = /^(?<kind>departure|stayover)\.(?<clue>[A-Za-z]+)\.(?<mess>tidy|normal|disaster)\.(?<serial>[1-9]\d*)$/;

/** 标签和这间房的真相相符：房型（请勿打扰按续住）、线索、脏乱档位。和 tests/generate-descriptions.test.ts 的一样，不调用引擎。 */
function fits(tags: DescriptionTags, room: RoomTruth): boolean {
  const kind = room.kind === 'departure' ? 'departure' : 'stayover';
  return tags.kind === kind && tags.clue === room.clue && tags.mess === room.mess;
}

/** 三档的线索表列出的全部组合：房型、线索、档位，按"房型.线索.档位"写，不重复。 */
function allCombos(): string[] {
  const combos = new Set<string>();
  for (const tier of TIERS) {
    const { departureClues, stayClues } = PARAMS[tier];
    for (const mess of MESS_LEVELS) {
      for (const clue of Object.keys(departureClues)) combos.add(`departure.${clue}.${mess}`);
      for (const clue of Object.keys(stayClues)) combos.add(`stayover.${clue}.${mess}`);
    }
  }
  return [...combos];
}

describe('描述目录', () => {
  it('每个编号都是"房型.线索.档位.序号"，三段和它的标签相同，线索属于这种房型', () => {
    expect(DESCRIPTION_IDS.length).toBeGreaterThan(0);
    for (const id of DESCRIPTION_IDS) {
      const groups = ID_PATTERN.exec(id)?.groups;
      if (groups === undefined) throw new Error(`编号 ${id} 不是"房型.线索.档位.序号"`);
      const tags = GENERAL_DESCRIPTIONS[id];
      expect([groups.kind, groups.clue, groups.mess], id).toEqual([tags.kind, tags.clue, tags.mess]);
      const clues = tags.kind === 'departure' ? PARAMS.standard.departureClues : PARAMS.standard.stayClues;
      expect(Object.hasOwn(clues, tags.clue), `${id} 的线索 ${tags.clue} 不属于 ${tags.kind}`).toBe(true);
    }
  });

  it('编号的列表和交给 generate 的内容包都按目录的顺序，标签取自目录', () => {
    expect(DESCRIPTION_IDS).toEqual(Object.keys(GENERAL_DESCRIPTIONS));
    expect(GENERAL_POOL.map((entry) => entry.id)).toEqual(DESCRIPTION_IDS);
    for (const entry of GENERAL_POOL) {
      const { id, ...tags } = entry;
      if (!isDescriptionId(id)) throw new Error(`内容包里的 ${id} 不在目录里`);
      expect(tags, id).toEqual(GENERAL_DESCRIPTIONS[id]);
    }
  });

  it('21 个组合每个至少一条，所以开过门的房间一定有描述', () => {
    const combos = allCombos();
    expect(combos).toHaveLength(21);
    const covered = new Set(GENERAL_POOL.map((entry) => `${entry.kind}.${entry.clue}.${entry.mess}`));
    expect(combos.filter((combo) => !covered.has(combo))).toEqual([]);
  });
});

describe.each(LANGUAGES)('正文齐全：%s', (language) => {
  it('键的集合和目录的编号相同，正文都不为空', () => {
    const texts = PACKS[language].ui.descriptions;
    expect(Object.keys(texts).sort()).toEqual([...DESCRIPTION_IDS].sort());
    for (const id of DESCRIPTION_IDS) expect(texts[id].text.length, id).toBeGreaterThan(0);
  });
});

/** 一种语言的写作规矩里能机器检查的部分（见文件开头第 4 条）。 */
interface DescriptionRules {
  /** 最多几个码位（标点算一个）。 */
  readonly maxLength: number;
  /** 推断和评价的词：只写看得见的物件，不替客人下结论。 */
  readonly judging: readonly string[];
  /** 只有灾难档才能用的词组。用词组，不用单字（"洒"会误伤"洒水壶"）。 */
  readonly disasterOnly: readonly string[];
  /** 第一周五条故事线的物件（docs/DESIGN.md 的"格式"），通用内容包避开它们。 */
  readonly storyItems: readonly string[];
}

const RULES: Readonly<Record<Language, DescriptionRules>> = {
  zh: {
    maxLength: 36,
    judging: ['似乎', '好像', '看来', '大概', '显然', '肯定', '一定是', '恶心', '邋遢', '糟糕', '可怕', '讨厌'],
    disasterOnly: ['满地', '撒满', '洒满', '洒在', '洒了', '狼藉', '翻倒'],
    storyItems: [
      // 1203
      '演讲稿',
      '咖啡杯',
      '西装',
      '便利贴',
      '香槟',
      '便条',
      // 1202
      '拼图',
      // 1306
      '沙子',
      '泳圈',
      '蛋糕',
      '蜡笔画',
      // 1305
      '稿纸',
      '外卖盒',
      // 1207
      '礼服',
      '请柬',
      '干花',
      '拍立得',
    ],
  },
};

/** 破折号一类的字符（U+2012 到 U+2015、U+2E3A、U+2E3B、U+FE58、U+FE63、U+FF0D），以及连续两个连字符。 */
const DASHES = /[\u2012-\u2015\u2E3A\u2E3B\uFE58\uFE63\uFF0D]|--/u;
const EMOJI = /\p{Extended_Pictographic}/u;
const ENDS_WITH_PUNCTUATION = /\p{P}$/u;

/** 一条正文违反了哪几条规矩，按下面的顺序列出；都没违反是空数组。mess 是这条描述的脏乱档位。 */
function problemsOf(text: string, mess: MessLevel, rules: DescriptionRules): string[] {
  const problems: string[] = [];
  if ([...text].length > rules.maxLength) problems.push(`超过 ${rules.maxLength} 个字`);
  if (text !== text.trim() || /[\n\r\t]/.test(text)) problems.push('首尾有空白，或者有换行、制表符');
  if (DASHES.test(text)) problems.push('有破折号');
  if (EMOJI.test(text)) problems.push('有 emoji');
  if (ENDS_WITH_PUNCTUATION.test(text)) problems.push('句末是标点');
  for (const word of rules.judging) if (text.includes(word)) problems.push(`推断或评价：${word}`);
  if (mess !== 'disaster') {
    for (const word of rules.disasterOnly) if (text.includes(word)) problems.push(`只有灾难档能写：${word}`);
  }
  for (const word of rules.storyItems) if (text.includes(word)) problems.push(`故事线的物件：${word}`);
  return problems;
}

describe.each(LANGUAGES)('写作规矩：%s', (language) => {
  const rules = RULES[language];
  const texts = PACKS[language].ui.descriptions;

  it.each(DESCRIPTION_IDS)('%s：长度、空白、破折号、emoji、句末标点、推断和评价、灾难档的词、故事线的物件', (id) => {
    expect(problemsOf(texts[id].text, GENERAL_DESCRIPTIONS[id].mess, rules)).toEqual([]);
  });

  it('同一种语言里没有两条正文相同', () => {
    const all = DESCRIPTION_IDS.map((id) => texts[id].text);
    expect(all.filter((text, index) => all.indexOf(text) !== index)).toEqual([]);
  });
});

describe('写作规矩的检查自检', () => {
  const rules = RULES.zh;

  it('每条规矩都抓得到违反它的正文', () => {
    expect(problemsOf('一'.repeat(37), 'tidy', rules)).toEqual(['超过 36 个字']);
    expect(problemsOf('一'.repeat(36), 'tidy', rules)).toEqual([]);
    expect(problemsOf(' 床上一张地图', 'tidy', rules)).toEqual(['首尾有空白，或者有换行、制表符']);
    expect(problemsOf('床上一张地图\n桌上一盒明信片', 'tidy', rules)).toEqual(['首尾有空白，或者有换行、制表符']);
    expect(problemsOf('床上一张地图\u2014桌上一盒明信片', 'tidy', rules)).toEqual(['有破折号']);
    expect(problemsOf('床上一张地图--桌上一盒明信片', 'tidy', rules)).toEqual(['有破折号']);
    expect(problemsOf('床上一张地图\u{1F5FA}', 'tidy', rules)).toEqual(['有 emoji']);
    expect(problemsOf('床上一张地图。', 'tidy', rules)).toEqual(['句末是标点']);
    expect(problemsOf('客人好像很累，床上一张地图', 'tidy', rules)).toEqual(['推断或评价：好像']);
    expect(problemsOf('地毯上撒满亮片', 'normal', rules)).toEqual(['只有灾难档能写：撒满']);
    expect(problemsOf('地毯上撒满亮片', 'disaster', rules)).toEqual([]);
    expect(problemsOf('桌上一块拼图', 'disaster', rules)).toEqual(['故事线的物件：拼图']);
  });
});

describe('生成的世界和标签相符：三档各 1000 个固定种子，带通用内容包', () => {
  let worlds: World[] = [];

  // 放在 beforeAll 里生成：generate 抛错时报在这组测试上，而不是让整个文件收集失败。
  beforeAll(() => {
    worlds = TIERS.flatMap((tier) =>
      Array.from({ length: 1000 }, (_, i) => generate(`content-${tier}-${i}`, PARAMS[tier], GENERAL_POOL)),
    );
  });

  it('每间房都有描述，编号在目录里，标签和这间房的真相相符；每条描述至少被挑中过一次', () => {
    const picked = new Set<string>();
    const wrong: string[] = [];
    for (const world of worlds) {
      for (const room of world.rooms) {
        const id = room.descriptionId;
        const label = `${world.seed} ${room.id} ${room.kind} ${room.clue} ${room.mess} -> ${id}`;
        if (id === null || !isDescriptionId(id)) {
          wrong.push(label);
          continue;
        }
        if (!fits(GENERAL_DESCRIPTIONS[id], room)) wrong.push(label);
        picked.add(id);
      }
    }
    expect(worlds).toHaveLength(3000);
    expect(wrong).toEqual([]);
    expect(DESCRIPTION_IDS.filter((id) => !picked.has(id))).toEqual([]);
  });
});
