/**
 * 客人留言卡的内容一致性（src/content/notes.ts、src/content/zh/notes.ts，docs/DESIGN.md 的"成败"第三节）：
 *
 * 1. 目录：编号写成"哪件事.序号"，和它的标签相同，按目录的顺序列出；每件事至少一张。
 * 2. 落款和线索说得通：没有房间的事（送毛巾、没给人开门）落款是哪一层或者前台，不写哪间房，也不列线索；退了房的房间报修，客人
 *    已经走了，落款不是那间房。
 * 3. 覆盖：照生成的世界数出每件事会碰到哪几种线索的房间，每一种都有卡能给，每张卡也都有用得上的时候。
 * 4. 每种语言的正文齐全：键的集合和目录的编号相同，正文不为空。类型检查已经逐个键提示，这里防类型断言绕过去。
 * 5. 写作规矩里能机器检查的部分（zh/notes.ts 开头），每种语言每一张都查：两三句、不超过多少字、句末用句号、不夸人、不讲道理、
 *    写当天的事、不责怪人、破折号和 emoji、故事线的物件，写到孩子、开会的只给那种线索的房间；客人请你稍后再来的、听到淋浴声的
 *    不写你走开了、去做别的（人可能就在门口等着）；没管失物的和登记了的开头一样。
 *    规则表按 Language 写成 Record，阶段 3 加 en 时不补规则就过不了类型检查。真实的人名、品牌，和规则没说的事写没写成规则
 *    说过的样子，仍然靠人工审稿。
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { LANGUAGES, NOTE_IDS, NOTES, noteTags, PACKS, type Language, type NoteDeed, type NoteId } from '../src/content';
import { generate, PARAMS, type Clue } from '../src/engine';
import { TIERS } from './helpers/play';

/** 编号的格式：哪件事.序号，序号是从 1 起的正整数。 */
const ID_PATTERN = /^(?<deed>[A-Za-z]+)\.(?<serial>[1-9]\d*)$/;

/** 每件事发生在哪儿：某一间房（room），还是只知道在哪一层（floor）。加了新的一件事，这里不补类型检查就报错。 */
const WHERE: Readonly<Record<NoteDeed, 'room' | 'floor'>> = {
  towels: 'floor',
  wallet: 'room',
  item: 'room',
  walletLeft: 'room',
  itemLeft: 'room',
  impostor: 'floor',
  askedLater: 'room',
  shower: 'room',
  repair: 'room',
  vip: 'room',
  rush: 'room',
};
const DEEDS = Object.keys(WHERE).filter((name): name is NoteDeed => Object.hasOwn(WHERE, name));

/** 退房房的线索（params 的 departureClues）；其余是续住的。 */
const LEFT: readonly string[] = Object.keys(PARAMS.standard.departureClues);

describe('留言卡的目录', () => {
  it('每个编号都是"哪件事.序号"，和它的标签相同，按目录的顺序列出', () => {
    expect(NOTE_IDS.length).toBeGreaterThan(0);
    expect(NOTE_IDS).toEqual(Object.keys(NOTES));
    for (const id of NOTE_IDS) {
      const groups = ID_PATTERN.exec(id)?.groups;
      if (groups === undefined) throw new Error(`编号 ${id} 不是"哪件事.序号"`);
      expect(groups.deed, id).toBe(noteTags(id).deed);
      expect(noteTags(id), id).toEqual(NOTES[id]);
    }
  });

  it('每件事至少一张', () => {
    expect(DEEDS).toHaveLength(11);
    const written = new Set(NOTE_IDS.map((id) => noteTags(id).deed));
    expect(DEEDS.filter((deed) => !written.has(deed))).toEqual([]);
    expect([...written].filter((deed) => !DEEDS.includes(deed))).toEqual([]);
  });

  it('只知道在哪一层的事：落款是那一层或者前台，不写哪间房；也不列线索，列了就永远给不出', () => {
    for (const id of NOTE_IDS) {
      const { deed, from, clues } = noteTags(id);
      if (WHERE[deed] === 'floor') {
        expect(['floor', 'desk'], id).toContain(from);
        expect(clues, id).toBeUndefined();
      } else {
        expect(from, id).not.toBe('floor');
      }
    }
  });

  it('退了房的房间报修：客人已经走了，不知道修没修，落款不是那间房；还住着的才由那间房写', () => {
    for (const id of NOTE_IDS.filter((each) => noteTags(each).deed === 'repair')) {
      const { from, clues = [] } = noteTags(id);
      expect(clues.length, id).toBeGreaterThan(0);
      if (clues.some((clue) => LEFT.includes(clue))) expect(from, id).not.toBe('room');
    }
  });
});

describe('覆盖：三档各 400 个固定种子生成的世界里，每件事碰到的每一种房间', () => {
  /** 每件事碰到过的线索；只知道在哪一层的事没有线索，记成 null。 */
  const met = new Map<NoteDeed, Set<Clue | null>>(DEEDS.map((deed) => [deed, new Set()]));

  beforeAll(() => {
    const meet = (deed: NoteDeed, clue: Clue | null): void => {
      met.get(deed)?.add(clue);
    };
    for (const tier of TIERS) {
      for (let index = 0; index < 400; index += 1) {
        const world = generate(`notes-${tier}-${index}`, PARAMS[tier]);
        const clueOf = (room: number): Clue => {
          const found = world.rooms.find((each) => each.id === room);
          if (found === undefined) throw new Error(`没有房间 ${room}`);
          return found.clue;
        };
        for (const room of world.rooms) if (room.vipDeadline !== null) meet('vip', room.clue);
        for (const event of world.events) {
          switch (event.type) {
            case 'lostProperty':
              // 登记和不管各是一件事，贵重的（钱包）和别的也分开。
              for (const deed of event.valuable ? (['wallet', 'walletLeft'] as const) : (['item', 'itemLeft'] as const)) {
                meet(deed, clueOf(event.room));
              }
              break;
            case 'maintenance':
              meet('repair', clueOf(event.room));
              break;
            case 'showerNoise':
              meet('shower', clueOf(event.room));
              break;
            case 'guestReturns':
              meet('askedLater', clueOf(event.room));
              break;
            case 'rushRequest':
              meet('rush', clueOf(event.room));
              break;
            case 'extraTowels':
              meet('towels', null);
              break;
            case 'impostor':
              meet('impostor', null);
              break;
          }
        }
      }
    }
  });

  const fits = (id: NoteId, clue: Clue | null): boolean => {
    const { clues } = noteTags(id);
    return clues === undefined || (clue !== null && clues.includes(clue));
  };

  it('每一种都至少有一张卡能给', () => {
    const missing = DEEDS.flatMap((deed) => {
      const clues = [...(met.get(deed) ?? [])];
      expect(clues.length, `${deed} 一次都没碰到`).toBeGreaterThan(0);
      return clues.filter((clue) => !NOTE_IDS.some((id) => noteTags(id).deed === deed && fits(id, clue))).map((clue) => `${deed} ${clue}`);
    });
    expect(missing).toEqual([]);
  });

  it('每张卡都有用得上的时候：它列的每一种线索都真会碰到', () => {
    for (const id of NOTE_IDS) {
      const { deed, clues } = noteTags(id);
      for (const clue of clues ?? []) expect(met.get(deed)?.has(clue), `${id} ${clue}`).toBe(true);
    }
  });
});

describe.each(LANGUAGES)('正文齐全：%s', (language) => {
  it('键的集合和目录的编号相同，正文都不为空', () => {
    const texts = PACKS[language].ui.notes;
    expect(Object.keys(texts).sort()).toEqual([...NOTE_IDS].sort());
    for (const id of NOTE_IDS) expect(texts[id].text.length, id).toBeGreaterThan(0);
  });
});

/** 一种语言的写作规矩里能机器检查的部分（见文件开头第 5 条）。 */
interface NoteRules {
  /** 最多几个码位（标点算一个）。 */
  readonly maxLength: number;
  /** 一句话的末尾，和整张卡的末尾。 */
  readonly sentenceEnd: RegExp;
  readonly lastCharacter: string;
  /** 几句，含两头。 */
  readonly sentences: readonly [min: number, max: number];
  /** 夸人的套话，讲道理的话，不是当天的事，责怪人的话。 */
  readonly praise: readonly string[];
  readonly preaching: readonly string[];
  readonly notToday: readonly string[];
  readonly blame: readonly string[];
  /** 说你走开了、去做别的的话，HERE_OR_NOT 的那几件事不能写。 */
  readonly wentAway: readonly string[];
  /** 第一周五条故事线的物件（docs/DESIGN.md 的"格式"），和 tests/content-descriptions.test.ts 的一样。 */
  readonly storyItems: readonly string[];
  /** 说出了是哪种客人的词，只能给这几种线索的房间。 */
  readonly guests: readonly { readonly words: readonly string[]; readonly clues: readonly Clue[] }[];
  /** 到第一个标点为止的开头。 */
  readonly opening: RegExp;
}

const RULES: Readonly<Record<Language, NoteRules>> = {
  zh: {
    maxLength: 40,
    sentenceEnd: /[。？！]/,
    lastCharacter: '。',
    sentences: [2, 3],
    praise: ['辛苦', '真棒', '太棒', '优秀', '专业', '周到', '贴心', '细心', '敬业', '完美', '五星', '好评', '点赞', '了不起'],
    preaching: ['应该', '必须', '道理', '做人', '学习'],
    notToday: ['昨天', '前天', '前几天', '上周', '上个月'],
    blame: ['投诉', '差评', '失望', '不负责', '竟然', '居然', '怎么能', '偷'],
    wentAway: ['走了', '走开', '离开', '先去', '去做别的', '忙别的', '别的房间', '隔壁'],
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
    guests: [
      { words: ['孩子', '宝宝', '小朋友', '儿子', '女儿'], clues: ['family', 'partyOrFamily'] },
      { words: ['电话会', '开会', '出差'], clues: ['business'] },
    ],
    opening: /^[^，。？！]+/,
  },
};

/** 写卡的是下一位住进来的客人，不是这间房任务单上的那位：说自己是谁都行。 */
const INCOMING: readonly NoteDeed[] = ['vip', 'rush'];

/** 从没进门、停下手里的活到后来做完，这中间你在哪儿日志管不着：可能去做别的了，也可能就在门口等着。 */
const HERE_OR_NOT: readonly NoteDeed[] = ['askedLater', 'shower'];

/** 破折号一类的字符（U+2012 到 U+2015、U+2E3A、U+2E3B、U+FE58、U+FE63、U+FF0D），以及连续两个连字符。 */
const DASHES = /[\u2012-\u2015\u2E3A\u2E3B\uFE58\uFE63\uFF0D]|--/u;
const EMOJI = /\p{Extended_Pictographic}/u;

/** 一张卡的正文违反了哪几条规矩，按下面的顺序列出；都没违反是空数组。 */
function problemsOf(text: string, { deed, clues }: { deed: NoteDeed; clues?: readonly Clue[] | undefined }, rules: NoteRules): string[] {
  const problems: string[] = [];
  if ([...text].length > rules.maxLength) problems.push(`超过 ${rules.maxLength} 个字`);
  if (text !== text.trim() || /[\n\r\t]/.test(text)) problems.push('首尾有空白，或者有换行、制表符');
  if (DASHES.test(text)) problems.push('有破折号');
  if (EMOJI.test(text)) problems.push('有 emoji');
  if (!text.endsWith(rules.lastCharacter)) problems.push(`句末不是 ${rules.lastCharacter}`);
  const [min, max] = rules.sentences;
  const count = text.split(rules.sentenceEnd).filter((sentence) => sentence.trim() !== '').length;
  if (count < min || count > max) problems.push(`有 ${count} 句，要 ${min} 到 ${max} 句`);
  for (const word of rules.praise) if (text.includes(word)) problems.push(`夸人的套话：${word}`);
  for (const word of rules.preaching) if (text.includes(word)) problems.push(`讲道理：${word}`);
  for (const word of rules.notToday) if (text.includes(word)) problems.push(`不是当天的事：${word}`);
  for (const word of rules.blame) if (text.includes(word)) problems.push(`责怪人：${word}`);
  for (const word of rules.storyItems) if (text.includes(word)) problems.push(`故事线的物件：${word}`);
  if (HERE_OR_NOT.includes(deed)) {
    for (const word of rules.wentAway) if (text.includes(word)) problems.push(`写你走开了：${word}`);
  }
  if (WHERE[deed] === 'room' && !INCOMING.includes(deed)) {
    for (const { words, clues: only } of rules.guests) {
      const word = words.find((each) => text.includes(each));
      const allowed = clues !== undefined && clues.every((clue) => only.includes(clue));
      if (word !== undefined && !allowed) problems.push(`写了${word}，却不只给这种客人的房间`);
    }
  }
  return problems;
}

describe.each(LANGUAGES)('写作规矩：%s', (language) => {
  const rules = RULES[language];
  const texts = PACKS[language].ui.notes;

  it.each(NOTE_IDS)('%s：长度、句数、句末、空白、破折号、emoji、套话、当天的事、故事线的物件、你在哪儿、写到的是哪种客人', (id) => {
    expect(problemsOf(texts[id].text, noteTags(id), rules)).toEqual([]);
  });

  it('同一种语言里没有两张正文相同', () => {
    const all = NOTE_IDS.map((id) => texts[id].text);
    expect(all.filter((text, index) => all.indexOf(text) !== index)).toEqual([]);
  });

  it('没管失物的每一张，都有一张登记了的开头和它一样，后面不一样', () => {
    const openingOf = (id: NoteId): string => rules.opening.exec(texts[id].text)?.[0] ?? '';
    const pairs = [
      ['walletLeft', 'wallet'],
      ['itemLeft', 'item'],
    ] as const;
    for (const [left, registered] of pairs) {
      const ids = NOTE_IDS.filter((id) => noteTags(id).deed === left);
      expect(ids.length, left).toBeGreaterThan(0);
      for (const id of ids) {
        expect(openingOf(id).length, id).toBeGreaterThan(4);
        const twins = NOTE_IDS.filter((each) => noteTags(each).deed === registered && openingOf(each) === openingOf(id));
        expect(twins.length, `${id} 的开头"${openingOf(id)}"`).toBeGreaterThan(0);
        for (const twin of twins) expect(texts[twin].text).not.toBe(texts[id].text);
      }
    }
  });
});

describe('写作规矩的检查自检', () => {
  const rules = RULES.zh;
  const wallet = { deed: 'wallet' } as const;

  it('每条规矩都抓得到违反它的正文', () => {
    expect(problemsOf('钱包找到了。我明天来取。', wallet, rules)).toEqual([]);
    expect(problemsOf(`${'一'.repeat(38)}。二。`, wallet, rules)).toEqual(['超过 40 个字']);
    expect(problemsOf(`${'一'.repeat(37)}。二。`, wallet, rules)).toEqual([]);
    expect(problemsOf(' 钱包找到了。我明天来取。', wallet, rules)).toEqual(['首尾有空白，或者有换行、制表符']);
    expect(problemsOf('钱包找到了。\n我明天来取。', wallet, rules)).toEqual(['首尾有空白，或者有换行、制表符']);
    expect(problemsOf('钱包找到了\u2014在你那儿。我明天来取。', wallet, rules)).toEqual(['有破折号']);
    expect(problemsOf('钱包找到了\u{1F45B}。我明天来取。', wallet, rules)).toEqual(['有 emoji']);
    expect(problemsOf('钱包找到了。我明天来取', wallet, rules)).toEqual(['句末不是 。']);
    expect(problemsOf('钱包找到了，我明天来取。', wallet, rules)).toEqual(['有 1 句，要 2 到 3 句']);
    expect(problemsOf('钱包找到了。还在。没少。我明天来取。', wallet, rules)).toEqual(['有 4 句，要 2 到 3 句']);
    expect(problemsOf('钱包找到了。你辛苦了。', wallet, rules)).toEqual(['夸人的套话：辛苦']);
    expect(problemsOf('钱包找到了。大家都应该这样。', wallet, rules)).toEqual(['讲道理：应该']);
    expect(problemsOf('钱包昨天丢的。谢谢你登记。', wallet, rules)).toEqual(['不是当天的事：昨天']);
    expect(problemsOf('钱包不在。我要投诉。', { deed: 'walletLeft' }, rules)).toEqual(['责怪人：投诉']);
    expect(problemsOf('蛋糕忘在桌上了。谢谢你登记。', { deed: 'item' }, rules)).toEqual(['故事线的物件：蛋糕']);
  });

  it('客人请你稍后再来的、听到淋浴声的不写你走开了；别的事照写：递完毛巾走了是真的走了', () => {
    const { wentAway } = rules;
    expect(wentAway.length).toBeGreaterThan(0);
    for (const deed of HERE_OR_NOT) {
      expect(problemsOf('我满头泡沫。谢谢你没敲门就走开了。', { deed }, rules)).toEqual(['写你走开了：走开']);
      expect(problemsOf('我满头泡沫。谢谢你先停下了。', { deed }, rules)).toEqual([]);
    }
    expect(problemsOf('架子是空的。你递进来就走了，谢谢。', { deed: 'towels' }, rules)).toEqual([]);
  });

  it('写到孩子、开会的只能给那种线索的房间；下一位住进来的客人、走廊里的客人不管', () => {
    const child = '孩子的袜子落下了。谢谢你登记。';
    expect(problemsOf(child, { deed: 'item' }, rules)).toEqual(['写了孩子，却不只给这种客人的房间']);
    expect(problemsOf(child, { deed: 'item', clues: ['partyOrFamily', 'oneNight'] }, rules)).toEqual(['写了孩子，却不只给这种客人的房间']);
    expect(problemsOf(child, { deed: 'item', clues: ['partyOrFamily'] }, rules)).toEqual([]);
    expect(problemsOf('我赶着开会。谢谢你晚点才来。', { deed: 'askedLater', clues: ['family'] }, rules)).toEqual([
      '写了开会，却不只给这种客人的房间',
    ]);
    expect(problemsOf('孩子发着烧。谢谢你先做了这间。', { deed: 'rush' }, rules)).toEqual([]);
    expect(problemsOf('孩子要洗澡。谢谢你的毛巾。', { deed: 'towels' }, rules)).toEqual([]);
  });
});
