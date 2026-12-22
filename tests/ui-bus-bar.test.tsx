/**
 * 主界面贴顶的那一条（src/ui/BusBar.tsx），和 src/ui/format.ts 里只给它写句子的几个函数（slackText、oddsText、signed、
 * earliestSum）。说哪一班、几成、余量几分钟怎么定在 tests/ui-bus.test.ts，"最早"怎么算在 tests/ui-slack.test.ts，这里的数都是
 * 手写的；主界面把哪个 View 的那一条交给它，在主界面自己的测试里。
 *
 * 1. 大字：还经得起几分钟、照预想晚几分钟、正好、说的不是今天那班时前面写哪一班、违规了不说分钟。
 * 2. 小字：还说不准、稳了（前面还有一班有戏的，或者没有）、赶不上了（往后那班还说不准，或者已经稳了）、违规了只写要赶哪班。
 * 3. 大字的提示文字：现在几点，加上哪几项，是 0 的不写，顺序固定。
 * 4. 画出来：钟点和预览、照预想要晚时换颜色的类名、刚才变了多少（没变和违规了不画）、班次结束以后只写要赶哪班。
 * 5. 用测试语言画，一个中文都没有。
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PACKS } from '../src/content';
import type { BusBar as Bar } from '../src/ui/bus';
import { BusBar, type BusBarProps } from '../src/ui/BusBar';
import { earliestSum, oddsText, signed, slackText } from '../src/ui/format';
import type { Earliest } from '../src/ui/slack';
import { plainText, textsIn } from './helpers/bus';
import { inTestLanguage } from './helpers/language';
import { parseMarkup, selectAll } from './helpers/markup';
import { chineseIn } from './helpers/source';

const zh = PACKS.zh.ui;

/** 13:30（300）起，每一项都有，一共 146 分钟，最早 15:56（446）还完车。 */
const FULL: Earliest = { at: 446, parts: { clean: 60, walk: 12, rest: 30, restock: 5, back: 5, wait: 4, fine: 30 } };

/** 赶 16:00（450）的车，四成把握，余量 4 分钟；要改的写在 extra 里。 */
function bar(extra: Partial<Bar> = {}): Bar {
  return { line: 450, today: 'open', bus: 450, tenths: 4, slack: 4, earliest: FULL, ...extra };
}

/** 稳了：赶 16:00 的车，往前说 15:40（430），六成，照预想晚 16 分钟。 */
const SAFE_NEXT = bar({ today: 'safe', bus: 430, tenths: 6, slack: -16 });
/** 赶不上了：往后说 16:20（470），七成，余量 24 分钟。 */
const LOST = bar({ today: 'lost', bus: 470, tenths: 7, slack: 24 });
/** 违规了：余量照样算着，不说。 */
const VOID = bar({ today: 'void', tenths: 0 });

describe('大字：余量（slackText）', () => {
  it.each<[string, Bar, ReturnType<typeof slackText>]>([
    ['还有富余', bar(), { which: '', before: '还经得起耽误', number: '4', after: '分钟' }],
    ['照预想要晚，写正数', bar({ slack: -16 }), { which: '', before: '按预想要晚', number: '16', after: '分钟' }],
    ['正好，不写 0 分钟', bar({ slack: 0 }), { which: '', before: '一分钟都耽误不起了', number: '', after: '' }],
    ['说的不是今天那班：前面写哪一班', SAFE_NEXT, { which: '赶 15:40', before: '按预想要晚', number: '16', after: '分钟' }],
    ['往后的一班也写', LOST, { which: '赶 16:20', before: '还经得起耽误', number: '24', after: '分钟' }],
    ['往后的一班正好', { ...LOST, slack: 0 }, { which: '赶 16:20', before: '一分钟都耽误不起了', number: '', after: '' }],
    ['违规了：不说分钟', VOID, { which: '', before: '违规了，今天不算赶上', number: '', after: '' }],
  ])('%s', (_name, shown, expected) => {
    expect(slackText(shown, zh)).toEqual(expected);
  });
});

describe('小字：把握（oddsText）', () => {
  it.each<[string, Bar, string]>([
    ['还说不准', bar(), '赶 16:00 的车，十次里有 4 次赶得上'],
    ['稳了，前面还有一班有戏的', SAFE_NEXT, '16:00 稳了，15:40 十次里有 6 次'],
    ['稳了，前面没有', bar({ today: 'safe', tenths: 10 }), '16:00 的车稳了'],
    ['赶不上了，后一班说不准', LOST, '16:00 赶不上了，16:20 十次里有 7 次'],
    ['赶不上了，后一班稳了', bar({ today: 'lost', bus: 470, tenths: 10 }), '16:00 赶不上了，16:20 稳了'],
    ['违规了：只写要赶哪班', VOID, '今天要赶的是 16:00 的车。'],
  ])('%s', (_name, shown, text) => {
    expect(oddsText(shown, zh)).toBe(text);
  });
});

describe('刚才变了多少（signed）', () => {
  it('多了写加号，少了写真正的减号（U+2212），不是连字符', () => {
    expect([signed(12), signed(-5)]).toEqual(['+12', '\u22125']);
  });
});

describe('"最早"是怎么加出来的（earliestSum）', () => {
  it('每一项都有：先打扫、走路、休息、补货、还车，再等、罚时', () => {
    expect(earliestSum(300, FULL, zh)).toBe(
      '现在 13:30，还要打扫 60 分钟，走路 12，休息 30，补货 5，还车 5，等 4，罚时 30，最早 15:56 还完车',
    );
  });

  it('是 0 的不写', () => {
    const parts = { clean: 0, walk: 1, rest: 0, restock: 0, back: 5, wait: 0, fine: 0 };
    expect(earliestSum(300, { at: 306, parts }, zh)).toBe('现在 13:30，走路 1，还车 5，最早 13:36 还完车');
  });
});

describe('画出来（BusBar）', () => {
  function draw(props: Partial<BusBarProps> = {}): string {
    return renderToStaticMarkup(<BusBar now={300} until={null} line={450} bar={bar()} change={0} {...props} />);
  }

  it('一块有名字的区域：现在几点，大字余量，小字把握', () => {
    const html = draw();
    const [section] = selectAll(parseMarkup(html), 'section.bus-bar');
    expect(section?.attributes.get('aria-label')).toBe('今天要赶的车');
    expect(plainText(html)).toBe('13:30现在还经得起耽误4分钟赶 16:00 的车，十次里有 4 次赶得上');
  });

  it('正在预览：钟点还是现在，下面换成预览到几点', () => {
    const html = draw({ until: 332 });
    expect(textsIn(html, 'bb-now')).toEqual(['13:30']);
    expect(selectAll(parseMarkup(html), '.bb-until.is-preview')).toHaveLength(1);
    expect(plainText(html)).toContain(`13:30${zh.timeline.previewTo('14:02')}`);
    expect(selectAll(parseMarkup(draw()), '.bb-until.is-preview')).toHaveLength(0);
  });

  it('大字里数单独标出来，说的不是今天那班时前面写哪一班', () => {
    expect(textsIn(draw(), 'mono')).toEqual(['13:30', '4']);
    expect(selectAll(parseMarkup(draw()), '.bb-big > b.mono')).toHaveLength(1);
    expect(selectAll(parseMarkup(draw()), '.bb-which')).toHaveLength(0);
    const other = draw({ bar: LOST });
    expect(textsIn(other, 'bb-which')).toEqual(['赶 16:20 ']);
    expect(plainText(other)).toContain('赶 16:20 还经得起耽误24分钟16:00 赶不上了，16:20 十次里有 7 次');
  });

  it.each<[string, Bar, short: boolean]>([
    ['还有富余', bar({ slack: 1 }), false],
    ['正好', bar({ slack: 0 }), false],
    ['照预想要晚', bar({ slack: -1 }), true],
    ['违规了，哪怕还早', VOID, true],
  ])('换颜色的类名：%s', (_name, shown, short) => {
    expect(selectAll(parseMarkup(draw({ bar: shown })), '.bb-slack.is-short')).toHaveLength(short ? 1 : 0);
  });

  it('大字的提示文字：加起来的那一句，"现在"从最早倒着减回去，不是页头的钟点（开门揭晓以前页头已经到了门口）', () => {
    const [big] = selectAll(parseMarkup(draw({ now: 305 })), '.bb-slack > .bb-big');
    expect(big?.attributes.get('title')).toBe(earliestSum(300, FULL, zh));
  });

  it('刚才这一步变了多少：多了、少了各写带正负号的数，提示文字写省出还是耽误', () => {
    const more = draw({ change: 6 });
    expect(plainText(more)).toContain('分钟刚才 +6');
    expect(selectAll(parseMarkup(more), '.bb-slack > .bb-change')[0]?.attributes.get('title')).toBe('刚才这一步省出 6 分钟');
    const less = draw({ change: -18 });
    expect(plainText(less)).toContain('分钟刚才 \u221218');
    expect(selectAll(parseMarkup(less), '.bb-slack > .bb-change')[0]?.attributes.get('title')).toBe('刚才这一步耽误了 18 分钟');
  });

  it('没变、违规了：不写刚才', () => {
    expect(selectAll(parseMarkup(draw({ change: 0 })), '.bb-change')).toHaveLength(0);
    expect(selectAll(parseMarkup(draw({ bar: VOID, change: -18 })), '.bb-change')).toHaveLength(0);
  });

  it('违规了：大字只写不算赶上，小字写今天要赶哪班', () => {
    expect(plainText(draw({ bar: VOID }))).toBe('13:30现在违规了，今天不算赶上今天要赶的是 16:00 的车。');
  });

  it('班次结束以后：只写今天要赶哪班，没有余量，也不写刚才', () => {
    const html = draw({ bar: null, change: -18 });
    expect(plainText(html)).toBe('13:30现在今天要赶的是 16:00 的车。');
    expect(selectAll(parseMarkup(html), '.bb-slack')).toHaveLength(0);
  });

  it.each<[string, Partial<BusBarProps>]>([
    ['还说不准，刚才变了，正在预览', { until: 332, change: -18 }],
    ['正好', { bar: bar({ slack: 0 }) }],
    ['稳了，说前一班', { bar: SAFE_NEXT }],
    ['稳了，前面没有', { bar: bar({ today: 'safe', tenths: 10 }) }],
    ['赶不上了', { bar: LOST }],
    ['违规了', { bar: VOID }],
    ['班次结束', { bar: null }],
  ])('用测试语言画，一个中文都没有：%s', (_name, props) => {
    const element = <BusBar now={300} until={null} line={450} bar={bar()} change={6} {...props} />;
    const html = renderToStaticMarkup(inTestLanguage(element));
    expect(chineseIn(html)).toEqual([]);
    expect(html).toContain('[bus.');
  });
});
