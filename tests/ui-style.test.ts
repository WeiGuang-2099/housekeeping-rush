/**
 * 样式表（src/index.css）里几处显示修正的静态检查。渲染测试只看得到类名和行内样式，看不到样式表，这几处就照样式表和
 * Timeline.tsx 的源码查。只守会坏的地方，不逐条抄样式：
 *
 * 1. 14:30 的线（.tl-latest）下端不压刻度的钟点：线从轴上方几像素画起（Timeline.tsx 的行内 top），高度由样式表定，
 *    下端不低于钟点那一行的上沿（Timeline.tsx 的 tickY）；线仍然穿过轴。
 * 2. 任务单里淡显的行（还不知道摘牌的请勿打扰房、做完的房间）用 --quiet，对任务单的底色 --sheet 的对比度不低于
 *    4.5:1（WCAG 2.1 AA 的正文）；这些行的任何规则都不用 --faint。挂牌那一组下面的摘牌时段那一行也用 --quiet。
 * 3. 窄屏（600 像素宽以内）上 17:00 下面的说明不写，和旗上的字一起隐藏；10:30、14:30 和休息那一段的说明不隐藏。超时没做完的
 *    旗划掉的是"贵宾""催房"，窄屏上那两个字不画，换成划掉房号。车在轴的尽头时旗往里挪，不伸出框。
 * 4. 页头下面的目标那一句和动作栏里上一个动作的结果用墨色，不设淡色；改名以前的类名 ab-opened 不再出现。结果最多三句
 *    （2026-12-14 加了补完货、休息完和在门口看到的摘牌，同一天又加了做完赶上时限的贵宾房、做完最后一间）：后面几句和
 *    提示或原因都只隔 2 像素，几句读起来是一块。
 * 5. 布草车挪到旁边那一栏的最上面以后（2026-12-13），那一栏窄时标题不折成两行：标题和份数不收缩，格子那一组可以缩。
 * 6. "怎么玩"（Guide.tsx，2026-12-13）按自己的宽度排：.guide 是名为 guide 的容器；时间轴默认不显示，竖的时间表默认显示；
 *    只在 @container guide (min-width: AXIS_MIN_WIDTH 像素) 里画时间轴（outline.ts 的 FLAG_SPAN 按这个宽度定），那时竖的
 *    时间表只是看不见（clip-path），不用 display: none 或 visibility: hidden，读屏软件照样读。首页那一句一档的说明用墨色。
 * 7. "怎么玩"改成一张表以后（2026-12-14）：每行的标题竖着写，别的宽度不改回横排。
 * 8. 首页改成派房单以后（2026-12-14）：游戏名字距拉开以后仍在正中（首行缩进等于字距）；单选按钮画成方框，选中的勾用
 *    强调色，键盘走到时有焦点框；开工按钮是强调色，焦点框画在按钮里面、用白色；格子的标题用 --quiet，底色是 --sheet。
 * 9. "三种房间"每种下面列出客人类型以后（2026-12-14）：三种并排时一行跟着最高的续住房，矮的两种的方块和字仍从顶上排起
 *    （.guide-room 的 align-content: start，不然多出来的高度分给方块那一行，字就往下掉）；别的宽度不改。客人类型一种一行：
 *    名字（dt）和那一句（dd）都是行内的，那一句紧跟在名字后面，dd 不带浏览器默认的左缩进。
 * 10. 结算页（2026-12-22 改成上半一块桌面、下半两栏）：成绩表四列等宽：表是 fixed 布局、占满宽度，行头一列的宽度用 em
 *    （窄屏字小一号时跟着缩），你、老手、新手、全知四列（.st-col-side）哪条规则都不设宽度；窄屏只把表的字改小，不改布局。
 *    格子里的话只在空格处换行，放不下才拆。事后看列出的几步不显示序号、不缩进，每一步的两行各占一行。对手不管是谁都是一个
 *    样子（.is-rival）：线是虚线，点是空心的，不只靠颜色分。窄屏折成一列时，按位置摆的几块都放回去。回放和整天的图换着看时
 *    控件上面那一块一样高。下半两栏里要读的淡色字，对它底下的颜色不低于 4.5:1；考勤卡上这一班的那一行填了色，
 *    班次用墨色。
 * 11. 贴在屏幕顶上的那一块（.shift-top，赶车的那一条和时间轴；2026-12-14 只有时间轴，2026-12-22 加上那一条）：只在够高的屏幕上
 *    贴，sticky、top 为 0，叠放的层比贴底的动作栏低，底色不透明，装着它的都不设 overflow（设了就不贴了）；向上错开的纸色阴影和
 *    圆角一样大，纸色就是页面的底色，"怎么玩"的下外边距比阴影加焦点框宽。键盘挪动焦点时让出它和动作栏：主界面中间那一块
 *    （.shift-body）的控件上写 scroll-margin，上面只在够高的屏幕上、比它最高的时候（那一条照字的行高算，时间轴按 Timeline.tsx
 *    画出来的轨道算）高，下面比量过的动作栏高；不用页面的 scroll-padding（那样一按 Tab 进动作栏页面就跳到最底下）。
 * 12. 做完的房间折成一行以后（同一天）：summary 只占字的宽度（fit-content，字多时在格子里折行），手形指针，有焦点框。
 * 13. 本机成绩和复制挑战（关口以后的第 3 批，同一天）：结算页按钮那一行里，复制挑战和复制链接跟着前面三个按钮排，外面那一层
 *    .copy-link 不生成盒子（display: contents），提示锚在整行按钮下面、左右和这一行对齐（.st-actions 是定位的祖先）。
 *    首页上次成绩下面的小字用 --quiet，上次成绩那一句用强调色，对 --sheet 都不低于 4.5:1（结算页那一句见第 10 条）；这几句
 *    都用 text-wrap: pretty，不让最后一个字单独占一行。
 * 14. 动效（关口以后的第 4 批，2026-12-15）：样式表里不写过渡和动画（transition、animation 和它们的分项写法，@keyframes）。
 *    动效都由 animate.ts 用 Web Animations 放：系统设了减少动态效果就不放，一点、一按键就跳到结束；写在样式表里的过渡这两样
 *    都做不到。动效末尾一帧写明了值的几样（圆点的 transform、指针的 left、大字的钟点和把握的 opacity 这些，主界面的在 motion.ts，
 *    结算页的在 reveal.ts），样式表都不给动到的元素设，放完正好接上画出来的样子，不会最后跳一下；是哪几样另照两边的关键帧核对，
 *    不漏。要缩放的数和钟点是 inline-block，行内的元素缩放不起作用。
 * 15. 事件的界面（2026-12-19）：有事件要回应时动作栏高得多，另有一条只在这时加大 scroll-margin-bottom 的规则
 *    （.shift:has(.ab-prompt)），比量过的高度高，和贴顶时的 scroll-margin-top 加起来比贴顶的门槛矮。动作栏里那一块（.ab-prompt）
 *    的 opacity 由动效淡入，样式表不设（第 14 条）。选项按钮和动作按钮一个样子，键盘走到时有焦点框；抢快的选项的预览加粗、
 *    加框，不用强调色（强调色只给做对了的时刻）。
 * 16. 赶车的那一条（2026-12-22）：宽屏一行三样，窄屏两列、小字折到大字下面，中间那一列可以缩，不把页面撑宽。时间轴上照预想要晚的
 *    那一段是虚线，不只靠颜色分；按钟点放的线和点以那一刻居中。定成败的那扇门的牌子搭在动作栏上沿，不挪动下面的按钮。
 * 17. 强调色用在哪儿：列在一处，每条规则都对得上一样用处；加一处新的要先想清楚为什么。用到的颜色变量都有定义，写成 rgba 的强调色
 *    和 --accent 是同一个颜色。
 *
 * 样式表只有顶层规则和一层 @media 或 @container（自检查这一点），解析只认这几种。真的画出来是什么样（重叠、折行、横向滚动）留给
 * npm run dev 的手动检查。
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { generate, initial, observe, PARAMS } from '../src/engine';
import { tracksOf, type MotionPlan, type Track } from '../src/ui/motion';
import { AXIS_MIN_WIDTH } from '../src/ui/outline';
import { revealTracks, stampTracks } from '../src/ui/reveal';
import settlementSource from '../src/ui/SettlementScreen.tsx?raw';
import { Timeline } from '../src/ui/Timeline';
import timelineSource from '../src/ui/Timeline.tsx?raw';
import { TIERS } from './helpers/play';

/** 用到的 node:fs 的那一个函数。项目不装 @types/node，类型只写这一个；Node 22.3 起有 process.getBuiltinModule。 */
interface NodeFs {
  readFileSync(path: URL, encoding: 'utf8'): string;
}
const node = globalThis as unknown as { readonly process: { getBuiltinModule(id: 'node:fs'): NodeFs } };

/** 样式表的原文。Vitest 把 .css 的导入（带 ?raw 也一样）换成空字符串，所以直接从磁盘读。 */
const css = node.process.getBuiltinModule('node:fs').readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

/** 样式表里的一条规则：所在的 @media 条件（顶层为 null）、选择器（逗号分开、空白合并）和声明。 */
interface CssRule {
  readonly media: string | null;
  readonly selectors: readonly string[];
  readonly declarations: Readonly<Record<string, string>>;
}

/**
 * 解析样式表：去掉注释，按大括号切出顶层规则和 @media、@container 里的规则（@media 的 media 记条件，@container 的记整句，
 * 带 @container 和容器名）。遇到别的 @ 规则或更深的嵌套就抛错。
 */
function rulesOf(source: string): CssRule[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: CssRule[] = [];
  let media: string | null = null;
  let index = 0;
  for (;;) {
    const open = text.indexOf('{', index);
    const close = text.indexOf('}', index);
    if (close !== -1 && (open === -1 || close < open)) {
      if (media === null) throw new Error(`样式表在 ${close} 处多了一个右大括号`);
      media = null;
      index = close + 1;
      continue;
    }
    if (open === -1) break;
    const prelude = text.slice(index, open).trim().replace(/\s+/g, ' ');
    if (prelude.startsWith('@media') || prelude.startsWith('@container')) {
      if (media !== null) throw new Error('样式表里有嵌套的 @media 或 @container');
      media = prelude.startsWith('@media') ? prelude.slice('@media'.length).trim() : prelude;
      index = open + 1;
      continue;
    }
    if (prelude.startsWith('@')) throw new Error(`样式表里有不认识的 @ 规则：${prelude}`);
    const end = text.indexOf('}', open);
    const body = text.slice(open + 1, end);
    if (body.includes('{')) throw new Error(`样式表里有更深的嵌套：${prelude}`);
    const declarations: Record<string, string> = {};
    for (const declaration of body.split(';')) {
      const colon = declaration.indexOf(':');
      if (colon === -1) continue;
      declarations[declaration.slice(0, colon).trim()] = declaration.slice(colon + 1).trim();
    }
    rules.push({ media, selectors: prelude.split(',').map((selector) => selector.trim()), declarations });
    index = end + 1;
  }
  if (media !== null) throw new Error('样式表的 @media 没有收尾');
  return rules;
}

const RULES = rulesOf(css);
const NARROW = '(max-width: 600px)';
/** 结算页折成一列、主界面的任务单折到平面图下面的宽度。 */
const ONE_COLUMN = '(max-width: 820px)';

/** 选择器里带 selector 的规则（media 为 undefined 时不论在哪）。 */
function rulesFor(selector: string, media?: string | null): CssRule[] {
  return RULES.filter((rule) => rule.selectors.includes(selector) && (media === undefined || rule.media === media));
}

/** 顶层唯一一条带 selector 的规则里 property 的值。 */
function topLevel(selector: string, property: string): string {
  const rules = rulesFor(selector, null);
  expect(rules, selector).toHaveLength(1);
  const value = rules[0]?.declarations[property];
  if (value === undefined) throw new Error(`${selector} 没有写 ${property}`);
  return value;
}

/** 顶层几条规则都带 selector 时，property 最后写的值（都是一样特指的选择器，后写的算数）。 */
function lastTopLevel(selector: string, property: string): string {
  const value = rulesFor(selector, null).flatMap((rule) => rule.declarations[property] ?? []).at(-1);
  if (value === undefined) throw new Error(`${selector} 没有写 ${property}`);
  return value;
}

/** 像素数：'20px' 是 20。 */
function pixels(value: string): number {
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value);
  if (match?.[1] === undefined) throw new Error(`不是像素：${value}`);
  return Number(match[1]);
}

/** :root 里一个颜色变量的六位十六进制值。 */
function rootColor(name: string): string {
  const value = topLevel(':root', name);
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${name} 不是六位十六进制颜色：${value}`);
  return value;
}

/** WCAG 2.1 的相对亮度。 */
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.1 的对比度，1 到 21。 */
function contrast(a: string, b: string): number {
  const [high = 0, low = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** Timeline.tsx 里一个"axisY 加减几"的写法的偏移：pattern 的第一组是正负号，第二组是像素。 */
function offsetIn(pattern: RegExp): number {
  const match = pattern.exec(timelineSource);
  if (match?.[1] === undefined || match[2] === undefined) throw new Error(`Timeline.tsx 里找不到 ${pattern}`);
  return (match[1] === '-' ? -1 : 1) * Number(match[2]);
}

describe('解析样式表（自检）', () => {
  it('只有顶层规则和一层 @media 或 @container；认得出 :root 的颜色、.tl-latest、窄屏里的规则和容器查询里的规则', () => {
    expect(RULES.length).toBeGreaterThan(100);
    expect(rootColor('--quiet')).toBe('#736e65');
    expect(rulesFor('.tl-latest', null)).toHaveLength(1);
    expect(rulesFor('.tl-flag-word', NARROW)).toHaveLength(1);
    expect(() => rulesOf('a { color: red; } }')).toThrow('多了一个右大括号');
    expect(() => rulesOf('@media (x) { @media (y) { a { color: red; } } }')).toThrow('嵌套的 @media');
    expect(() => rulesOf('@supports (x) { a { color: red; } }')).toThrow('不认识的 @ 规则');
    expect(() => rulesOf('@media (x) { @container g (y) { a { color: red; } } }')).toThrow('嵌套的 @media 或 @container');
    expect(() => rulesOf('@container g (x) { @media (y) { a { color: red; } } }')).toThrow('嵌套的 @media 或 @container');
    expect(rulesOf('@container g (min-width: 1px) { a { color: red; } } b { color: blue; }')).toEqual([
      { media: '@container g (min-width: 1px)', selectors: ['a'], declarations: { color: 'red' } },
      { media: null, selectors: ['b'], declarations: { color: 'blue' } },
    ]);
    expect(rulesFor('.guide-axis', `@container guide (min-width: ${AXIS_MIN_WIDTH}px)`)).toHaveLength(1);
  });

  it('对比度的算法：黑对白是 21，同色是 1；--faint 对白底约 2.5', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#736e65', '#736e65')).toBe(1);
    expect(contrast(rootColor('--faint'), '#ffffff')).toBeCloseTo(2.5, 1);
  });
});

describe('14:30 的线不压刻度的钟点', () => {
  it('线从轴上方画起、穿过轴，下端不低于钟点那一行的上沿', () => {
    const top = offsetIn(/className="tl-latest" style=\{\{[^}]*top: axisY ([-+]) (\d+)/);
    const labelTop = offsetIn(/const tickY = axisY ([-+]) (\d+);/);
    const height = pixels(topLevel('.tl-latest', 'height'));
    expect(top).toBe(-12);
    expect(labelTop).toBe(8);
    expect(top).toBeLessThan(0);
    expect(top + height).toBeGreaterThan(0);
    expect(top + height).toBeLessThanOrEqual(labelTop);
  });
});

describe('任务单里淡显的行读得清', () => {
  const dimmed = ['.ts-row.in-hung', '.ts-row.in-done', '.ts-row.in-hung .ts-fact', '.ts-row.in-done .ts-fact'];

  it('还不知道摘牌的请勿打扰房和做完的房间：整行和已知信息都用 --quiet', () => {
    for (const selector of dimmed) {
      const rules = rulesFor(selector, null);
      expect(rules, selector).toHaveLength(1);
      expect(rules[0]?.declarations.color, selector).toBe('var(--quiet)');
    }
  });

  it('--quiet 对任务单的底色 --sheet 不低于 4.5:1；任务单的底色就是 --sheet', () => {
    expect(topLevel('.task-sheet', 'background')).toBe('var(--sheet)');
    expect(contrast(rootColor('--quiet'), rootColor('--sheet'))).toBeGreaterThanOrEqual(4.5);
  });

  it('还挂着的那一组下面的摘牌时段那一行也用 --quiet（同一张表，底色是 --sheet）', () => {
    const rules = rulesFor('.ts-table .ts-lift', null);
    expect(rules).toHaveLength(1);
    expect(rules[0]?.declarations.color).toBe('var(--quiet)');
  });

  it('这些行的任何规则（含描述那一行）都不用 --faint', () => {
    const rowRules = RULES.filter((rule) =>
      rule.selectors.some((selector) => selector.startsWith('.ts-row.in-hung') || selector.startsWith('.ts-row.in-done')),
    );
    expect(rowRules.length).toBeGreaterThanOrEqual(2);
    for (const rule of rowRules) {
      expect(Object.values(rule.declarations).join(';'), rule.selectors.join(', ')).not.toContain('--faint');
    }
  });
});

describe('窄屏上 17:00 下面的说明不写', () => {
  it('600 像素宽以内：17:00 的说明（它会伸出时间轴）和旗上的字在同一条规则里隐藏', () => {
    const rules = rulesFor(".tl-note[data-role='hardStop']", NARROW);
    expect(rules).toHaveLength(1);
    expect(rules[0]?.selectors).toContain('.tl-flag-word');
    expect(rules[0]?.declarations.display).toBe('none');
  });

  it('超时没做完的旗：宽屏划掉"贵宾""催房"；窄屏上那两个字不画，换成划掉房号，不然手机上看不出超时', () => {
    const overdue = '.tl-flag.is-overdue:not(.is-done)';
    expect(topLevel(`${overdue} .tl-flag-word`, 'text-decoration')).toBe('line-through');
    expect(rulesFor(`${overdue} .mono`, NARROW).map((rule) => rule.declarations['text-decoration'])).toEqual(['line-through']);
  });

  it('窄屏上车在轴的尽头时，旗往里挪：平常以那一刻居中（-50%），挪的多过一半（Timeline.tsx 标 data-edge）', () => {
    const shift = (rule: CssRule | undefined): number => Number(/^translateX\((-?\d+)%\)$/.exec(rule?.declarations.transform ?? '')?.[1]);
    expect(shift(rulesFor('.tl-flag', null).find((rule) => 'transform' in rule.declarations))).toBe(-50);
    const inward = ".tl-flag.is-bus[data-edge='end']";
    expect(rulesFor(inward).map((rule) => rule.media)).toEqual([NARROW]);
    expect(shift(rulesFor(inward, NARROW)[0])).toBeLessThan(-50);
    expect(timelineSource).toContain("data-edge={model.end - model.bus.at < EDGE_SPAN ? 'end' : undefined}");
  });

  it('别的说明不隐藏：没有哪条规则隐藏全部说明，也没有隐藏 10:30、14:30 和休息那一段的说明', () => {
    for (const role of ['breakEarliest', 'breakLatest', 'breakTaken']) {
      expect(rulesFor(`.tl-note[data-role='${role}']`), role).toEqual([]);
    }
    for (const rule of rulesFor('.tl-note')) {
      expect(rule.declarations.display).toBeUndefined();
    }
  });
});

describe('要读的两句用墨色', () => {
  it('页头下面的目标那一句：顶层和窄屏的规则都不设颜色（跟着页面的墨色）', () => {
    expect(rulesFor('.shift-goal').length).toBeGreaterThanOrEqual(1);
    for (const rule of rulesFor('.shift-goal')) {
      expect(rule.declarations.color).toBeUndefined();
    }
    expect(topLevel('body', 'color')).toBe('var(--ink)');
  });

  it('动作栏里上一个动作的结果是墨色；改名以前的 ab-opened 不再出现', () => {
    expect(topLevel('.ab-result', 'color')).toBe('var(--ink)');
    expect(css).not.toContain('ab-opened');
  });

  it('结果的第二句、结果后面的提示或原因都紧贴着前一句（2 像素），第一句和平常的提示一样隔 10 像素；窄屏不改间距', () => {
    expect(topLevel('.ab-result + .ab-result', 'margin-top')).toBe('2px');
    expect(topLevel('.ab-result + .ab-hint', 'margin-top')).toBe('2px');
    expect(topLevel('.ab-result', 'margin')).toBe('10px 0 0');
    expect(topLevel('.ab-hint', 'margin')).toBe('10px 0 0');
    for (const selector of ['.ab-result', '.ab-result + .ab-result', '.ab-result + .ab-hint']) {
      for (const rule of rulesFor(selector).filter((each) => each.media !== null)) {
        expect(rule.declarations.margin, `${selector} ${rule.media}`).toBeUndefined();
        expect(rule.declarations['margin-top'], `${selector} ${rule.media}`).toBeUndefined();
      }
    }
  });
});

describe('布草车在窄的那一栏里不折行', () => {
  it('标题和份数不收缩，格子那一组可以缩；布草车本身不换行，窄屏也不改这几条', () => {
    expect(topLevel('.cart-title', 'flex')).toBe('none');
    expect(topLevel('.cart-count', 'flex')).toBe('none');
    expect(topLevel('.cart-cells', 'min-width')).toBe('0');
    expect(topLevel('.cart', 'display')).toBe('flex');
    for (const selector of ['.cart', '.cart-title', '.cart-count', '.cart-cells']) {
      for (const rule of rulesFor(selector)) {
        expect(rule.declarations['flex-wrap'], selector).toBeUndefined();
        if (rule.media !== null) expect(Object.keys(rule.declarations), `${selector} ${rule.media}`).toEqual([]);
      }
    }
  });
});

describe('怎么玩：宽的时候画时间轴，窄的时候是竖的时间表', () => {
  const WIDE = `@container guide (min-width: ${AXIS_MIN_WIDTH}px)`;

  it('.guide 是名为 guide 的容器，按自己的宽度排；AXIS_MIN_WIDTH 是 800', () => {
    expect(topLevel('.guide', 'container')).toBe('guide / inline-size');
    expect(AXIS_MIN_WIDTH).toBe(800);
  });

  it('默认：时间轴不显示，竖的时间表照常显示（不认识容器查询的浏览器就是这样）', () => {
    expect(topLevel('.guide-axis', 'display')).toBe('none');
    for (const rule of rulesFor('.guide-list', null)) {
      expect(rule.declarations.display).toBeUndefined();
      expect(rule.declarations.position).toBeUndefined();
    }
  });

  it(`至少 ${AXIS_MIN_WIDTH} 像素宽：画时间轴；竖的时间表只是看不见，读屏软件照样读`, () => {
    const [axis, ...moreAxis] = rulesFor('.guide-axis', WIDE);
    expect(moreAxis).toEqual([]);
    expect(axis?.declarations.display).toBe('block');
    const [list, ...moreList] = rulesFor('.guide-list', WIDE);
    expect(moreList).toEqual([]);
    expect(list?.declarations.position).toBe('absolute');
    expect(list?.declarations['clip-path']).toBe('inset(50%)');
    for (const rule of rulesFor('.guide-list')) {
      expect(rule.declarations.display, rule.media ?? '顶层').toBeUndefined();
      expect(rule.declarations.visibility, rule.media ?? '顶层').toBeUndefined();
    }
  });

  it('别的宽度不碰时间轴和竖的时间表：只有这一个宽度决定画哪一样', () => {
    const others = RULES.filter((rule) => rule.media !== null && rule.media !== WIDE);
    for (const rule of others) {
      const touches = rule.selectors.some(
        (selector) => selector.startsWith('.guide-axis') || selector.startsWith('.ga-') || selector.startsWith('.guide-list'),
      );
      expect(touches, `${rule.media} ${rule.selectors.join(', ')}`).toBe(false);
    }
  });

  it('首页那一句一档的说明不设颜色（墨色）', () => {
    expect(rulesFor('.home-note').length).toBeGreaterThanOrEqual(1);
    for (const rule of rulesFor('.home-note')) expect(rule.declarations.color).toBeUndefined();
  });
});

describe('"怎么玩"是一张表', () => {
  it('每行的标题竖着写，别的宽度不改回横排', () => {
    expect(topLevel('.guide-row > h2', 'writing-mode')).toBe('vertical-rl');
    for (const rule of rulesFor('.guide-row > h2')) expect(rule.declarations['writing-mode'] ?? 'vertical-rl').toBe('vertical-rl');
  });
});

describe('首页是一张派房单', () => {
  it('游戏名居中，字距拉开，首行缩进和字距一样多（不然整排字偏左半个字距）；窄屏只改字号', () => {
    expect(topLevel('.home-sheet h1', 'text-align')).toBe('center');
    expect(topLevel('.home-sheet h1', 'text-indent')).toBe(topLevel('.home-sheet h1', 'letter-spacing'));
    for (const rule of rulesFor('.home-sheet h1').filter((each) => each.media !== null)) {
      expect(rule.declarations['letter-spacing'], rule.media ?? '').toBeUndefined();
      expect(rule.declarations['text-indent'], rule.media ?? '').toBeUndefined();
    }
  });

  it('单选按钮画成方框：选中的勾用强调色，没选中的不显示勾；键盘走到时有焦点框', () => {
    expect(topLevel('.home-tier input', 'appearance')).toBe('none');
    expect(topLevel('.home-tier input::before', 'border')).toBe('solid var(--accent)');
    expect(topLevel('.home-tier input::before', 'visibility')).toBe('hidden');
    expect(topLevel('.home-tier input:checked::before', 'visibility')).toBe('visible');
    expect(topLevel('.home-tier input:focus-visible', 'outline')).toBe('2px solid var(--accent)');
  });

  it('开工按钮是强调色，焦点框画在按钮里面、用白色（画成强调色就和按钮混在一起）', () => {
    expect(topLevel('.home-go', 'background')).toBe('var(--accent)');
    expect(topLevel('.home-go:focus-visible', 'outline')).toBe('2px solid #fff');
    expect(pixels(topLevel('.home-go:focus-visible', 'outline-offset'))).toBeLessThan(0);
  });

  it('派房单和格子的底色是 --sheet，格子的标题用 --quiet（对 --sheet 不低于 4.5:1）', () => {
    expect(topLevel('.home-sheet', 'background')).toBe('var(--sheet)');
    const cells = rulesFor('.home-tiers', null);
    expect(cells).toHaveLength(1);
    expect(cells[0]?.declarations.background).toBe('var(--sheet)');
    const labels = rulesFor('.home-facts dt', null);
    expect(labels).toHaveLength(1);
    expect(labels[0]?.selectors).toEqual(expect.arrayContaining(['.home-label', '.home-tiers legend']));
    expect(labels[0]?.declarations.color).toBe('var(--quiet)');
    expect(contrast(rootColor('--quiet'), rootColor('--sheet'))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('"三种房间"从顶上排起', () => {
  it('.guide-room 的方块和字从顶上排，多出来的高度留在下面；别的宽度不改这两条', () => {
    expect(topLevel('.guide-room', 'align-content')).toBe('start');
    expect(topLevel('.guide-room', 'align-items')).toBe('start');
    for (const rule of rulesFor('.guide-room')) {
      expect(rule.declarations['align-content'] ?? 'start').toBe('start');
      expect(rule.declarations['align-items'] ?? 'start').toBe('start');
    }
  });

  it('客人类型一种一行：名字和那一句都是行内的，dd 不缩进；别的宽度不改', () => {
    expect(topLevel('.guide-clues dt', 'display')).toBe('inline');
    expect(topLevel('.guide-clues dd', 'display')).toBe('inline');
    expect(topLevel('.guide-clues dd', 'margin')).toBe('0');
    for (const selector of ['.guide-clues dt', '.guide-clues dd']) {
      for (const rule of rulesFor(selector)) expect(rule.declarations.display ?? 'inline').toBe('inline');
    }
  });
});

describe('结算页的四列和事后看', () => {
  it('成绩表四列等宽：fixed 布局、占满宽度；行头一列的宽度用 em；四列（.st-col-side）哪条规则都不设宽度', () => {
    expect(topLevel('.st-table', 'table-layout')).toBe('fixed');
    expect(topLevel('.st-table', 'width')).toBe('100%');
    expect(topLevel('.st-col-head', 'width')).toMatch(/^\d+(?:\.\d+)?em$/);
    for (const rule of RULES.filter((each) => each.selectors.some((selector) => selector.includes('st-col-side')))) {
      expect(rule.declarations.width, rule.selectors.join(', ')).toBeUndefined();
      expect(rule.declarations['min-width'], rule.selectors.join(', ')).toBeUndefined();
      expect(rule.declarations['max-width'], rule.selectors.join(', ')).toBeUndefined();
    }
  });

  it('格子里的话只在空格处换行（keep-all）：一格五六十像素宽，按字拆会拆成"17:00 起强 / 制下班"；放不下时才拆（break-word），不撑破格子', () => {
    const cell = rulesFor('.st-table td').filter((rule) => 'word-break' in rule.declarations || 'overflow-wrap' in rule.declarations);
    expect(cell.map((rule) => [rule.media, rule.declarations])).toEqual([[null, { 'overflow-wrap': 'break-word', 'word-break': 'keep-all' }]]);
    // 罚时的房号、强制下班那一句都另起一行，不另改换行的规矩，窄屏上也一样。
    for (const selector of ['.st-pen-rooms', '.st-forced']) {
      const rules = rulesFor(selector);
      expect(rules.map((rule) => rule.media), selector).toEqual([null]);
      expect(rules[0]?.declarations.display, selector).toBe('block');
      expect(rules[0]?.declarations['word-break'], selector).toBeUndefined();
    }
  });

  it('窄屏上表的字小一号（13 像素），不改布局，也不给行头一列另设宽度', () => {
    const narrow = rulesFor('.st-table', NARROW);
    expect(narrow).toHaveLength(1);
    expect(narrow[0]?.declarations).toEqual({ 'font-size': '13px' });
    expect(pixels(narrow[0]?.declarations['font-size'] ?? '')).toBeLessThan(pixels(topLevel('.st-table', 'font-size')));
    expect(rulesFor('.st-col-head').filter((rule) => rule.media !== null)).toEqual([]);
  });

  it('事后看列出的几步：不显示序号、不缩进；每一步两行各占一行，窄屏也不改', () => {
    expect(topLevel('.st-moments', 'list-style')).toBe('none');
    expect(topLevel('.st-moments', 'padding')).toBe('0');
    expect(topLevel('.st-moments', 'margin')).toBe('0');
    const lines = rulesFor('.st-moment-did', null);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.selectors).toEqual(['.st-moment-did', '.st-moment-advice']);
    expect(lines[0]?.declarations.display).toBe('block');
    for (const selector of ['.st-moments', '.st-moment-did', '.st-moment-advice']) {
      expect(rulesFor(selector).filter((rule) => rule.media !== null), selector).toEqual([]);
    }
  });

  it('对手不管是谁都是一个样子（.is-rival），和你不只差颜色：线是虚线，你的是实线，图例和图上一样；点和跑道前面的圆是空心的，你的是实心的', () => {
    expect(css).not.toMatch(/\.is-(?:last|veteran|novice|oracle)\b/);
    const lines = ['.rm-line', '.rm-key-line', '.race-trail'];
    const dashes = lines.map((mark) => topLevel(`${mark}.is-rival`, 'stroke-dasharray'));
    expect(new Set(dashes).size, dashes.join('；')).toBe(1);
    for (const mark of lines) {
      expect(rulesFor(`${mark}.is-you`).length, mark).toBeGreaterThan(0);
      for (const selector of [mark, `${mark}.is-you`]) {
        for (const rule of rulesFor(selector)) expect(rule.declarations['stroke-dasharray'], selector).toBeUndefined();
      }
    }
    expect([topLevel('.race-dot.is-you', 'fill'), topLevel('.race-dot.is-rival', 'fill')]).toEqual(['var(--ink)', 'var(--sheet)']);
    expect([topLevel('.race-pip', 'background'), topLevel('.race-lane.is-rival .race-pip', 'background')]).toEqual([
      'var(--ink)',
      'var(--sheet)',
    ]);
  });

  it('窄屏上半、下半都折成一列；按位置摆的几块（grid-area）同时放回去，不然会多出一列', () => {
    for (const selector of ['.st-top', '.st-details']) {
      expect(rulesFor(selector, ONE_COLUMN).map((rule) => rule.declarations['grid-template-columns']), selector).toEqual(['minmax(0, 1fr)']);
    }
    const placed = RULES.filter((rule) => rule.media === null && 'grid-area' in rule.declarations).flatMap((rule) => rule.selectors);
    expect(placed.length).toBeGreaterThan(0);
    for (const selector of placed) {
      expect(rulesFor(selector, ONE_COLUMN).map((rule) => rule.declarations['grid-area']), selector).toEqual(['auto']);
    }
  });

  it('拖进度条、看整天换着看时，控件上面的那一块（说的话，图例）一样高，宽屏窄屏都是，控件不从手指下面跳开', () => {
    for (const media of [null, NARROW]) {
      const tall = rulesFor('.race-say', media).filter((rule) => 'min-height' in rule.declarations);
      expect(tall, media ?? '顶层').toHaveLength(1);
      expect(tall[0]?.selectors, media ?? '顶层').toContain('.st-stage .rm-legend');
    }
  });

  it('下半两栏里要读的淡色字：对它底下的颜色不低于 4.5:1', () => {
    const quiet = [
      '.st-table thead th',
      '.st-table tbody th',
      '.st-pen-rooms',
      '.st-forced',
      '.st-note',
      '.st-record-note',
      '.st-hs-pending',
      '.st-moment-advice',
      '.st-rivals p',
    ];
    for (const selector of quiet) {
      const colors = rulesFor(selector, null).flatMap((rule) => rule.declarations.color ?? []);
      expect(colors, selector).toEqual(['var(--quiet)']);
    }
    // 从里往外第一个写了底色的（SettlementScreen.tsx：.settlement 里是 .st-details，里面两栏 .st-column，一栏里几个 section）。
    const under = ['.st-column > section', '.st-column', '.st-details > *', '.st-details', '.settlement', 'body']
      .flatMap((selector) => rulesFor(selector, null).flatMap((rule) => rule.declarations.background ?? []))
      .at(0);
    const name = /^var\((--[\w-]+)\)$/.exec(under ?? '')?.[1];
    if (name === undefined) throw new Error(`底色不是颜色变量：${under}`);
    expect(contrast(rootColor('--quiet'), rootColor(name)), `--quiet 对 ${name}`).toBeGreaterThanOrEqual(4.5);
  });

  it('考勤卡上这一班的那一行填了色，淡色字对它不到 4.5:1：班次那一格用墨色', () => {
    expect(contrast(rootColor('--quiet'), rootColor('--fill'))).toBeLessThan(4.5);
    const drawn = Object.assign({}, ...rulesFor('.st-card .is-now th', null).map((rule) => rule.declarations));
    expect(drawn).toEqual({ background: 'var(--fill)', color: 'var(--ink)' });
  });

  it('这一页自己的控件键盘走到时，焦点框是墨色：强调色在这一页只给对手和"再来一班"', () => {
    const rings = [
      '.st-header .sound-switch:focus-visible',
      '.st-button:focus-visible',
      '.st-actions .copy-link-button:focus-visible',
      '.st-rivals summary:focus-visible',
      '.race-scrub:focus-visible',
      '.st-stage h2:focus-visible',
      '.st-result h2:focus-visible',
    ];
    for (const selector of rings) {
      const drawn = rulesFor(selector, null).map((rule) => rule.declarations['outline-color'] ?? rule.declarations.outline);
      expect(drawn, selector).toHaveLength(1);
      expect(drawn[0], selector).toMatch(/var\(--ink\)$/);
    }
  });
});

describe('赶车的那一条和时间轴贴在屏幕顶上', () => {
  /** 贴顶的那一条规则，它的 @media 条件和门槛（像素）。 */
  const STICKY = RULES.filter((rule) => rule.selectors.includes('.shift-top') && rule.declarations.position === 'sticky');
  const TALL = STICKY[0]?.media ?? '没有贴顶的规则';
  const THRESHOLD = Number(/^\(min-height: (\d+)px\)$/.exec(TALL)?.[1]);
  /** 有事件要回应时加大 scroll-margin-bottom 的那一条规则的选择器（第 15 条）。 */
  const PROMPTED = '.shift:has(.ab-prompt) .shift-body *';
  /** 焦点框伸出控件多远（偏移加宽）。主界面的焦点框都是偏移 2、宽 2，以"怎么玩"的 summary 那一条为准。 */
  const RING = '.shift-guide > summary:focus-visible';
  const ringReach = (): number =>
    pixels(topLevel(RING, 'outline-offset')) + pixels(topLevel(RING, 'outline').split(' ')[0] ?? '');
  /** 简写的上下两边：'2px 36px 0' 是 2 和 0。 */
  const topAndBottom = (value: string): number => {
    const [top = '', , bottom = top] = value.split(' ');
    return [top, bottom].reduce((sum, side) => sum + (side === '0' ? 0 : pixels(side)), 0);
  };
  /** 边框多宽：'1px solid …' 是 1。 */
  const edge = (selector: string, property: string): number => pixels(topLevel(selector, property).split(' ')[0] ?? '');

  /**
   * 赶车的那一条多高：上下内边距、下面那条线，加上字的行高。宽屏上大字和小字排在一行，窄屏上是上下两行，旁边都是钟点和它下面的
   * 小字两行。2026-12-22 在 npm run dev 里量到宽屏是 55 像素，比这样算的多 1 像素（大字里的数是 inline-block，把那一行撑高了一点），
   * 所以多留 2 像素。
   */
  const barHeight = (media: string | null): number => {
    const own = (selector: string, property: string): string =>
      rulesFor(selector, media).flatMap((rule) => rule.declarations[property] ?? []).at(0) ?? topLevel(selector, property);
    const line = (selector: string): number => pixels(own(selector, 'line-height'));
    const clock = line('.bb-now') + line('.bb-until');
    const words = line('.bb-slack') + (media === null ? 0 : line('.bb-odds'));
    const inner = topAndBottom(own('.bus-bar', 'padding')) + Math.max(clock, words) + edge('.bus-bar', 'border-bottom');
    return Math.max(pixels(topLevel('.bus-bar', 'min-height')), inner) + 2;
  };

  it('只在够高的屏幕上贴顶：sticky、top 为 0，叠放的层比贴底的动作栏低，比页头浮出来的复制提示也低；底色是顶层写的 --sheet，不透明', () => {
    expect(STICKY).toHaveLength(1);
    expect(THRESHOLD, TALL).toBeGreaterThan(0);
    const [rule] = STICKY;
    expect(rule?.declarations.top).toBe('0');
    const layer = Number(rule?.declarations['z-index']);
    expect(layer).toBeGreaterThan(0);
    expect(layer).toBeLessThan(Number(topLevel('.action-bar', 'z-index')));
    expect(layer).toBeLessThan(Number(topLevel('.copy-link-note', 'z-index')));
    expect(topLevel('.shift-top', 'background')).toBe('var(--sheet)');
    // 矮的屏幕不贴：别处的 .shift-top 不设 position；里面的两块跟着它走，自己不贴。
    const loose = RULES.filter((other) => other !== rule && other.selectors.some((each) => ['.shift-top', '.bus-bar', '.timeline'].includes(each)));
    expect(loose.length).toBeGreaterThan(2);
    expect(loose.filter((other) => 'position' in other.declarations)).toEqual([]);
  });

  it('装着它和动作栏的都不设 overflow：设了 hidden、auto，贴着的就跟着一起滚走了', () => {
    for (const selector of ['html', 'body', '#root', '.shift', '.shift-top']) {
      for (const rule of rulesFor(selector)) {
        expect(Object.keys(rule.declarations).filter((name) => name.startsWith('overflow')), `${selector} ${rule.media}`).toEqual([]);
      }
    }
  });

  it('向上错开的纸色阴影和圆角一样大，贴住时盖住从两个圆角外面滚过去的东西；纸色就是页面的底色', () => {
    expect(STICKY[0]?.declarations['box-shadow']).toBe(`0 -${topLevel('.shift-top', 'border-radius')} 0 var(--paper)`);
    expect(topLevel('body', 'background')).toBe('var(--paper)');
  });

  it('"怎么玩"收着时，summary 的焦点框露在阴影上面："怎么玩"的下外边距比向上错开的阴影加焦点框（偏移加宽）宽', () => {
    // ShiftScreen 里"怎么玩"紧挨在它上面，阴影落在它的下外边距里。
    const shadow = pixels(topLevel('.shift-top', 'border-radius'));
    const [, , bottom = ''] = topLevel('.shift-guide', 'margin').split(' ');
    expect(pixels(bottom)).toBeGreaterThan(shadow + ringReach());
  });

  it('焦点挪到平面图、任务单里的控件上时让出贴顶的那一块：scroll-margin-top 只在够高的屏幕上，比它最高的时候高出一个焦点框', () => {
    const [rule, ...others] = rulesFor('.shift-body *', TALL);
    expect(others).toEqual([]);
    const margin = pixels(rule?.declarations['scroll-margin-top'] ?? '');
    // 时间轴的高：Timeline.tsx 画出来的轨道（tl-track 的 height）加上下内边距。轨道多高只看旗分几行：贵宾的旗和今天要赶的车开工时
    // 就定了，催房的旗那一行开工就留着（timelineModel.ts 开头第 5 条），整班不变，所以每档取开工时的 View；要赶哪班车都算上，
    // 从 15:20 到 17:20（三档量过的是 15:40 到 17:00）。窄屏只改左右的内边距。
    const heights = TIERS.map((tier) => {
      const world = generate('style-timeline', PARAMS[tier]);
      const view = observe(world, initial(world));
      const tracks = [410, 430, 450, 470, 490, 510, 530].map((line) => {
        const html = renderToStaticMarkup(createElement(Timeline, { view, params: world.params, line }));
        const track = /class="tl-track" style="height:(\d+)px"/.exec(html)?.[1];
        if (track === undefined) throw new Error(`${tier}：时间轴里找不到轨道的高`);
        return Number(track);
      });
      return Math.max(...tracks) + topAndBottom(topLevel('.timeline', 'padding'));
    });
    for (const other of rulesFor('.timeline').filter((each) => each.media !== null && 'padding' in each.declarations)) {
      expect(topAndBottom(other.declarations.padding ?? ''), other.media ?? '').toBe(topAndBottom(topLevel('.timeline', 'padding')));
    }
    // 自检：标准、紧档的两面贵宾旗和车分两行，周末档三面和车分三行，都再加留给催房的一行：轨道 126、126、146 像素，加上内边距 2 像素。
    expect(heights).toEqual([128, 128, 148]);
    for (const media of [null, NARROW]) {
      const block = barHeight(media) + Math.max(...heights) + 2 * edge('.shift-top', 'border');
      expect(margin, media ?? '宽屏').toBeGreaterThanOrEqual(block + ringReach());
    }
  });

  it('焦点挪到平面图、任务单里的控件上时让出动作栏：scroll-margin-bottom 在矮的屏幕上也有，比量过的动作栏高；不用 scroll-padding', () => {
    const [rule, ...others] = rulesFor('.shift-body *', null);
    expect(others).toEqual([]);
    // 2026-12-14 在 npm run dev 里量的（375 宽）：预览打扫一间房时动作栏最高 224 像素（14:00 去敲一间续住房），三句结果
    // 176 像素，等待的预览 174 像素。焦点框也要露出来。
    expect(pixels(rule?.declarations['scroll-margin-bottom'] ?? '')).toBeGreaterThanOrEqual(224 + ringReach());
    // 写成页面的 scroll-padding 时，动作栏自己的按钮也算被挡住，一按 Tab 进动作栏，页面就跳到最底下。
    const has = (prefix: string): CssRule[] =>
      RULES.filter((other) => Object.keys(other.declarations).some((name) => name.startsWith(prefix)));
    expect(has('scroll-padding')).toEqual([]);
    // 只写在 .shift-body 里面的元素上：时间轴、动作栏和页头不在里面（ShiftScreen.tsx）。有事件要回应时另有一条（下一条测试）。
    expect(has('scroll-margin').map((other) => other.selectors)).toEqual([
      ['.shift-body *'],
      ['.shift-body *'],
      [PROMPTED],
    ]);
  });

  it('有事件要回应时动作栏高得多：只在这时加大 scroll-margin-bottom，比量过的最高的动作栏高；和贴顶时的 scroll-margin-top 加起来比够高的屏幕矮', () => {
    const [rule, ...others] = rulesFor(PROMPTED, null);
    expect(others).toEqual([]);
    expect(Object.keys(rule?.declarations ?? {})).toEqual(['scroll-margin-bottom']);
    const prompted = pixels(rule?.declarations['scroll-margin-bottom'] ?? '');
    // 2026-12-22 在 375 宽的屏幕上量的最高的一种：定成败的那扇门揭晓以后的一句，加上那一步弹出两件事件（说明、后面还有一件、两个
    // 选项按钮），356 像素。焦点框也要露出来。
    expect(prompted).toBeGreaterThanOrEqual(356 + ringReach());
    expect(prompted).toBeGreaterThan(pixels(rulesFor('.shift-body *', null)[0]?.declarations['scroll-margin-bottom'] ?? ''));
    // 两边加起来要是不比屏幕矮，焦点挪到的控件就没有地方露出来。
    const top = pixels(rulesFor('.shift-body *', TALL)[0]?.declarations['scroll-margin-top'] ?? '');
    expect(top + prompted).toBeLessThan(THRESHOLD);
  });
});

describe('赶车的那一条和它下面的时间轴', () => {
  it('宽屏一行三样；窄屏两列，钟点占两行，小字就折到大字下面；中间那一列可以缩到比字窄（minmax(0, 1fr)），不折行的大字不把页面撑宽', () => {
    expect(topLevel('.bus-bar', 'grid-template-columns')).toBe('auto minmax(0, 1fr) auto');
    expect(topLevel('.bus-bar', 'display')).toBe('grid');
    const columns = rulesFor('.bus-bar').flatMap((rule) =>
      rule.media === null || rule.declarations['grid-template-columns'] === undefined ? [] : [[rule.media, rule.declarations['grid-template-columns']]],
    );
    expect(columns).toEqual([[NARROW, 'auto minmax(0, 1fr)']]);
    const rows = rulesFor('.bb-clock').flatMap((rule) => (rule.declarations['grid-row'] === undefined ? [] : [[rule.media, rule.declarations['grid-row']]]));
    expect(rows).toEqual([[NARROW, '1 / span 2']]);
  });

  it('照预想要晚的那一段是虚线框，够的时候是实线框：不只靠颜色分', () => {
    expect(topLevel('.tl-gap', 'border')).toContain(' solid ');
    expect(topLevel('.tl-gap.is-short', 'border')).toContain(' dashed ');
  });

  it('按钟点放的线和点以那一刻居中：宽几像素，左外边距就是负的一半（主界面的时间轴和"怎么玩"里的都是）', () => {
    const marks = RULES.flatMap((rule) => {
      const [selector = ''] = rule.selectors;
      const { width, 'margin-left': margin } = rule.declarations;
      return rule.media === null && /^\.(?:tl|ga)-/.test(selector) && /^[\d.]+px$/.test(width ?? '') ? [{ selector, width: pixels(width ?? ''), margin }] : [];
    });
    // 自检：今天要赶的车、"最早"那根线、指针、休息的最晚时刻都在里面。1 像素的细线（时限的旗杆、刻度）不挪也看不出来。
    expect(marks.map((mark) => mark.selector)).toEqual(expect.arrayContaining(['.tl-pole.is-bus', '.tl-early', '.tl-now', '.tl-latest', '.ga-latest']));
    for (const { selector, width, margin } of marks.filter((mark) => mark.width > 1)) expect(margin, selector).toBe(`${-width / 2}px`);
  });

  it('定成败的那扇门的牌子搭在动作栏上沿：绝对定位，底边在动作栏的上面，出来、收走都不挪动下面的按钮；动作栏是它定位的祖先', () => {
    expect(topLevel('.dr', 'position')).toBe('absolute');
    expect(topLevel('.dr', 'bottom')).toMatch(/^calc\(100% \+ \d+px\)$/);
    expect(topLevel('.action-bar', 'position')).toBe('sticky');
    for (const selector of ['.dr', '.action-bar']) {
      for (const rule of rulesFor(selector).filter((each) => each.media !== null)) {
        expect(rule.declarations.position, `${selector} ${rule.media}`).toBeUndefined();
        expect(rule.declarations.bottom, `${selector} ${rule.media}`).toBeUndefined();
      }
    }
  });
});

describe('强调色用在哪儿', () => {
  /** 用强调色的地方：为什么用，哪些选择器。别的地方要显眼就用墨色、粗细和虚实，强调色到处都是就不强调什么了。 */
  const USES: readonly (readonly [string, readonly (string | RegExp)[]])[] = [
    ['键盘走到的焦点框', [/:focus-visible/]],
    ['鼠标停在能点的房号上', ['.ts-pick:hover']],
    ['预览：做到几点，时间轴上的虚影', ['.bb-until.is-preview', '.tl-ghost', '.tl-ghost-range', '.tl-ghost-end']],
    ['预览：目标和走过去的路，任务单那一行', [/^\.fp-room\.is-selected/, '.fp-path', '.fp-legend-item.is-target .fp-swatch', '.ts-row.is-selected']],
    ['预览：布草车要用掉、要补上的格子', ['.cart-cell.is-use', '.cart-cell.is-refill']],
    ['预览：按下的动作按钮，确认', [".ab-button[aria-pressed='true']", ".ab-wait-option[aria-pressed='true']", '.ab-confirm']],
    ['现在：时间轴的指针，慢慢开门时走着的指针和钟点', ['.tl-now', '.tl-now-dot', '.dr-hand', '.dr-now']],
    ['照预想要晚的那一段', ['.tl-gap.is-short']],
    ['结算页：对手的线、点、填色', [/\.is-rival/]],
    ['结算页："再来一班"', ['.st-actions .st-new']],
    ['首页：你填的（打的勾、开工），上次成绩', ['.home-tier input::before', '.home-go', '.home-record-line']],
    ['"怎么玩"：今天要赶的车', [".ga-flag[data-kind='bus']", ".ga-pole[data-kind='bus']"]],
  ];
  const fits = (selector: string, wanted: string | RegExp): boolean =>
    typeof wanted === 'string' ? selector === wanted : wanted.test(selector);
  /** 写成 rgba 的强调色：和 --accent 是同一个颜色。 */
  const ACCENT_RGB = `rgba(${[1, 3, 5].map((at) => parseInt(rootColor('--accent').slice(at, at + 2), 16)).join(', ')},`;
  const accented = RULES.filter((rule) =>
    Object.entries(rule.declarations).some(([name, value]) => !name.startsWith('--') && (value.includes('var(--accent') || value.includes(ACCENT_RGB))),
  ).flatMap((rule) => rule.selectors);

  it('每一条用强调色的规则都对得上一样用处；列出来的每一处都还用着', () => {
    for (const selector of accented) {
      expect(USES.filter(([, places]) => places.some((place) => fits(selector, place))).map(([why]) => why), selector).toHaveLength(1);
    }
    for (const [why, places] of USES) {
      for (const place of places) expect(accented.some((selector) => fits(selector, place)), `${why}：${String(place)}`).toBe(true);
    }
  });

  it('填了强调色的按钮（确认、开工、再来一班）写白字，对比度不低于 4.5:1', () => {
    for (const selector of ['.ab-confirm', '.home-go', '.st-actions .st-new']) {
      expect([lastTopLevel(selector, 'background'), lastTopLevel(selector, 'color')], selector).toEqual(['var(--accent)', '#fff']);
    }
    expect(contrast(rootColor('--accent'), '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('用到的变量都在 :root 里定义了；写成 rgba 的强调色和 --accent 是同一个颜色', () => {
    const defined = new Set(rulesFor(':root', null).flatMap((rule) => Object.keys(rule.declarations)));
    const used = new Set([...css.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1] ?? ''));
    expect(used.size).toBeGreaterThan(8);
    expect([...used].filter((name) => !defined.has(name))).toEqual([]);
    expect(topLevel('.tl-gap.is-short', 'background')).toContain(ACCENT_RGB);
  });
});

describe('要回应的事件', () => {
  it('选项按钮和动作按钮写在同一条规则里（一个样子），键盘走到时和动作按钮一样有焦点框；窄屏和确认、取消一样矮一点', () => {
    const [shared, ...others] = rulesFor('.ab-option', null);
    expect(others).toEqual([]);
    expect(shared?.selectors).toContain('.ab-button');
    const [focus] = rulesFor('.ab-option:focus-visible', null);
    expect(focus?.selectors).toContain('.ab-button:focus-visible');
    expect(focus?.declarations['outline']).toBe('2px solid var(--accent)');
    expect(rulesFor('.ab-option', NARROW).some((rule) => rule.selectors.includes('.ab-confirm'))).toBe(true);
  });

  it('事件那一块用墨色的竖线和别的字分开，说明是墨色；由程序取得焦点时不画焦点框，键盘走到时才画', () => {
    expect(topLevel('.ab-prompt', 'border-left')).toBe('3px solid var(--ink)');
    expect(topLevel('.ab-prompt-text', 'color')).toBe('var(--ink)');
    expect(topLevel('.ab-prompt-text:focus', 'outline')).toBe('none');
    expect(topLevel('.ab-prompt-text:focus-visible', 'outline')).toBe('2px solid var(--ink)');
    expect(topLevel('.ab-prompt-more', 'color')).toBe('var(--quiet)');
  });

  it('抢快的选项（记违规、判负）的预览加粗、用墨色的框框起来，不用强调色', () => {
    expect(topLevel('.ab-lines.is-grave', 'font-weight')).toBe('600');
    expect(topLevel('.ab-lines.is-grave', 'border')).toBe('1.5px solid var(--ink)');
    const touched = RULES.filter((rule) => rule.selectors.some((selector) => /\.ab-prompt|\.ab-option|is-grave/.test(selector)));
    for (const rule of touched) {
      for (const value of Object.values(rule.declarations)) {
        // 焦点框照动作按钮用强调色，别的都不用。
        if (rule.selectors.includes('.ab-option:focus-visible')) continue;
        expect(value, rule.selectors.join(', ')).not.toContain('--accent');
      }
    }
  });
});

describe('做完的房间折成一行', () => {
  it('summary 只占这一行字的宽度，字多时在格子里折行（不用 max-content，那样会撑宽旁边那一栏），指针是手形；键盘走到时有焦点框', () => {
    expect(topLevel('.ts-more > summary', 'width')).toBe('fit-content');
    expect(topLevel('.ts-more > summary', 'cursor')).toBe('pointer');
    expect(topLevel('.ts-more > summary:focus-visible', 'outline')).toBe('2px solid var(--accent)');
  });
});

describe('本机成绩和复制挑战', () => {
  it('结算页的两个复制按钮跟着前面的按钮排：.st-actions 里的 .copy-link 不生成盒子；提示锚在整行按钮下面、左右对齐', () => {
    expect(topLevel('.st-actions .copy-link', 'display')).toBe('contents');
    // 不生成盒子的元素当不了定位的祖先：提示的位置按 .st-actions 算，它得是定位的。
    expect(rulesFor('.st-actions', null).some((rule) => rule.declarations['position'] === 'relative')).toBe(true);
    expect(topLevel('.st-actions .copy-link-note', 'left')).toBe('0');
    expect(topLevel('.st-actions .copy-link-note', 'right')).toBe('0');
    // 窄屏也不改回去。
    expect(rulesFor('.st-actions .copy-link', NARROW)).toEqual([]);
  });

  it('首页上次成绩那一句用强调色，下面的小字用 --quiet，对派房单的底色 --sheet 都不低于 4.5:1', () => {
    expect(topLevel('.home-record-note', 'color')).toBe('var(--quiet)');
    expect(topLevel('.home-record-line', 'color')).toBe('var(--accent)');
    expect(topLevel('.home-sheet', 'background')).toBe('var(--sheet)');
    expect(contrast(rootColor('--quiet'), rootColor('--sheet'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rootColor('--accent'), rootColor('--sheet'))).toBeGreaterThanOrEqual(4.5);
  });

  it('结算页下半几块里的话（含"你的记录"）和首页上次成绩那一句不让最后一个字单独占一行（text-wrap: pretty）', () => {
    expect(topLevel('.st-column p', 'text-wrap')).toBe('pretty');
    expect(topLevel('.home-record-line', 'text-wrap')).toBe('pretty');
  });
});

describe('动效不写在样式表里', () => {
  /** 过渡和动画的属性：简写和分项写法，带不带浏览器前缀。 */
  const MOVING = /^(?:-[a-z]+-)?(?:transition|animation)(?:-|$)/;

  /** transform 一并查 CSS 的 translate、rotate、scale 这几个单独的属性。 */
  const MOVED = ['transform', 'translate', 'rotate', 'scale'];
  /**
   * 动效末尾一帧写明了值的属性，和动到的元素（样式表里选到它的写法）：样式表给这些元素设了，放完就会从末尾一帧跳到样式表的值。
   * 上面是主界面的（motion.ts 的 WIPE、APPEAR、FILL、POP 和圆点、指针的关键帧），下面是结算页结论露出来那一下的（reveal.ts）。
   */
  const ENDS: readonly (readonly [RegExp, readonly string[]])[] = [
    [/\.fp-you(?![\w-])/, MOVED],
    [/\.tl-now/, ['left', 'inset', 'inset-inline', 'inset-inline-start']],
    [/\.bb-now/, ['opacity']],
    [/\.bb-big > b/, ['opacity', ...MOVED]],
    [/\.bb-change/, ['opacity', ...MOVED]],
    [/\.bb-odds/, ['opacity']],
    [/\.fp-room(?![\w-])/, ['fill-opacity', 'opacity']],
    [/\.fp-room-icon/, ['opacity']],
    [/\.ab-result/, ['opacity', 'clip-path']],
    [/\.tl-break/, ['clip-path']],
    [/\.ab-prompt(?![\w-])/, ['opacity']],
    [/\.race-stamp(?![\w-])/, ['opacity', ...MOVED]],
    [/\.st-result h2/, ['opacity', ...MOVED]],
    [/\.st-result (?:> )?p/, ['opacity', ...MOVED]],
    [/\.st-card-hit/, ['opacity', ...MOVED]],
    [/\.st-card-tally/, ['opacity', ...MOVED]],
    [/\.st-actions$/, ['opacity', ...MOVED]],
    [/\.gn$/, ['opacity', ...MOVED]],
    [/\.st-(?:details > \*|column)$/, ['opacity', ...MOVED]],
  ];

  /** 什么都动的一步：motion.ts 会放的每一段都在里面。加了新的一样，类型检查会在这里提醒。 */
  const EVERYTHING: MotionPlan = {
    arrive: 100,
    done: 200,
    end: 200,
    walk: [
      { point: { x: 1, y: 0 }, at: 0 },
      { point: { x: 0, y: 0 }, at: 100 },
    ],
    here: { x: 0, y: 0 },
    clock: { from: 0, arrive: 5, to: 10 },
    bar: { gap: { left: 10, width: 20, early: 10, short: false }, slack: true, odds: true },
    rest: true,
    filled: 1201,
    prompt: true,
    lines: [
      { kind: 'opened', at: 100, mark: false },
      { kind: 'called', at: 200, mark: true },
    ],
    rings: [{ room: 1201, at: 200 }],
    flags: [{ room: 1201, at: 200 }],
  };

  /** 结算页结论露出来那一下的每一段，选择器从 SettlementScreen.tsx 里读。 */
  function settlementTracks(): Track[] {
    const read = (pattern: RegExp): string => {
      const found = pattern.exec(settlementSource)?.[1];
      if (found === undefined) throw new Error(`SettlementScreen.tsx 里找不到 ${pattern}`);
      return found;
    };
    const box = { left: 0, top: 0, width: 10, height: 10 };
    const rising = [...read(/const RISING = \[([^\]]+)\]/).matchAll(/'([^']+)'/g)].map((match) => match[1] ?? '');
    const heading = { target: read(/const heading = \{ target: '([^']+)'/), from: box, to: box };
    return [...stampTracks(read(/stampTracks\('([^']+)'\)/)), ...revealTracks(heading, read(/revealTracks\(heading, '([^']+)', RISING\)/), rising)];
  }

  /** 一段动画末尾一帧写明了值的属性，换成样式表的写法；只给开头一帧的没有，末尾由浏览器接到画出来的样子。 */
  function endsOf({ keyframes }: Track): string[] {
    const last = keyframes[keyframes.length - 1];
    if (last === undefined || (keyframes.length === 1 && last['offset'] === 0)) return [];
    return Object.keys(last)
      .filter((name) => name !== 'offset')
      .map((name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`));
  }

  it('没有过渡和动画的声明，也没有 @keyframes：放不放、跳不跳到结束都由 animate.ts 管', () => {
    expect(RULES.filter((rule) => Object.keys(rule.declarations).some((name) => MOVING.test(name)))).toEqual([]);
    expect(css).not.toMatch(/@(?:-[a-z]+-)?keyframes/);
  });

  it('动效末尾一帧写明了值的属性，样式表不给动到的元素设（放完不跳一下）', () => {
    for (const [target, properties] of ENDS) {
      const touched = RULES.filter((rule) => rule.selectors.some((selector) => target.test(selector)));
      expect(touched.length, String(target)).toBeGreaterThan(0);
      for (const rule of touched) {
        for (const property of properties) expect(rule.declarations[property], `${rule.selectors.join(', ')} ${property}`).toBe(undefined);
      }
    }
  });

  it('上面查的不漏：主界面和结算页会放的每一段，末尾一帧写明了值的属性都在 ENDS 里', () => {
    const tracks = [...tracksOf(EVERYTHING), ...settlementTracks()];
    expect(tracks.filter((track) => endsOf(track).length > 0).length).toBeGreaterThan(12);
    for (const track of tracks) {
      for (const property of endsOf(track)) {
        for (const selector of track.target.split(', ')) {
          const listed = ENDS.some(([target, properties]) => target.test(selector) && properties.includes(property));
          expect(listed, `${selector} 的 ${property}`).toBe(true);
        }
      }
    }
  });

  it('要缩放的数和打上去的钟点是 inline-block：行内的元素缩放不起作用，哪个宽度都不改回去', () => {
    for (const selector of ['.bb-big > b', '.bb-change', '.st-card-hit']) {
      expect(topLevel(selector, 'display'), selector).toBe('inline-block');
      for (const rule of rulesFor(selector)) expect(rule.declarations.display ?? 'inline-block', `${selector} ${rule.media}`).toBe('inline-block');
    }
  });

  it('自检：认得出过渡、动画（含分项和前缀）和设了这些属性的规则', () => {
    const moving = ['transition', 'transition-duration', 'animation', 'animation-name', '-webkit-transition'];
    for (const name of moving) expect(MOVING.test(name), name).toBe(true);
    for (const name of ['transform', 'translate', 'clip-path', 'opacity', 'transition_x']) expect(MOVING.test(name), name).toBe(false);
    const broken = rulesOf('.fp-room.is-done rect { fill-opacity: 0.6; }\n.tl-now-dot { left: 0; }\n.fp-you circle { scale: 2; }');
    const hits = broken.filter((rule) =>
      ENDS.some(([target, properties]) =>
        rule.selectors.some((selector) => target.test(selector)) && properties.some((property) => rule.declarations[property] !== undefined),
      ),
    );
    expect(hits).toHaveLength(3);
  });
});
