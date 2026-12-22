/**
 * 样式表（src/index.css）里几处显示修正的静态检查。渲染测试只看得到类名和行内样式，看不到样式表，这几处就照样式表和
 * Timeline.tsx 的源码查：
 *
 * 1. 14:30 的线（.tl-latest）下端不压刻度的钟点：线从轴上方几像素画起（Timeline.tsx 的行内 top），高度由样式表定，
 *    下端不低于钟点那一行的上沿（Timeline.tsx 的 tickY）；线仍然穿过轴。
 * 2. 任务单里淡显的行（还不知道摘牌的请勿打扰房、做完的房间）用 --quiet，对任务单的底色 --sheet 的对比度不低于
 *    4.5:1（WCAG 2.1 AA 的正文）；这些行的任何规则都不用 --faint。挂牌那一组下面的摘牌时段那一行也用 --quiet。
 * 3. 窄屏（600 像素宽以内）上 16:00、17:00 下面的说明不写，和旗上的字一起隐藏；10:30、14:30 和休息那一段的说明不隐藏。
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
 * 10. 结算页加了全知和事后看以后（关口以后的第 2 批，2026-12-14）：成绩表三列等宽：表是 fixed 布局、占满宽度，行头一列的
 *    宽度用 em（窄屏字小一号时跟着缩），你、新手、全知三列（.st-col-side）哪条规则都不设宽度；窄屏只把表的字改小，不改
 *    布局。事后看列出的几步不显示序号、不缩进，每一步的两行各占一行，全知的打算和"正在算"用 --quiet。轨迹图上对手的线
 *    新手和全知样式一样：每条带 .is-novice 的选择器，同一条规则里都有把它换成 .is-oracle 的那一个，反过来也是。
 * 11. 时间轴贴顶以后（2026-12-14，GPT 试玩反馈）：只在够高的屏幕（min-height 560 像素）上贴，sticky、top 为 0，叠放的层
 *    比贴底的动作栏低，底色不透明；向上错开的纸色阴影和圆角一样大，纸色就是页面的底色，"怎么玩"的下外边距比阴影加焦点框
 *    宽。键盘挪动焦点时让出时间轴和动作栏：主界面中间那一块（.shift-body）的控件上写 scroll-margin，上面只在够高的屏幕上、
 *    比最高的时间轴（按 Timeline.tsx 画出来的轨道算）高，下面比量过的动作栏高；不用页面的 scroll-padding（那样一按 Tab
 *    进动作栏页面就跳到最底下）。
 * 12. 做完的房间折成一行以后（同一天）：summary 只占字的宽度（fit-content，字多时在格子里折行），手形指针，有焦点框。
 * 13. 本机成绩和复制挑战（关口以后的第 3 批，同一天）：结算页按钮那一行里，复制挑战和复制链接跟着前面三个按钮排，外面那一层
 *    .copy-link 不生成盒子（display: contents），提示锚在整行按钮下面、左右和这一行对齐（.st-actions 是定位的祖先）。
 *    "你的记录"最后一句和首页上次成绩下面的小字用 --quiet，首页上次成绩那一句用强调色，对 --sheet 都不低于 4.5:1（两处的
 *    底色都是 --sheet）；这几句都用 text-wrap: pretty，不让最后一个字单独占一行。
 * 14. 动效（关口以后的第 4 批，2026-12-15）：样式表里不写过渡和动画（transition、animation 和它们的分项写法，@keyframes）。
 *    动效都由 animate.ts 用 Web Animations 放：系统设了减少动态效果就不放，一点、一按键就跳到结束；写在样式表里的过渡这两样
 *    都做不到。动效末尾一帧写明了值的几样（圆点的 transform、指针的 left、方块底色的 fill-opacity、状态图标、结果句和
 *    "现在几点"标签的 opacity、休息那一段和结果句的 clip-path），样式表都不给动到的元素设，放完正好接上画出来的样子，
 *    不会最后跳一下。
 * 15. 事件的界面（2026-12-19）：时间轴从开工起给前台催房的旗留一行，最高的时间轴（周末档）变成 172 像素，第 11 条的
 *    scroll-margin-top 跟着加大；有事件要回应时动作栏高得多，另有一条只在这时加大 scroll-margin-bottom 的规则
 *    （.shift:has(.ab-prompt)），比量过的高度高。动作栏里那一块（.ab-prompt）的 opacity 由动效淡入，样式表不设（第 14 条）。
 *    选项按钮和动作按钮一个样子，键盘走到时有焦点框；抢快的选项的预览加粗、加框，不用强调色（强调色只给做对了的时刻）。
 *
 * 样式表只有顶层规则和一层 @media 或 @container（自检查这一点），解析只认这几种。真的画出来是什么样（重叠、折行、横向滚动）留给
 * npm run dev 的手动检查。
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { generate, initial, observe, PARAMS } from '../src/engine';
import { AXIS_MIN_WIDTH } from '../src/ui/outline';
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
    expect(rootColor('--quiet')).toBe('#7a756c');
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
    expect(contrast('#7a756c', '#7a756c')).toBe(1);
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

describe('窄屏上 16:00、17:00 下面的说明不写', () => {
  it('600 像素宽以内：16:00、17:00 的说明和旗上的字在同一条规则里隐藏', () => {
    const rules = rulesFor(".tl-note[data-role='targetFinish']", NARROW);
    expect(rules).toHaveLength(1);
    expect(rules[0]?.selectors).toEqual(expect.arrayContaining(['.tl-flag-word', ".tl-note[data-role='hardStop']"]));
    expect(rules[0]?.declarations.display).toBe('none');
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

describe('结算页的三列和事后看', () => {
  it('成绩表三列等宽：fixed 布局、占满宽度；行头一列的宽度用 em；三列（.st-col-side）哪条规则都不设宽度', () => {
    expect(topLevel('.st-table', 'table-layout')).toBe('fixed');
    expect(topLevel('.st-table', 'width')).toBe('100%');
    expect(topLevel('.st-col-head', 'width')).toMatch(/^\d+(?:\.\d+)?em$/);
    for (const rule of RULES.filter((each) => each.selectors.some((selector) => selector.includes('st-col-side')))) {
      expect(rule.declarations.width, rule.selectors.join(', ')).toBeUndefined();
      expect(rule.declarations['min-width'], rule.selectors.join(', ')).toBeUndefined();
      expect(rule.declarations['max-width'], rule.selectors.join(', ')).toBeUndefined();
    }
  });

  it('罚时那一格的房号另起一行（display: block），淡色用 --quiet（对 --sheet 不低于 4.5:1），窄屏上也一样', () => {
    const rooms = rulesFor('.st-pen-rooms', null);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.selectors).toEqual(['.st-pen-rooms']);
    expect(rooms[0]?.declarations).toEqual({ display: 'block', color: 'var(--quiet)' });
    expect(contrast(rootColor('--quiet'), rootColor('--sheet'))).toBeGreaterThanOrEqual(4.5);
    expect(rulesFor('.st-pen-rooms').filter((rule) => rule.media !== null)).toEqual([]);
  });

  it('强制下班那一句另起一行、只在空格处换行（keep-all）：三列时一格五六十像素宽，按字拆会拆成"17:00 起强 / 制下班"', () => {
    const forced = rulesFor('.st-forced', null);
    expect(forced).toHaveLength(1);
    expect(forced[0]?.selectors).toEqual(['.st-forced']);
    expect(forced[0]?.declarations.display).toBe('block');
    expect(forced[0]?.declarations['word-break']).toBe('keep-all');
    // keep-all 放不下时靠格子的 overflow-wrap 拆开，不撑破格子。
    const wrap = rulesFor('.st-table td', null).map((rule) => rule.declarations['overflow-wrap']);
    expect(wrap.filter((value) => value !== undefined)).toEqual(['break-word']);
    expect(rulesFor('.st-forced').filter((rule) => rule.media !== null)).toEqual([]);
  });

  it('窄屏上表的字小一号（13 像素），不改布局，也不给行头一列另设宽度', () => {
    const narrow = rulesFor('.st-table', NARROW);
    expect(narrow).toHaveLength(1);
    expect(narrow[0]?.declarations).toEqual({ 'font-size': '13px' });
    expect(pixels(narrow[0]?.declarations['font-size'] ?? '')).toBeLessThan(pixels(topLevel('.st-table', 'font-size')));
    expect(rulesFor('.st-col-head').filter((rule) => rule.media !== null)).toEqual([]);
  });

  it('事后看列出的几步：不显示序号、不缩进；每一步两行各占一行；全知的打算和"正在算"用 --quiet（对 --sheet 不低于 4.5:1）', () => {
    expect(topLevel('.st-moments', 'list-style')).toBe('none');
    expect(topLevel('.st-moments', 'padding')).toBe('0');
    expect(topLevel('.st-moments', 'margin')).toBe('0');
    const lines = rulesFor('.st-moment-did', null);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.selectors).toEqual(['.st-moment-did', '.st-moment-advice']);
    expect(lines[0]?.declarations.display).toBe('block');
    expect(topLevel('.st-hs-pending', 'color')).toBe('var(--quiet)');
    const advice = rulesFor('.st-moment-advice', null).map((rule) => rule.declarations.color).filter((color) => color !== undefined);
    expect(advice).toEqual(['var(--quiet)']);
    expect(contrast(rootColor('--quiet'), rootColor('--sheet'))).toBeGreaterThanOrEqual(4.5);
    for (const selector of ['.st-moments', '.st-moment-did', '.st-moment-advice']) {
      expect(rulesFor(selector).filter((rule) => rule.media !== null), selector).toEqual([]);
    }
  });

  it('对手的线新手和全知样式一样：每条 .is-novice 的选择器在同一条规则里都有 .is-oracle 的那一个，反过来也是', () => {
    const rival = RULES.filter((rule) => rule.selectors.some((selector) => /\.is-(novice|oracle)\b/.test(selector)));
    expect(rival.length).toBeGreaterThanOrEqual(6);
    for (const rule of rival) {
      for (const selector of rule.selectors) {
        if (selector.includes('.is-novice')) expect(rule.selectors, selector).toContain(selector.replaceAll('.is-novice', '.is-oracle'));
        if (selector.includes('.is-oracle')) expect(rule.selectors, selector).toContain(selector.replaceAll('.is-oracle', '.is-novice'));
      }
    }
    for (const mark of ['.rm-line', '.rm-key-line']) {
      const [line] = rulesFor(`${mark}.is-oracle`);
      expect(line?.declarations['stroke-dasharray'], mark).toBeDefined();
      expect(line?.declarations.stroke, mark).toBe('var(--accent)');
    }
  });
});

describe('时间轴贴在屏幕顶上', () => {
  const TALL = '(min-height: 560px)';
  /** 有事件要回应时加大 scroll-margin-bottom 的那一条规则的选择器（第 15 条）。 */
  const PROMPTED = '.shift:has(.ab-prompt) .shift-body *';
  /** 焦点框伸出控件多远（偏移加宽）。主界面的焦点框都是偏移 2、宽 2，以"怎么玩"的 summary 那一条为准。 */
  const RING = '.shift-guide > summary:focus-visible';
  const ringReach = (): number =>
    pixels(topLevel(RING, 'outline-offset')) + pixels(topLevel(RING, 'outline').split(' ')[0] ?? '');

  it('够高的屏幕上贴顶：sticky、top 为 0，叠放的层比贴底的动作栏低；底色是顶层写的 --sheet，不透明', () => {
    const [rule, ...others] = rulesFor('.timeline', TALL);
    expect(others).toEqual([]);
    expect(rule?.declarations).toMatchObject({ position: 'sticky', top: '0' });
    const layer = Number(rule?.declarations['z-index']);
    expect(layer).toBeGreaterThan(0);
    expect(layer).toBeLessThan(Number(topLevel('.action-bar', 'z-index')));
    expect(topLevel('.timeline', 'background')).toBe('var(--sheet)');
    // 只有够高的屏幕贴：顶层和别的 @media 里的 .timeline 都不设 position。
    const elsewhere = RULES.filter((other) => other.selectors.includes('.timeline') && other.media !== TALL);
    expect(elsewhere.filter((other) => 'position' in other.declarations)).toEqual([]);
  });

  it('向上错开的纸色阴影和圆角一样大，贴住时盖住从两个圆角外面滚过去的东西；纸色就是页面的底色', () => {
    const shadow = rulesFor('.timeline', TALL)[0]?.declarations['box-shadow'];
    expect(shadow).toBe(`0 -${topLevel('.timeline', 'border-radius')} 0 var(--paper)`);
    expect(topLevel('body', 'background')).toBe('var(--paper)');
  });

  it('"怎么玩"收着时，summary 的焦点框露在阴影上面："怎么玩"的下外边距比向上错开的阴影加焦点框（偏移加宽）宽', () => {
    // ShiftScreen 里"怎么玩"紧挨在时间轴上面，阴影落在它的下外边距里。
    const shadow = pixels(topLevel('.timeline', 'border-radius'));
    const [, , bottom = ''] = topLevel('.shift-guide', 'margin').split(' ');
    expect(pixels(bottom)).toBeGreaterThan(shadow + ringReach());
  });

  it('焦点挪到平面图、任务单里的控件上时让出时间轴：scroll-margin-top 只在够高的屏幕上，比最高的时间轴高出一个焦点框', () => {
    const [rule, ...others] = rulesFor('.shift-body *', TALL);
    expect(others).toEqual([]);
    const margin = pixels(rule?.declarations['scroll-margin-top'] ?? '');
    // 时间轴的高：Timeline.tsx 画出来的轨道（tl-track 的 height）加上下内边距和上下边框。轨道多高只看旗分几行：贵宾的旗
    // 开工时就定了，催房的旗那一行开工就留着（timelineModel.ts 开头第 5 条），整班不变，所以每档取开工时的 View。
    const px = (value: string): number => (value === '0' ? 0 : pixels(value));
    const [padTop = '', , padBottom = padTop] = topLevel('.timeline', 'padding').split(' ');
    const border = pixels(topLevel('.timeline', 'border').split(' ')[0] ?? '');
    const heights = TIERS.map((tier) => {
      const world = generate('style-timeline', PARAMS[tier]);
      const html = renderToStaticMarkup(createElement(Timeline, { view: observe(world, initial(world)), params: world.params }));
      const track = /class="tl-track" style="height:(\d+)px"/.exec(html)?.[1];
      if (track === undefined) throw new Error(`${tier}：时间轴里找不到轨道的高`);
      return Number(track) + px(padTop) + px(padBottom) + 2 * border;
    });
    // 自检：标准、紧档两面贵宾旗分两行，周末档三面分三行，都再加留给催房的一行：152、152、172 像素（2026-12-14 在
    // npm run dev 里量的是没有催房那一行时的 132、132、152）。
    expect(heights).toEqual([152, 152, 172]);
    expect(margin).toBeGreaterThanOrEqual(Math.max(...heights) + ringReach());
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
    // 2026-12-20 在 375 宽的屏幕上量的：上一步的结果三句、"有事件要先回应"、失物的说明两行、后面还有一件、两个选项按钮，
    // 332 像素。焦点框也要露出来。
    expect(prompted).toBeGreaterThanOrEqual(332 + ringReach());
    expect(prompted).toBeGreaterThan(pixels(rulesFor('.shift-body *', null)[0]?.declarations['scroll-margin-bottom'] ?? ''));
    const top = pixels(rulesFor('.shift-body *', TALL)[0]?.declarations['scroll-margin-top'] ?? '');
    expect(top + prompted).toBeLessThan(560);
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

  it('"你的记录"最后一句和首页上次成绩下面的小字用 --quiet，上次成绩那一句用强调色，对 --sheet 都不低于 4.5:1', () => {
    expect(topLevel('.st-record-note', 'color')).toBe('var(--quiet)');
    expect(topLevel('.home-record-note', 'color')).toBe('var(--quiet)');
    expect(topLevel('.home-record-line', 'color')).toBe('var(--accent)');
    // 底色：结算页旁边那一栏和首页的派房单都是 --sheet。
    expect(topLevel('.st-side', 'background')).toBe('var(--sheet)');
    expect(topLevel('.home-sheet', 'background')).toBe('var(--sheet)');
    expect(contrast(rootColor('--quiet'), rootColor('--sheet'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rootColor('--accent'), rootColor('--sheet'))).toBeGreaterThanOrEqual(4.5);
  });

  it('"你的记录"的几句和首页上次成绩那一句不让最后一个字单独占一行（text-wrap: pretty）', () => {
    expect(topLevel('.st-record p', 'text-wrap')).toBe('pretty');
    expect(topLevel('.home-record-line', 'text-wrap')).toBe('pretty');
  });
});

describe('动效不写在样式表里', () => {
  /** 过渡和动画的属性：简写和分项写法，带不带浏览器前缀。 */
  const MOVING = /^(?:-[a-z]+-)?(?:transition|animation)(?:-|$)/;

  /**
   * 动效末尾一帧写明了值的属性（motion.ts 的 WIPE、APPEAR、FILL 和圆点、指针的关键帧），和动到的元素：样式表给这些元素设了，
   * 放完就会从末尾一帧跳到样式表的值。transform 一并查 CSS 的 translate、rotate、scale 这几个单独的属性。
   */
  const ENDS: readonly (readonly [RegExp, readonly string[]])[] = [
    [/\.fp-you(?![\w-])/, ['transform', 'translate', 'rotate', 'scale']],
    [/\.tl-now/, ['left', 'inset', 'inset-inline', 'inset-inline-start']],
    [/\.tl-now-label/, ['opacity']],
    [/\.fp-room(?![\w-])/, ['fill-opacity', 'opacity']],
    [/\.fp-room-icon/, ['opacity']],
    [/\.ab-result/, ['opacity', 'clip-path']],
    [/\.tl-break/, ['clip-path']],
    [/\.ab-prompt(?![\w-])/, ['opacity']],
  ];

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
