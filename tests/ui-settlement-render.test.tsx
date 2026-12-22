/**
 * 结算页（src/ui/SettlementScreen.tsx）、事后看那一块（src/ui/HindsightBlock.tsx）和轨迹图（src/ui/RouteMap.tsx）的渲染测试：
 * 在 Node 里用 react-dom/server 渲染成 HTML 字符串，局面用 tests/helpers/settlement.ts 的，经 settle 得到结算数据，事后看经
 * hindsight 算，或者直接写一份。预期的文字从 zh/ui.ts 的表和 format.ts 取，成绩从 score 和 settle 算，坐标从 route.ts 的
 * routeOf、routeDrawing 和 floorGeometry 算，不写死。不套 LanguageProvider（中文）；用测试语言画的在
 * tests/ui-language.test.tsx。
 *
 * 1. 结算页：页头、结论（早、晚、一样，图标所在的那一节带编号的类名）、结论前面的图标（早是对勾、晚是向下的箭头、一样是
 *    等号，三种各查一次）、结论下面几句（三边的等效下班时间；遗憾值的三种写法：离全知还差、一样、比全知还早；等效下班
 *    时间怎么算；新手是谁；全知是谁）、成绩表的列（colgroup：行头一列，你、新手、全知三列）、行和格子（还完车和等效
 *    下班时间分开写，全知那一格是全知的成绩单，强制下班的说明挂在那一边，罚时的格子带房号，一类都没罚过时只有一行罚时）、
 *    表下的说明（没做完的按真相算；你收工时还挂着请勿打扰的房间不算没做完，只按你的 hungAtQuit 写，空的不写）、事后看、
 *    三个按钮加复制挑战和复制链接、两排切换（和谁比、看哪几条）、DOM 的顺序（成绩表、事后看、你的记录、按钮在轨迹图前面）。
 *    你的记录（关口以后的第 3 批，RecordBlock）：record 为 null 时不画；第一次、练习（新的最好、一样、更晚）、旧版本、
 *    没存下的几句和 format.ts 的 recordLines、recordNote 一致，放在事后看后面、按钮前面。
 * 2. 事后看的五种样子：正在算（hindsight 为 null，那一段 aria-busy）；有列出的几步（开头一句、ol、每项两行，和 format.ts 的
 *    momentText、adviceText 一致，按给的顺序）；只有敲门被拒；两样都没有；你比全知早。两样都有时开头、列表、敲门被拒依次
 *    出现。房里多乱的三种写法和界线（2、3、-2、-3），正在算时就有。真的局面（hindsight 算出来的）也各画一遍。
 * 3. 轨迹图：两条线的点就是 routeDrawing 的点；结的编号、提示文字；等待的圆点；到下班也没做完的虚线圈（不写数字）、被拒的
 *    叉（带原因）；图例只列画了的（只有虚线圈时不列"打扫"，图例不写钟点，提示文字的钟点从参数读，ODD_PARAMS 是 16:30）；
 *    对手是全知时画的是全知的日志（is-oracle，图例和 aria-label 跟着换，新手的一个记号都没有）；shown 为 you、rival 时只画
 *    那一边；深度冻结的结算数据照样画得出来。事件进界面以后的画法（白跑的几种原因、回来接着做完、章）和判负、违规的结算页
 *    在 tests/ui-settlement-events.test.tsx。
 * 4. 点击这条路（tests/helpers/probe.tsx 的探针）：结算页的四个按钮、复制链接和复制挑战收到的就是传进来的回调，你的记录
 *    那一块收到的就是 record，两排切换的按钮点了
 *    交给 onRival、onShow 那一个值，轨迹图收到的是三边的日志、显示哪几条和对手，事后看那一块收到的是 hindsight、mess 和
 *    params；班次结束后动作栏的"看结算"点了调 onSettlement，主界面把它交给动作栏；主界面的游戏名挂了 ref、tabIndex 为 -1。
 * 5. 接线（照源码查）：显示切换的状态从两条都看开始、对手从新手开始，两排切换和轨迹图都按它们画；结论挂上以后取得焦点；
 *    从结算页回来时"看结算"取得焦点；开新的一班（日志是空的）时主界面的游戏名取得焦点。effect 和 useState 在服务端渲染里
 *    看不到；自检把几种写错的样子写进源码试过，都会被抓到。
 * 测不到的留给 npm run dev 的手动检查：样式（宽屏两栏、窄屏一列、三列在手机上的宽度、线型和颜色）、真的点切换、真的取得
 * 焦点、事后看真的在画完以后出现。
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import actionBarSource from '../src/ui/ActionBar.tsx?raw';
import settlementSource from '../src/ui/SettlementScreen.tsx?raw';
import shiftScreenSource from '../src/ui/ShiftScreen.tsx?raw';
import { zhUi } from '../src/content/zh/ui';
import { initial, observe, toClock, type Action, type LogEntry, type Params } from '../src/engine';
import { ActionBar } from '../src/ui/ActionBar';
import { CopyLink } from '../src/ui/CopyLink';
import { floorGeometry, placePoint } from '../src/ui/floorGeometry';
import { adviceText, messLuckText, momentText, recordLines, recordNote, refusalsText } from '../src/ui/format';
import type { PlayOutcome, PlayResult } from '../src/ui/records';
import { HindsightBlock, type HindsightBlockProps } from '../src/ui/HindsightBlock';
import { StatusIcon, VerdictIcon } from '../src/ui/icons';
import { RouteMap, type RouteMapProps } from '../src/ui/RouteMap';
import { CROSS_ARM, routeDrawing, routeOf, waitRadius, type Rival, type RouteShown, type Side } from '../src/ui/route';
import {
  hindsight,
  settle,
  verdictOf,
  type Hindsight,
  type KeyMoment,
  type Refusal,
  type ScoredSettlement,
  type Settlement,
  type VerdictCode,
} from '../src/ui/settlement';
import { RecordBlock, RivalSwitch, SettlementScreen, ShownSwitch, type SettlementScreenProps } from '../src/ui/SettlementScreen';
import { ShiftScreen } from '../src/ui/ShiftScreen';
import { act, play, waitUntil, withRush } from './helpers/drive';
import { deepFreeze } from './helpers/play';
import { callInRender, elementsIn, missingWiring, onlyElement, propsOf, withClass } from './helpers/probe';
import {
  behindGame,
  busyGame,
  cleanGame,
  cutGame,
  dndGame,
  evenGame,
  forcedGame,
  leadGame,
  oddCutGame,
  refusedGame,
  scoredSettle,
  type Game,
} from './helpers/settlement';
import { controlledWorld, stayover } from './helpers/world';

const text = zhUi.settlement;

/** 有成绩、没违规的一次（本机成绩，records.ts 的 ScoredPlay）。 */
function scoredPlay(finish: number, lead: number, regret: number): PlayResult {
  return { kind: 'scored', finish, lead, regret, violation: false };
}

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;
const copyNothing = (): Promise<boolean> => Promise.resolve(false);

/** 局面结束以后的结算数据和画出来的结算页（事后看还没算好）。 */
function pageOf(game: Game): { readonly settlement: ScoredSettlement; readonly params: Params; readonly html: string } {
  const settlement = scoredSettle(game.world, game.state);
  const params = game.world.params;
  return { settlement, params, html: screenOf(settlement, params) };
}

/** 成绩表一行的 HTML。 */
function rowOf(html: string, name: string): string {
  const match = new RegExp(`<tr class="st-row" data-row="${name}">([\\s\\S]*?)</tr>`).exec(html);
  if (match?.[1] === undefined) throw new Error(`成绩表里没有 ${name} 那一行`);
  return match[1];
}

/** 成绩表一行里一边的那一格的 HTML（不去标签）。 */
function rawCellOf(html: string, name: string, side: Side): string {
  const match = new RegExp(`<td data-side="${side}">([\\s\\S]*?)</td>`).exec(rowOf(html, name));
  if (match?.[1] === undefined) throw new Error(`${name} 那一行没有 ${side} 那一格`);
  return match[1];
}

/** 成绩表一行里一边的那一格（去掉标签以后的字，标签之间不加空格）。 */
function cellOf(html: string, name: string, side: Side): string {
  return rawCellOf(html, name, side).replace(/<[^>]+>/g, '');
}

/** 罚过的那一格应有的 HTML：先写罚多少分钟，房号在自己那一行（.st-pen-rooms）。 */
function penaltyHtml(rooms: readonly number[], minutes: number): string {
  return `${text.penalty(minutes)}<span class="st-pen-rooms">${text.penaltyRooms(rooms)}</span>`;
}

/** 成绩表的行，按出现的顺序。 */
function rowsIn(html: string): string[] {
  return [...html.matchAll(/<tr class="st-row" data-row="(\w+)">/g)].map((match) => match[1] ?? '');
}

/** 表下的说明，按出现的顺序。 */
function notesIn(html: string): string[] {
  return [...html.matchAll(/<p class="st-note">([^<]*)<\/p>/g)].map((match) => match[1] ?? '');
}

/** 结算数据直接画成结算页（不经局面，用来改动结算数据里的一项）；hindsight 不给就是还没算好，record 不给就是还没记下。 */
function screenOf(
  settlement: Settlement,
  params: Params,
  found: Hindsight | 'failed' | null = null,
  record: PlayOutcome | null = null,
): string {
  return renderToStaticMarkup(
    <SettlementScreen
      settlement={settlement}
      params={params}
      hindsight={found}
      record={record}
      onBack={ignore}
      onReplay={ignore}
      onNewShift={ignore}
      onHome={ignore}
      onCopyLink={copyNothing}
      onCopyChallenge={copyNothing}
    />,
  );
}

/** 结论那一句（h2 里图标后面的字）。 */
function verdictIn(html: string): string {
  const match = /<h2 tabindex="-1"><svg[\s\S]*?<\/svg>([^<]*)<\/h2>/.exec(html);
  if (match?.[1] === undefined) throw new Error('没有结论');
  return match[1];
}

/** 事后看那一块的 HTML。 */
function hindsightIn(html: string): string {
  const match = /<section class="st-hindsight">([\s\S]*?)<\/section>/.exec(html);
  if (match?.[1] === undefined) throw new Error('没有事后看那一块');
  return match[1];
}

/** 事后看列出的几步：每项两行的字。 */
function momentsIn(html: string): (readonly [string, string])[] {
  const pattern = /<li class="st-moment"><span class="st-moment-did">([^<]*)<\/span><span class="st-moment-advice">([^<]*)<\/span><\/li>/g;
  return [...html.matchAll(pattern)].map((match) => [match[1] ?? '', match[2] ?? ''] as const);
}

/** 两排切换里按钮的（值、是否按下、字），按出现的顺序。 */
function switchIn(html: string, attribute: 'data-rival' | 'data-shown'): (readonly [string, boolean, string])[] {
  const pattern = new RegExp(`<button type="button" class="st-button" ${attribute}="(\\w+)" aria-pressed="(\\w+)">([^<]*)</button>`, 'g');
  return [...html.matchAll(pattern)].map((match) => [match[1] ?? '', match[2] === 'true', match[3] ?? ''] as const);
}

interface KnotSeen {
  readonly side: string;
  /** 到下班也没做完的虚线圈（is-unfinished）。 */
  readonly unfinished: boolean;
  readonly room: number;
  readonly title: string;
  /** 结里写的数字；虚线圈不写，是 null。 */
  readonly order: number | null;
}

/** 图上的结，按出现的顺序。 */
function knotsIn(html: string): KnotSeen[] {
  const pattern =
    /<g class="rm-knot is-(you|novice|oracle)( is-unfinished)?" data-side="(?:you|novice|oracle)" data-room="(\d+)"><title>([^<]*)<\/title><circle[^>]*><\/circle>(?:<text class="rm-knot-order"[^>]*>(\d+)<\/text>)?<\/g>/g;
  return [...html.matchAll(pattern)].map((match) => ({
    side: match[1] ?? '',
    unfinished: match[2] !== undefined,
    room: Number(match[3]),
    title: match[4] ?? '',
    order: match[5] === undefined ? null : Number(match[5]),
  }));
}

/** 图上的叉：哪一边、房号、原因、提示文字。 */
function crossesIn(html: string): { readonly side: string; readonly room: number; readonly cause: string; readonly title: string }[] {
  const pattern =
    /<g class="rm-cross is-(you|novice|oracle)" data-side="(?:you|novice|oracle)" data-room="(\d+)" data-cause="(\w+)"><title>([^<]*)<\/title><path d="[^"]*"><\/path><\/g>/g;
  return [...html.matchAll(pattern)].map((match) => ({
    side: match[1] ?? '',
    room: Number(match[2]),
    cause: match[3] ?? '',
    title: match[4] ?? '',
  }));
}

/** 图上的等待圆点。 */
function waitsIn(html: string): { readonly side: string; readonly x: number; readonly y: number; readonly r: number; readonly title: string }[] {
  const pattern =
    /<circle class="rm-wait is-(you|novice|oracle)" data-side="(?:you|novice|oracle)" cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"><title>([^<]*)<\/title><\/circle>/g;
  return [...html.matchAll(pattern)].map((match) => ({
    side: match[1] ?? '',
    x: Number(match[2]),
    y: Number(match[3]),
    r: Number(match[4]),
    title: match[5] ?? '',
  }));
}

/** 图上的线：哪一边、points、提示文字。 */
function linesIn(html: string): { readonly side: string; readonly points: string; readonly title: string }[] {
  const pattern =
    /<polyline class="rm-line is-(you|novice|oracle)" data-side="(?:you|novice|oracle)" points="([^"]*)"><title>([^<]*)<\/title><\/polyline>/g;
  return [...html.matchAll(pattern)].map((match) => ({ side: match[1] ?? '', points: match[2] ?? '', title: match[3] ?? '' }));
}

/** 图例列了哪几项。 */
function legendIn(html: string): string[] {
  return [...html.matchAll(/<span class="rm-legend-item" data-mark="([\w-]+)">/g)].map((match) => match[1] ?? '');
}

/** 一边的线照 routeDrawing 应当是的 points。 */
function expectedPoints(log: readonly LogEntry[], params: Params, side: Side): string {
  return routeDrawing(routeOf(log, params), floorGeometry(params), side)
    .points.map((point) => `${point.x},${point.y}`)
    .join(' ');
}

/** 三边的日志，交给轨迹图。 */
function logsOf(settlement: Settlement): RouteMapProps['logs'] {
  return { you: settlement.you.log, novice: settlement.novice.log, oracle: settlement.oracle.log };
}

/** 一个图标里那条 glyph 路径的 d。 */
function glyphOf(html: string): string {
  const match = /<path class="glyph" d="([^"]*)"/.exec(html);
  if (match?.[1] === undefined) throw new Error('图标里没有 glyph 路径');
  return match[1];
}

describe('结论前面的图标', () => {
  const glyph = (code: VerdictCode): string => glyphOf(renderToStaticMarkup(<VerdictIcon code={code} />));

  it('早是对勾（和做完了的状态图标是同一个），晚是向下的箭头，一样是等号；三种两两不同', () => {
    expect(glyph('ahead')).toBe(glyphOf(renderToStaticMarkup(<StatusIcon status="done" />)));
    // 一条竖线从上到下，再加一个尖朝下的折角。
    expect(glyph('behind')).toBe('M8 2.5v11M3.5 9 8 13.5 12.5 9');
    // 两条一样长的横线。
    expect(glyph('even')).toBe('M3 5.5h10M3 10.5h10');
    expect(new Set((['ahead', 'behind', 'even'] as const).map(glyph)).size).toBe(3);
    expect(renderToStaticMarkup(<VerdictIcon code="ahead" />)).toContain('aria-hidden="true"');
  });

  it.each([
    ['ahead', leadGame],
    ['even', evenGame],
    ['behind', behindGame],
  ] as const)('结论是 %s 的结算页：h2 里的图标就是那一种的', (code, game) => {
    const { settlement, html } = pageOf(game());
    expect(verdictOf(settlement.lead).code).toBe(code);
    const heading = /<h2 tabindex="-1">([\s\S]*?)<\/h2>/.exec(html)?.[1] ?? '';
    expect(glyphOf(heading)).toBe(glyph(code));
  });
});

describe('结算页：leadGame（你比新手早）', () => {
  const { settlement, html } = pageOf(leadGame());
  const { you, novice, oracle } = settlement;

  it('页头：游戏名、难度档、"结算"、回到班次', () => {
    expect(html).toContain(
      `<header class="st-header"><h1>${zhUi.title}</h1><span class="st-tier">${zhUi.tier.standard}</span><span class="st-title">${text.title}</span><button type="button" class="st-back st-button">${text.back}</button></header>`,
    );
  });

  it('结论是早几分钟，那一节带 is-ahead；下面依次是三边的等效下班时间、遗憾值、等效下班时间怎么算、新手是谁、全知是谁', () => {
    expect(settlement.lead).toBeGreaterThan(0);
    expect(verdictIn(html)).toBe(text.ahead(settlement.lead));
    expect(html).toContain('<section class="st-verdict is-ahead">');
    expect(toClock(155)).toBe('11:05');
    expect(html).toContain(
      `</h2><p class="st-headline">${text.headline(toClock(155), toClock(novice.score.equivalentFinish), toClock(oracle.score.equivalentFinish))}</p>` +
        `<p class="st-regret">${text.regretEven}</p><p class="st-formula">${text.formula}</p>` +
        `<p class="st-about">${text.noviceAbout}</p><p class="st-about">${text.oracleAbout}</p></section>`,
    );
  });

  it('结论下面三个时间的中文写法：你、新手、全知各一个钟点；全知是谁那一句写明事先知道真相、是近似的', () => {
    expect(text.headline('15:55', '16:21', '15:46')).toBe('等效下班时间：你 15:55，新手 16:21，全知 15:46');
    expect(text.oracleAbout).toContain('事先知道');
    expect(text.oracleAbout).toContain('近似');
  });

  it('成绩表的列：caption 后面是 colgroup，行头一列（st-col-head），你、新手、全知三列（st-col-side，等宽由样式定）', () => {
    expect(html).toContain(
      `<caption>${text.tableLabel}</caption><colgroup><col class="st-col-head"/><col class="st-col-side"/><col class="st-col-side"/><col class="st-col-side"/></colgroup><thead>`,
    );
  });

  it('成绩表的行：还完车、贵宾超时、等效下班时间、步行；没有催房、没做完、罚时那一行；表头是你、新手、全知', () => {
    expect(rowsIn(html)).toEqual(['returned', 'vipLate', 'equivalentFinish', 'walked']);
    expect(rowOf(html, 'vipLate')).toContain(`<th scope="row">${text.penaltyKind.vipLate}</th>`);
    expect(html).toContain(
      `<thead><tr><td></td><th scope="col" data-side="you">${text.you}</th><th scope="col" data-side="novice">${text.novice}</th><th scope="col" data-side="oracle">${text.oracle}</th></tr></thead>`,
    );
  });

  it('还完车和等效下班时间各写各的：新手那两格不同（还完车没写成等效下班时间）；三边的格子取自各自的成绩单', () => {
    for (const side of ['you', 'novice', 'oracle'] as const) {
      expect(cellOf(html, 'returned', side)).toBe(toClock(settlement[side].score.finishMinute));
      expect(cellOf(html, 'equivalentFinish', side)).toBe(toClock(settlement[side].score.equivalentFinish));
      expect(cellOf(html, 'walked', side)).toBe(text.minutes(settlement[side].score.walkedMinutes));
    }
    expect(cellOf(html, 'returned', 'novice')).not.toBe(cellOf(html, 'equivalentFinish', 'novice'));
  });

  it('表下只有一句：你收工时还挂着请勿打扰的房间（受控世界里没写到的房间）不算没做完；没有"按真相算"那一句', () => {
    expect(you.hungAtQuit).toEqual([1202, 1203, 1204, 1205, 1206, 1207, 1208, 1301, 1302, 1303, 1304, 1305, 1306]);
    expect(notesIn(html)).toEqual([text.hungNote(you.hungAtQuit)]);
    expect(html).toContain(
      '<p class="st-note">1202、1203、1204、1205、1206、1207、1208、1301、1302、1303、1304、1305、1306 到你收工时还挂着请勿打扰，不算没做完</p>',
    );
  });

  it('你的贵宾超时那一格是没有，新手的是罚 30 分钟、下面一行 1307，全知的是没有；你的步行是 18 分钟', () => {
    expect(cellOf(html, 'vipLate', 'you')).toBe(text.noPenalty);
    expect(rawCellOf(html, 'vipLate', 'novice')).toBe(penaltyHtml([1307], 30));
    expect(cellOf(html, 'vipLate', 'oracle')).toBe(text.noPenalty);
    expect(cellOf(html, 'walked', 'you')).toBe(text.minutes(18));
    expect(cellOf(html, 'walked', 'novice')).toBe(text.minutes(novice.score.walkedMinutes));
    expect(you.score.walkedMinutes).toBe(18);
  });

  it('两排切换：和谁比（新手按下）、看哪几条（两条都看按下，第三个是只看新手）；三个按钮、复制挑战和复制链接都在；成绩表、事后看和按钮在轨迹图前面', () => {
    expect(switchIn(html, 'data-rival')).toEqual([
      ['novice', true, text.novice],
      ['oracle', false, text.oracle],
    ]);
    expect(switchIn(html, 'data-shown')).toEqual([
      ['both', true, text.shownBoth],
      ['you', false, text.shownYou],
      ['rival', false, text.shownRival(text.novice)],
    ]);
    expect(html).toContain(
      `<div class="st-rival" role="group" aria-label="${text.rivalLabel}"><span class="st-switch-label" aria-hidden="true">${text.rivalLabel}</span><button`,
    );
    expect(html).toContain(`<div class="st-shown" role="group" aria-label="${text.shownLabel}">`);
    expect(html.indexOf('class="st-rival"')).toBeLessThan(html.indexOf('class="st-shown"'));
    expect(html).toContain(
      `<div class="st-actions"><button type="button" class="st-replay st-button">${text.replay}</button><button type="button" class="st-new st-button">${text.newShift}</button><button type="button" class="st-home st-button">${text.home}</button><div class="copy-link"><button type="button" class="copy-link-button" data-copy="challenge">${zhUi.challenge.copy}</button><button type="button" class="copy-link-button" data-copy="link">${zhUi.link.copy}</button><span class="copy-link-note" role="status"></span></div></div>`,
    );
    expect(html.split('data-copy="link"').length - 1).toBe(1);
    expect(html.split('data-copy="challenge"').length - 1).toBe(1);
    expect(html.indexOf('class="st-side"')).toBeGreaterThan(html.indexOf('class="st-verdict'));
    expect(html.indexOf('class="st-side"')).toBeLessThan(html.indexOf('class="st-route"'));
    expect(html.indexOf('class="st-table"')).toBeLessThan(html.indexOf('class="st-hindsight"'));
    expect(html.indexOf('class="st-note"')).toBeLessThan(html.indexOf('class="st-hindsight"'));
    expect(html.indexOf('class="st-hindsight"')).toBeLessThan(html.indexOf('class="st-actions"'));
    expect(html).toContain(`<h2>${text.routeTitle}</h2>`);
  });
});

describe('你的记录（RecordBlock）', () => {
  const { settlement, params } = pageOf(leadGame());
  const result = scoredPlay(455, 12, 30);
  const first: PlayOutcome = { play: 1, result, first: result, previousBest: null, stale: false, saved: true };
  const recordIn = (html: string): string => /<section class="st-record">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? '';

  it('还没记下（null）：整块不画，别的部分不变', () => {
    expect(screenOf(settlement, params)).not.toContain('st-record');
    const html = screenOf(settlement, params, null, first);
    expect(html.replace(/<section class="st-record">[\s\S]*?<\/section>/, '')).toBe(screenOf(settlement, params));
  });

  it('第一次：标题、这次算数、成绩只存在这个浏览器里；在事后看后面、按钮前面', () => {
    const html = screenOf(settlement, params, null, first);
    expect(recordIn(html)).toBe(
      `<h2>${zhUi.records.title}</h2><p>${zhUi.records.firstPlay}</p><p class="st-record-note">${zhUi.records.local}</p>`,
    );
    expect(html).toContain('</section><section class="st-record">');
    expect(html.indexOf('class="st-hindsight"')).toBeLessThan(html.indexOf('class="st-record"'));
    expect(html.indexOf('class="st-record"')).toBeLessThan(html.indexOf('class="st-actions"'));
    expect(zhUi.records.title).toBe('你的记录');
    expect(zhUi.records.firstPlay).toContain('算数');
    expect(zhUi.records.firstPlay).toContain('练习');
  });

  it('练习、旧版本、没存下：每一句都是 recordLines、recordNote 给的，按顺序', () => {
    const outcomes: readonly PlayOutcome[] = [
      { ...first, play: 2, first: scoredPlay(470, -3, 45), previousBest: { finish: 470, lead: -3, regret: 45, play: 1 } },
      { ...first, play: 4, first: scoredPlay(470, -3, 45), previousBest: { finish: 455, lead: 12, regret: 30, play: 3 }, saved: false },
      { ...first, play: 3, first: scoredPlay(440, 27, 15), previousBest: { finish: 440, lead: 27, regret: 15, play: 1 } },
      { ...first, stale: true },
    ];
    for (const outcome of outcomes) {
      const lines = recordLines(outcome, zhUi).map((line) => `<p>${line}</p>`).join('');
      expect(recordIn(screenOf(settlement, params, null, outcome)), JSON.stringify(outcome)).toBe(
        `<h2>${zhUi.records.title}</h2>${lines}<p class="st-record-note">${recordNote(outcome, zhUi)}</p>`,
      );
    }
    expect(recordIn(screenOf(settlement, params, null, outcomes[0] ?? first))).toContain(
      '这是你第 2 次玩完这一班，算练习；算数的是第一次，等效下班时间 16:20。',
    );
    expect(recordIn(screenOf(settlement, params, null, outcomes[2] ?? first))).toContain(
      '你在这一班最好的是第 1 次，15:50；这次晚 15 分钟。',
    );
  });
});

describe('结论下面的遗憾值', () => {
  const { settlement, params } = pageOf(leadGame());
  const regretIn = (html: string): string => /<p class="st-regret">([^<]*)<\/p>/.exec(html)?.[1] ?? '';

  it('三种写法：大于 0 离全知还差几分钟，0 一样，小于 0 比全知还早几分钟；边界 1、0、-1', () => {
    expect(regretIn(screenOf({ ...settlement, regret: 9 }, params))).toBe(text.regretBehind(9));
    expect(regretIn(screenOf({ ...settlement, regret: 1 }, params))).toBe(text.regretBehind(1));
    expect(regretIn(screenOf({ ...settlement, regret: 0 }, params))).toBe(text.regretEven);
    expect(regretIn(screenOf({ ...settlement, regret: -1 }, params))).toBe(text.regretAhead(1));
    expect(regretIn(screenOf({ ...settlement, regret: -3 }, params))).toBe('比全知还早 3 分钟');
  });

  it('真的局面：behindGame 比全知晚，写的就是 settle 给的 regret', () => {
    const behind = pageOf(behindGame());
    expect(behind.settlement.regret).toBeGreaterThan(0);
    expect(regretIn(behind.html)).toBe(text.regretBehind(behind.settlement.regret));
  });
});

/** 一步：默认 10:05（95）开始等，等到 10:40，亏 12 分钟，全知那时会去做 1305（next 也是 1305）。 */
function moment(overrides: Partial<KeyMoment> = {}): KeyMoment {
  return {
    at: 95,
    until: 130,
    action: { type: 'wait', minutes: 5 },
    outcome: { type: 'waited', minutes: 5 },
    prompt: null,
    loss: 12,
    advice: { action: { type: 'service', room: 1305 }, at: 95, next: 1305 },
    ...overrides,
  };
}

/**
 * 三步：等待（全知那时会去做 1305），做到 17:00 停下（全知会等到 17:00 再收工还车），回去补货（全知那时会打给主管，
 * 再去做 1203）。
 */
const THREE_MOMENTS: readonly KeyMoment[] = [
  moment(),
  moment({
    at: 500,
    until: 510,
    action: { type: 'service', room: 1201 },
    outcome: { type: 'interrupted', room: 1201, workDone: 9, reason: 'hardStop' },
    loss: 1,
    advice: { action: { type: 'finish' }, at: 510, next: null },
  }),
  moment({
    at: 200,
    until: 210,
    action: { type: 'restock' },
    outcome: { type: 'restocked' },
    loss: 4,
    advice: { action: { type: 'call' }, at: 200, next: 1203 },
  }),
];

describe('事后看的五种样子', () => {
  const { settlement, params } = pageOf(leadGame());
  const blockOf = (found: Hindsight | 'failed' | null, changed: Partial<ScoredSettlement> = {}): string =>
    hindsightIn(screenOf({ ...settlement, ...changed }, params, found));
  const mess = `<p class="st-hs-mess">${messLuckText(settlement.mess, zhUi)}</p>`;

  it('正在算（hindsight 为 null）：标题、标 aria-busy 的一段只写正在算，最后是房里多乱；没有开头、列表、敲门被拒和挑不出', () => {
    expect(blockOf(null)).toBe(
      `<h2>${text.hindsightTitle}</h2><div class="st-hs-body" aria-busy="true"><p class="st-hs-pending">${text.pending}</p></div>${mess}`,
    );
    expect(text.hindsightTitle).toBe('事后看');
    expect(text.pending).toBe('正在算……');
  });

  it("算的时候抛了错（hindsight 为 'failed'）：那一段写没算出来，不再标 aria-busy，也不写正在算；房里多乱照写", () => {
    expect(blockOf('failed')).toBe(
      `<h2>${text.hindsightTitle}</h2><div class="st-hs-body" aria-busy="false"><p class="st-hs-failed">${text.hindsightFailed}</p></div>${mess}`,
    );
    expect(text.hindsightFailed).toBe('事后看没算出来。');
  });

  it('有列出的几步：开头一句（含运气）、ol 每项两行，照给的顺序；不写挑不出', () => {
    const block = blockOf({ moments: THREE_MOMENTS, refusals: [] });
    expect(block).toContain('<div class="st-hs-body" aria-busy="false">');
    expect(block).toContain(`<p class="st-hs-intro">${text.hindsightIntro}</p><ol class="st-moments"><li class="st-moment">`);
    expect(momentsIn(block)).toEqual(THREE_MOMENTS.map((step) => [momentText(step, params, zhUi), adviceText(step, zhUi)]));
    expect(momentsIn(block)).toEqual([
      ['10:05 等到 10:40，亏 12 分钟', '全知那时会去做 1305'],
      ['16:50 去做 1201，到 17:00 没做完，亏 1 分钟', '全知会等到 17:00 再收工还车'],
      ['11:50 回去补货，亏 4 分钟', '全知那时会打给主管，再去做 1203'],
    ]);
    expect(block).not.toContain('st-hs-none');
    expect(block).not.toContain('st-hs-refusals');
    expect(block).not.toContain(text.pending);
    expect(block.endsWith(mess)).toBe(true);
  });

  it('只有敲门被拒：只写敲门被拒那一句，不写开头、列表和挑不出', () => {
    const refusals: Refusal[] = [
      { at: 10, room: 1203, cause: 'knockRefused', loss: 4 },
      { at: 100, room: 1207, cause: 'knockRefused', loss: 0 },
    ];
    const block = blockOf({ moments: [], refusals });
    expect(block).toBe(
      `<h2>${text.hindsightTitle}</h2><div class="st-hs-body" aria-busy="false"><p class="st-hs-refusals">${refusalsText(refusals, zhUi) ?? ''}</p></div>${mess}`,
    );
    expect(block).toContain('08:40 去敲 1203（亏 4 分钟）、10:10 去敲 1207（没亏）');
  });

  it('两样都有：开头、列表在前，敲门被拒那一句在后', () => {
    const block = blockOf({ moments: THREE_MOMENTS.slice(0, 1), refusals: [{ at: 10, room: 1203, cause: 'knockRefused', loss: 4 }] });
    expect(block.indexOf('st-hs-intro')).toBeLessThan(block.indexOf('st-moments'));
    expect(block.indexOf('st-moments')).toBeLessThan(block.indexOf('st-hs-refusals'));
    expect(momentsIn(block)).toHaveLength(1);
    expect(block).not.toContain('st-hs-none');
  });

  it('两样都没有：只写挑不出亏的地方', () => {
    expect(blockOf({ moments: [], refusals: [] })).toBe(
      `<h2>${text.hindsightTitle}</h2><div class="st-hs-body" aria-busy="false"><p class="st-hs-none">${text.nothingToBlame}</p></div>${mess}`,
    );
  });

  it('你比全知早（regret 小于 0，moments 一定是空的）：遗憾值写比全知还早，事后看写挑不出；有敲门被拒时只写那一句', () => {
    const ahead = screenOf({ ...settlement, regret: -3 }, params, { moments: [], refusals: [] });
    expect(ahead).toContain(`<p class="st-regret">${text.regretAhead(3)}</p>`);
    expect(hindsightIn(ahead)).toContain(`<p class="st-hs-none">${text.nothingToBlame}</p>`);
    const knocked = blockOf({ moments: [], refusals: [{ at: 100, room: 1207, cause: 'knockRefused', loss: 0 }] }, { regret: -3 });
    expect(knocked).toContain(`<p class="st-hs-refusals">${refusalsText([{ at: 100, room: 1207, cause: 'knockRefused', loss: 0 }], zhUi) ?? ''}</p>`);
    expect(knocked).not.toContain('st-hs-none');
  });
});

describe('房里多乱那一句', () => {
  const { settlement, params } = pageOf(leadGame());
  const messIn = (diff: number, found: Hindsight | null = null): string => {
    const html = screenOf({ ...settlement, mess: { rooms: 2, actual: 50 + diff, expected: 50 } }, params, found);
    return /<p class="st-hs-mess">([^<]*)<\/p>/.exec(hindsightIn(html))?.[1] ?? '';
  };

  it('多 3 分钟说乱、多打扫 3 分钟；多 2 分钟说差不多；少 2 分钟说差不多；少 3 分钟说整洁、少打扫 3 分钟', () => {
    expect(messIn(3)).toBe(text.messier(3));
    expect(messIn(2)).toBe(text.messAsUsual);
    expect(messIn(-2)).toBe(text.messAsUsual);
    expect(messIn(-3)).toBe(text.tidier(3));
  });

  it('正在算时、算好以后都写，写法一样（不等事后看）', () => {
    expect(messIn(7)).toBe(messIn(7, { moments: [], refusals: [] }));
    expect(messIn(7)).toBe(text.messier(7));
  });

  it('真的局面：cutGame 比估的乱（1201 是灾难级），写多打扫几分钟；leadGame 差不多', () => {
    const cut = pageOf(cutGame());
    const d = Math.round(cut.settlement.mess.actual - cut.settlement.mess.expected);
    expect(d).toBeGreaterThan(2);
    expect(hindsightIn(cut.html)).toContain(`<p class="st-hs-mess">${text.messier(d)}</p>`);
    expect(hindsightIn(pageOf(leadGame()).html)).toContain(`<p class="st-hs-mess">${text.messAsUsual}</p>`);
  });
});

describe('事后看：真的局面（hindsight 算出来的）', () => {
  /** 局面的结算页，事后看算好了。 */
  function foundPage(game: Game): { readonly found: Hindsight; readonly params: Params; readonly block: string } {
    const settlement = settle(game.world, game.state);
    const found = hindsight(game.world, game.state);
    return { found, params: game.world.params, block: hindsightIn(screenOf(settlement, game.world.params, found)) };
  }

  it('evenGame（照新手做）：列出的几步和 hindsight 给的一样多，每项两行照 momentText、adviceText 写', () => {
    const { found, params, block } = foundPage(evenGame());
    expect(found.moments.length).toBeGreaterThan(0);
    expect(momentsIn(block)).toEqual(found.moments.map((step) => [momentText(step, params, zhUi), adviceText(step, zhUi)]));
    expect(block).toContain(text.hindsightIntro);
  });

  it('refusedGame：敲门被拒那一句照 refusalsText 写', () => {
    const { found, block } = foundPage(refusedGame());
    expect(found.refusals.length).toBeGreaterThan(0);
    expect(block).toContain(`<p class="st-hs-refusals">${refusalsText(found.refusals, zhUi) ?? ''}</p>`);
  });

  it('leadGame（和全知一样早）：挑不出亏的地方', () => {
    const { found, block } = foundPage(leadGame());
    expect(found).toEqual({ moments: [], refusals: [] });
    expect(block).toContain(`<p class="st-hs-none">${text.nothingToBlame}</p>`);
  });

  it('cutGame、dndGame（ODD_PARAMS 的 oddCutGame、forcedGame 也是）：每一步都画得出来，列出的步数和 hindsight 的一样', () => {
    for (const game of [cutGame(), dndGame(), oddCutGame(), forcedGame()]) {
      const { found, params, block } = foundPage(game);
      expect(momentsIn(block)).toEqual(found.moments.map((step) => [momentText(step, params, zhUi), adviceText(step, zhUi)]));
    }
  });
});

describe('轨迹图：leadGame', () => {
  const { settlement, params, html } = pageOf(leadGame());
  const geometry = floorGeometry(params);

  it('默认对手是新手：两条线，points 分别是两边 routeDrawing 的点，提示文字是谁的路线；aria-label 写你和新手', () => {
    expect(linesIn(html)).toEqual([
      { side: 'you', points: expectedPoints(settlement.you.log, params, 'you'), title: text.line(text.you) },
      { side: 'novice', points: expectedPoints(settlement.novice.log, params, 'novice'), title: text.line(text.novice) },
    ]);
    expect(html).toContain(`role="img" aria-label="${text.routeLabel.both(text.novice)}"`);
    expect(text.routeLabel.both(text.novice)).toBe('轨迹图：你和新手这一班的路线');
  });

  it('你的结两个（1307 是 1，1201 是 2），新手的结两个（1201 是 1，1307 是 2）；提示文字写谁、几点到几点、哪间', () => {
    const knots = knotsIn(html);
    expect(knots.filter((knot) => knot.side === 'you').map((knot) => [knot.room, knot.order])).toEqual([
      [1307, 1],
      [1201, 2],
    ]);
    expect(knots.filter((knot) => knot.side === 'novice').map((knot) => [knot.room, knot.order])).toEqual([
      [1201, 1],
      [1307, 2],
    ]);
    expect(knots.map((knot) => knot.title)).toContain(text.knotTitle(text.you, 1307, '08:40', '09:10'));
    expect(knots.map((knot) => knot.title)).toContain(text.knotTitle(text.novice, 1201, '08:31', '08:46'));
    expect(knots.every((knot) => !knot.unfinished)).toBe(true);
  });

  it('有你在 12 楼门位 1 一共等了 55 分钟的圆点，圆心是门位的点，半径是 waitRadius(55)', () => {
    const center = placePoint(geometry, { floor: 12, door: 1 });
    expect(waitsIn(html)).toContainEqual({
      side: 'you',
      x: center.x,
      y: center.y,
      r: waitRadius(55),
      title: text.waitTitle(text.you, 55),
    });
  });

  it('两边的等待圆点各写各的提示文字：谁、在这个门位一共等了多少分钟，个数和 routeOf 的一样', () => {
    for (const side of ['you', 'novice'] as const) {
      const who = side === 'you' ? text.you : text.novice;
      const expected = routeOf(settlement[side].log, params).waits.map((wait) => text.waitTitle(who, wait.minutes));
      expect(expected.length, side).toBeGreaterThan(0);
      const titles = waitsIn(html).filter((wait) => wait.side === side).map((wait) => wait.title);
      expect([...titles].sort(), side).toEqual([...expected].sort());
    }
  });

  it('等待的圆点按半径从大到小画（小的在上面）', () => {
    const radii = waitsIn(html).map((wait) => wait.r);
    expect(radii.length).toBeGreaterThan(1);
    expect([...radii].sort((a, b) => b - a)).toEqual(radii);
  });

  it('图例只列画了的：两条线、打扫、等待；没有没做完和白跑；没有全知的线', () => {
    expect(legendIn(html)).toEqual(['line-you', 'line-novice', 'knot', 'wait']);
    expect(html).toContain(text.knot);
    expect(html).toContain(text.wait);
    expect(html).not.toContain(text.unfinished);
    expect(html).not.toContain(text.cross([]));
    expect(crossesIn(html)).toEqual([]);
    expect(html).not.toContain('is-oracle');
  });

  it('每个房间方块里写的是它自己的房号，按平面图里房间的顺序', () => {
    const pattern = /<g class="rm-room" data-room="(\d+)"><rect[^>]*><\/rect><text class="rm-room-id"[^>]*>([^<]*)<\/text><\/g>/g;
    const seen = [...html.matchAll(pattern)].map((match) => [match[1], match[2]]);
    expect(seen).toEqual(geometry.rooms.map((box) => [String(box.id), String(box.id)]));
  });

  it('房间画成方块和房号，不画状态图标和说明', () => {
    expect([...html.matchAll(/<g class="rm-room" data-room="(\d+)">/g)]).toHaveLength(geometry.rooms.length);
    expect(html).toContain('<text class="rm-room-id"');
    expect(html).not.toContain('fp-room-icon');
    expect(html).not.toContain('fp-room-tag');
  });
});

describe('轨迹图：对手是全知', () => {
  const game = evenGame();
  const settlement = settle(game.world, game.state);
  const params = game.world.params;
  const mapOf = (shown: RouteShown, rival: Rival): string =>
    renderToStaticMarkup(<RouteMap logs={logsOf(settlement)} params={params} shown={shown} rival={rival} stamp={null} />);

  it('两条都看：你和全知两条线，全知的 points 是全知日志的 routeDrawing（oracle 那一边）；新手的记号一个都没有', () => {
    const html = mapOf('both', 'oracle');
    expect(linesIn(html)).toEqual([
      { side: 'you', points: expectedPoints(settlement.you.log, params, 'you'), title: text.line(text.you) },
      { side: 'oracle', points: expectedPoints(settlement.oracle.log, params, 'oracle'), title: text.line(text.oracle) },
    ]);
    expect(html).not.toContain('is-novice');
    expect(knotsIn(html).filter((knot) => knot.side === 'oracle').length).toBe(
      routeOf(settlement.oracle.log, params).steps.filter((step) => step.kind === 'knot').length,
    );
  });

  it('全知的路线和新手的不同（这一局你照新手做，全知早得多），画出来的线也不同', () => {
    expect(settlement.oracle.log).not.toEqual(settlement.novice.log);
    expect(expectedPoints(settlement.oracle.log, params, 'oracle')).not.toBe(expectedPoints(settlement.novice.log, params, 'novice'));
  });

  it('图例的线跟着对手换（line-oracle，写全知的路线），aria-label 写你和全知', () => {
    const html = mapOf('both', 'oracle');
    expect(legendIn(html).filter((mark) => mark.startsWith('line-'))).toEqual(['line-you', 'line-oracle']);
    expect(html).toContain(`<line class="rm-key-line is-oracle"`);
    expect(html).toContain(text.line(text.oracle));
    expect(html).toContain(`role="img" aria-label="${text.routeLabel.both(text.oracle)}"`);
    expect(text.routeLabel.both(text.oracle)).toBe('轨迹图：你和全知这一班的路线');
  });

  it('aria-label 跟着显示哪几条线：只看你写你这一班，只看对手写对手（新手或全知）这一班', () => {
    for (const rival of ['novice', 'oracle'] as const) {
      expect(mapOf('you', rival)).toContain(`role="img" aria-label="${text.routeLabel.you}"`);
      expect(mapOf('rival', rival)).toContain(`role="img" aria-label="${text.routeLabel.rival(text[rival])}"`);
    }
    expect(text.routeLabel.you).toBe('轨迹图：你这一班的路线');
    expect(text.routeLabel.rival(text.oracle)).toBe('轨迹图：全知这一班的路线');
  });

  it('只看对手：只有全知那一边的线、结和圆点，图例只列全知的线；只看你：和对手是谁无关', () => {
    const html = mapOf('rival', 'oracle');
    for (const mark of ['rm-line', 'rm-knot', 'rm-cross', 'rm-wait']) {
      expect(html, mark).not.toContain(`${mark} is-you`);
      expect(html, mark).not.toContain(`${mark} is-novice`);
    }
    expect(linesIn(html).map((line) => line.side)).toEqual(['oracle']);
    expect(knotsIn(html).length).toBeGreaterThan(0);
    expect(legendIn(html).filter((mark) => mark.startsWith('line-'))).toEqual(['line-oracle']);
    // 只看你时整张图和对手无关，连 aria-label 也一样。
    expect(mapOf('you', 'oracle')).toBe(mapOf('you', 'novice'));
  });
});

describe('结算页：别的结论和局面', () => {
  it('evenGame：结论是和新手一样，带 is-even；behindGame：晚 5 分钟，带 is-behind', () => {
    const even = pageOf(evenGame()).html;
    expect(verdictIn(even)).toBe(text.even);
    expect(even).toContain('<section class="st-verdict is-even">');
    const behind = pageOf(behindGame()).html;
    expect(verdictIn(behind)).toBe(text.behind(5));
    expect(behind).toContain('<section class="st-verdict is-behind">');
  });

  it('forcedGame（ODD_PARAMS）：你还完车那一格后面写 16:30 起强制下班，新手、全知没有；贵宾超时和没做完两行，表下有说明', () => {
    const { html } = pageOf(forcedGame());
    expect(cellOf(html, 'returned', 'you')).toBe(`${toClock(487)}${text.forced('16:30')}`);
    expect(cellOf(html, 'returned', 'novice')).not.toContain(text.forced('16:30'));
    expect(cellOf(html, 'returned', 'oracle')).not.toContain(text.forced('16:30'));
    expect(rowsIn(html)).toEqual(['returned', 'vipLate', 'unfinished', 'equivalentFinish', 'walked']);
    expect(rowOf(html, 'vipLate')).toContain(`<th scope="row">${text.penaltyKind.vipLate}</th>`);
    expect(rowOf(html, 'unfinished')).toContain(`<th scope="row">${text.penaltyKind.unfinished}</th>`);
    expect(rawCellOf(html, 'vipLate', 'you')).toBe(penaltyHtml([301], 35));
    expect(rawCellOf(html, 'unfinished', 'you')).toBe(penaltyHtml([301, 302], 100));
    expect(cellOf(html, 'unfinished', 'novice')).toBe(text.noPenalty);
    expect(cellOf(html, 'unfinished', 'oracle')).toBe(text.noPenalty);
    expect(html).toContain(`<p class="st-note">${text.unfinishedNote}</p>`);
    expect(notesIn(html)).toEqual([
      text.unfinishedNote,
      text.hungNote([303, 304, 305, 306, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510]),
    ]);
  });

  it('forcedGame（ODD_PARAMS）：底图是 5 楼和 3 楼；你一步没走，没有你的线，图例没有你的线，有你在服务间的等待圆点', () => {
    const { params, html } = pageOf(forcedGame());
    expect(html).toContain(zhUi.floorPlan.floor(5));
    expect(html).toContain(zhUi.floorPlan.floor(3));
    expect(html).not.toContain(zhUi.floorPlan.floor(12));
    expect(linesIn(html).map((line) => line.side)).toEqual(['novice']);
    expect(legendIn(html)).not.toContain('line-you');
    expect(legendIn(html)).toContain('line-novice');
    const service = placePoint(floorGeometry(params), params.layout.servicePoint);
    expect(waitsIn(html).filter((wait) => wait.side === 'you')).toEqual([
      expect.objectContaining({ x: service.x, y: service.y }),
    ]);
  });

  it('催房（leadGame 结束时 1201 带 30 的催房时限）：多一行催房超时，行头是催房超时，你的格子是罚 20 分钟、下面一行 1201', () => {
    const game = leadGame();
    const { html } = pageOf({ world: game.world, state: withRush(game.state, { 1201: 30 }) });
    expect(rowsIn(html)).toEqual(['returned', 'vipLate', 'rushLate', 'equivalentFinish', 'walked']);
    expect(rowOf(html, 'rushLate')).toContain(`<th scope="row">${text.penaltyKind.rushLate}</th>`);
    expect(rawCellOf(html, 'rushLate', 'you')).toBe(penaltyHtml([1201], 20));
    expect(cellOf(html, 'rushLate', 'novice')).toBe(text.noPenalty);
    expect(cellOf(html, 'rushLate', 'oracle')).toBe(text.noPenalty);
  });

  it('只有全知罚过的一类也列一行，那一格写全知的房号和分钟数，你和新手的写没有', () => {
    const { settlement, params } = pageOf(cleanGame());
    const oracle = {
      ...settlement.oracle,
      penaltyRooms: { ...settlement.oracle.penaltyRooms, unfinished: [1305] },
      score: { ...settlement.oracle.score, penalties: { ...settlement.oracle.score.penalties, unfinished: 45 } },
    };
    const html = screenOf({ ...settlement, oracle }, params);
    expect(rowsIn(html)).toEqual(['returned', 'unfinished', 'equivalentFinish', 'walked']);
    expect(rawCellOf(html, 'unfinished', 'oracle')).toBe(penaltyHtml([1305], 45));
    expect(cellOf(html, 'unfinished', 'you')).toBe(text.noPenalty);
    expect(cellOf(html, 'unfinished', 'novice')).toBe(text.noPenalty);
  });

  it('dndGame：没做完那一行你的格子是罚 45 分钟、下面一行 1207，新手的是没有；表下两句，还挂着的名单里没有收工时已经摘牌的 1207', () => {
    const { settlement, html } = pageOf(dndGame());
    expect(rawCellOf(html, 'unfinished', 'you')).toBe(penaltyHtml([1207], 45));
    expect(cellOf(html, 'unfinished', 'novice')).toBe(text.noPenalty);
    expect(html).toContain(`<p class="st-note">${text.unfinishedNote}</p>`);
    expect(settlement.you.hungAtQuit).not.toContain(1207);
    expect(notesIn(html)).toEqual([text.unfinishedNote, text.hungNote(settlement.you.hungAtQuit)]);
  });

  it('还挂着的那一句只按你的 hungAtQuit 写：你的是空的就不写（新手的不是空的也不写），你的只有一间就只写那一间', () => {
    const { settlement, params } = pageOf(dndGame());
    expect(settlement.novice.hungAtQuit.length).toBeGreaterThan(0);
    const none = screenOf({ ...settlement, you: { ...settlement.you, hungAtQuit: [] } }, params);
    expect(notesIn(none)).toEqual([text.unfinishedNote]);
    const one = screenOf({ ...settlement, you: { ...settlement.you, hungAtQuit: [1305] } }, params);
    expect(notesIn(one)).toEqual([text.unfinishedNote, text.hungNote([1305])]);
    expect(text.hungNote([1305])).toBe('1305 到你收工时还挂着请勿打扰，不算没做完');
    const youOnly = screenOf({ ...settlement, novice: { ...settlement.novice, hungAtQuit: [] } }, params);
    expect(notesIn(youOnly)).toEqual([text.unfinishedNote, text.hungNote(settlement.you.hungAtQuit)]);
  });

  it('cleanGame：只有一行罚时，三格都是没有；表下没有"按真相算"那一句，只有还挂着的那一句', () => {
    const { settlement, html } = pageOf(cleanGame());
    expect(rowsIn(html)).toEqual(['returned', 'penalties', 'equivalentFinish', 'walked']);
    expect(rowOf(html, 'penalties')).toContain(`<th scope="row">${text.penalties}</th>`);
    expect(cellOf(html, 'penalties', 'you')).toBe(text.noPenalty);
    expect(cellOf(html, 'penalties', 'novice')).toBe(text.noPenalty);
    expect(cellOf(html, 'penalties', 'oracle')).toBe(text.noPenalty);
    expect(notesIn(html)).toEqual([text.hungNote(settlement.you.hungAtQuit)]);
    expect(settlement.you.hungAtQuit).toEqual([1202, 1203, 1204, 1205, 1206, 1207, 1208, 1301, 1302, 1303, 1304, 1305, 1306, 1307]);
  });

  it('cutGame：你的 1201 到下班也没做完，画虚线圈（is-unfinished），不写数字，提示文字是 unfinishedTitle；图例有没做完', () => {
    const { html } = pageOf(cutGame());
    const cut = knotsIn(html).filter((knot) => knot.side === 'you' && knot.unfinished);
    expect(cut).toEqual([
      { side: 'you', unfinished: true, room: 1201, title: text.unfinishedTitle(text.you, 1201, '16:51', '17:00', false), order: null },
    ]);
    expect(html).toContain('<g class="rm-knot is-you is-unfinished"');
    expect(legendIn(html)).toContain('unfinished');
    expect(html).toContain(text.unfinished);
    expect(text.unfinishedTitle(text.you, 1201, '16:51', '17:00', false)).toBe('你 16:51 开始打扫 1201，17:00 停下，到下班也没做完');
  });

  it('oddCutGame（ODD_PARAMS）：虚线圈的提示文字的钟点从参数读（16:25 到 16:30 停下）；图例只写没做完，不写钟点', () => {
    const { params, html } = pageOf(oddCutGame());
    const hardStop = toClock(params.shift.hardStop);
    expect(hardStop).toBe('16:30');
    expect(knotsIn(html).filter((knot) => knot.side === 'you')).toEqual([
      { side: 'you', unfinished: true, room: 301, title: text.unfinishedTitle(text.you, 301, '16:25', hardStop, false), order: null },
    ]);
    expect(html).toContain(text.unfinished);
    expect(text.unfinished).not.toMatch(/\d/);
  });

  it('只看你、你只有到下班也没做完的房间（cutGame、oddCutGame）：图例有"没做完"，没有"打扫"', () => {
    for (const game of [cutGame(), oddCutGame()]) {
      const settlement = settle(game.world, game.state);
      const html = renderToStaticMarkup(
        <RouteMap logs={logsOf(settlement)} params={game.world.params} shown="you" rival="novice" stamp={null} />,
      );
      expect(knotsIn(html).every((knot) => knot.unfinished)).toBe(true);
      expect(knotsIn(html).length).toBeGreaterThan(0);
      expect(legendIn(html)).toContain('unfinished');
      expect(legendIn(html)).not.toContain('knot');
      expect(html).not.toContain(text.knot);
    }
  });

  it('refusedGame：你在 1203 门外的叉，原因是敲门被拒，提示文字是 crossTitle.knockRefused；图例写白跑：敲门被拒', () => {
    const { html } = pageOf(refusedGame());
    expect(crossesIn(html).filter((cross) => cross.side === 'you')).toEqual([
      { side: 'you', room: 1203, cause: 'knockRefused', title: text.crossTitle.knockRefused(text.you, 1203, '08:32') },
    ]);
    expect(legendIn(html)).toContain('cross');
    expect(html).toContain(text.cross([text.crossCause.knockRefused]));
    expect(text.cross([text.crossCause.knockRefused])).toBe('白跑：敲门被拒');
  });

  it('refusedGame：叉是两条交叉的短线，交在叉的中心（routeDrawing 给的），半边长 CROSS_ARM', () => {
    const { settlement, params, html } = pageOf(refusedGame());
    const [cross] = routeDrawing(routeOf(settlement.you.log, params), floorGeometry(params), 'you').crosses;
    if (cross === undefined) throw new Error('你没有叉');
    const { x, y } = cross.center;
    const a = CROSS_ARM;
    expect(html).toContain(
      `<g class="rm-cross is-you" data-side="you" data-room="1203" data-cause="knockRefused"><title>${text.crossTitle.knockRefused(text.you, 1203, '08:32')}</title><path d="M${x - a} ${y - a}L${x + a} ${y + a}M${x - a} ${y + a}L${x + a} ${y - a}"></path></g>`,
    );
  });

  it('深度冻结的结算数据和事后看照样画得出来，和没冻结时逐字相同', () => {
    const game = dndGame();
    const found = hindsight(game.world, game.state);
    const html = screenOf(settle(game.world, game.state), game.world.params, found);
    expect(screenOf(deepFreeze(settle(game.world, game.state)), game.world.params, deepFreeze(found))).toBe(html);
    expect(pageOf(game).html).toBe(screenOf(deepFreeze(settle(game.world, game.state)), game.world.params));
  });
});

describe('轨迹图：只看一边', () => {
  const { settlement, params } = pageOf(refusedGame());
  const logs = logsOf(settlement);
  const mapOf = (shown: RouteShown, rival: Rival = 'novice'): string =>
    renderToStaticMarkup(<RouteMap logs={logs} params={params} shown={shown} rival={rival} stamp={null} />);

  it.each([
    ['you', 'you'],
    ['rival', 'novice'],
  ] as const)('shown 为 %s（对手是新手）：只有 %s 那一边的线、结、叉和圆点；图例只列那一条线', (shown, side) => {
    const html = mapOf(shown);
    const others = (['you', 'novice', 'oracle'] as const).filter((other) => other !== side);
    for (const mark of ['rm-line', 'rm-knot', 'rm-cross', 'rm-wait']) {
      for (const other of others) expect(html, `${mark} ${other}`).not.toContain(`${mark} is-${other}`);
    }
    expect(linesIn(html).map((line) => line.side)).toEqual([side]);
    expect(knotsIn(html).length).toBeGreaterThan(0);
    expect(knotsIn(html).every((knot) => knot.side === side)).toBe(true);
    expect(legendIn(html).filter((mark) => mark.startsWith('line-'))).toEqual([`line-${side}`]);
  });

  it('只看你、你一次都没等（busyGame）：没有你的等待圆点，图例没有"等待"', () => {
    const game = busyGame();
    const busy = settle(game.world, game.state);
    const html = renderToStaticMarkup(<RouteMap logs={logsOf(busy)} params={game.world.params} shown="you" rival="novice" stamp={null} />);
    expect(waitsIn(html)).toEqual([]);
    expect(legendIn(html)).toEqual(['line-you', 'knot']);
    expect(html).not.toContain(text.wait);
  });

  it('两条都看等于你加对手：只看一边的记号都在两条都看的图里（对手是新手、全知各一次）', () => {
    for (const rival of ['novice', 'oracle'] as const) {
      const both = mapOf('both', rival);
      for (const shown of ['you', 'rival'] as const) {
        for (const knot of knotsIn(mapOf(shown, rival))) expect(knotsIn(both), `${rival} ${shown}`).toContainEqual(knot);
      }
      expect(crossesIn(mapOf('you', rival))).toEqual(crossesIn(both).filter((cross) => cross.side === 'you'));
      expect(new Set(linesIn(both).map((line) => line.side))).toEqual(new Set(['you', rival]));
    }
  });
});

describe('两排切换', () => {
  it.each(['both', 'you', 'rival'] as const)('看哪几条：shown 为 %s 时那个按钮按下，别的没按下', (shown) => {
    const html = renderToStaticMarkup(<ShownSwitch shown={shown} rival="novice" onShow={ignore} />);
    expect(switchIn(html, 'data-shown').map(([value, pressed]) => [value, pressed])).toEqual([
      ['both', shown === 'both'],
      ['you', shown === 'you'],
      ['rival', shown === 'rival'],
    ]);
  });

  it('看哪几条：只看对手的那个按钮写对手的名字，另两个不变', () => {
    const texts = (rival: Rival): string[] =>
      switchIn(renderToStaticMarkup(<ShownSwitch shown="both" rival={rival} onShow={ignore} />), 'data-shown').map(([, , label]) => label);
    expect(texts('novice')).toEqual([text.shownBoth, text.shownYou, '只看新手']);
    expect(texts('oracle')).toEqual([text.shownBoth, text.shownYou, '只看全知']);
  });

  it.each(['novice', 'oracle'] as const)('和谁比：rival 为 %s 时那个按钮按下；按钮写新手、全知，前面写组名', (rival) => {
    const html = renderToStaticMarkup(<RivalSwitch rival={rival} onRival={ignore} />);
    expect(switchIn(html, 'data-rival')).toEqual([
      ['novice', rival === 'novice', text.novice],
      ['oracle', rival === 'oracle', text.oracle],
    ]);
    expect(html).toContain(`aria-label="${text.rivalLabel}"`);
    expect(text.rivalLabel).toBe('和谁比');
  });
});

describe('点击这条路：把组件当函数调，查返回的元素树', () => {
  it('结算页：回到班次、再玩这一局、换一局、回首页的按钮只挂了 onClick，就是传进来的回调；复制链接收到的是 onCopyLink、复制挑战收到的是 onCopyChallenge；你的记录收到的就是 record', () => {
    const game = leadGame();
    const result = scoredPlay(455, 12, 30);
    const props: SettlementScreenProps = {
      settlement: settle(game.world, game.state),
      params: game.world.params,
      hindsight: null,
      record: { play: 1, result, first: result, previousBest: null, stale: false, saved: true },
      onBack: () => undefined,
      onReplay: () => undefined,
      onNewShift: () => undefined,
      onHome: () => undefined,
      onCopyLink: () => Promise.resolve(true),
      onCopyChallenge: () => Promise.resolve(false),
    };
    const tree = callInRender(SettlementScreen, props);
    const cases = [
      ['st-back', props.onBack],
      ['st-replay', props.onReplay],
      ['st-new', props.onNewShift],
      ['st-home', props.onHome],
    ] as const;
    for (const [name, callback] of cases) {
      const [button, ...more] = withClass(tree, name);
      if (button === undefined || more.length > 0) throw new Error(`${name} 应当正好一个`);
      expect(Object.keys(propsOf(button)).filter((key) => /^on[A-Z]/.test(key)), name).toEqual(['onClick']);
      expect(propsOf(button).onClick, name).toBe(callback);
    }
    expect(propsOf(onlyElement(tree, CopyLink)).onCopy).toBe(props.onCopyLink);
    expect(propsOf(onlyElement(tree, CopyLink)).onCopyChallenge).toBe(props.onCopyChallenge);
    expect(propsOf(onlyElement(tree, RecordBlock)).outcome).toBe(props.record);
  });

  it('结算页：两排切换和轨迹图开始都是新手、两条都看；轨迹图收到的是三边的日志和 params；事后看那一块收到 hindsight、mess 和 params；结论的 h2 挂了 ref、tabIndex 为 -1', () => {
    const game = cutGame();
    const settlement = scoredSettle(game.world, game.state);
    const found: Hindsight = { moments: THREE_MOMENTS, refusals: [] };
    const tree = callInRender(SettlementScreen, {
      settlement,
      params: game.world.params,
      hindsight: found,
      record: null,
      onBack: ignore,
      onReplay: ignore,
      onNewShift: ignore,
      onHome: ignore,
      onCopyLink: copyNothing,
      onCopyChallenge: copyNothing,
    });
    const rivalSwitch = propsOf(onlyElement(tree, RivalSwitch));
    expect(rivalSwitch.rival).toBe('novice');
    expect(typeof rivalSwitch.onRival).toBe('function');
    const shownSwitch = propsOf(onlyElement(tree, ShownSwitch));
    expect(shownSwitch.shown).toBe('both');
    expect(shownSwitch.rival).toBe('novice');
    expect(typeof shownSwitch.onShow).toBe('function');
    const map = propsOf(onlyElement(tree, RouteMap)) as unknown as RouteMapProps;
    expect(map.shown).toBe('both');
    expect(map.rival).toBe('novice');
    expect(map.logs.you).toBe(settlement.you.log);
    expect(map.logs.novice).toBe(settlement.novice.log);
    expect(map.logs.oracle).toBe(settlement.oracle.log);
    expect(map.params).toBe(game.world.params);
    // 没有事件、没违规的班次不盖章。
    expect(map.stamp).toBeNull();
    const block = propsOf(onlyElement(tree, HindsightBlock)) as unknown as HindsightBlockProps;
    expect(block.hindsight).toBe(found);
    expect(block.mess).toBe(settlement.mess);
    expect(block.params).toBe(game.world.params);
    // 两个 h2：结论和轨迹图的标题，只有结论能取得焦点（事后看的标题在 HindsightBlock 里，这里没有展开）。
    const headings = elementsIn(tree).filter((element) => element.type === 'h2');
    expect(headings.map((heading) => propsOf(heading).tabIndex)).toEqual([-1, undefined]);
    const [verdict] = headings;
    if (verdict === undefined) throw new Error('没有结论的 h2');
    expect(propsOf(verdict).ref).toEqual({ current: null });
  });

  it('看哪几条：每个按钮只挂了 onClick，一调用就把它那个值交给 onShow，正好一次', () => {
    for (const option of ['both', 'you', 'rival'] as const) {
      const shown: RouteShown[] = [];
      const tree = callInRender(ShownSwitch, { shown: 'both', rival: 'novice', onShow: (value: RouteShown) => shown.push(value) });
      const button = elementsIn(tree).find((element) => element.type === 'button' && propsOf(element)['data-shown'] === option);
      if (button === undefined) throw new Error(`没有 ${option} 那个按钮`);
      expect(Object.keys(propsOf(button)).filter((key) => /^on[A-Z]/.test(key))).toEqual(['onClick']);
      const onClick = propsOf(button).onClick;
      if (typeof onClick !== 'function') throw new Error('onClick 不是函数');
      onClick();
      expect(shown).toEqual([option]);
    }
  });

  it('和谁比：每个按钮只挂了 onClick，一调用就把它那个值交给 onRival，正好一次', () => {
    for (const option of ['novice', 'oracle'] as const) {
      const rivals: Rival[] = [];
      const tree = callInRender(RivalSwitch, { rival: 'novice', onRival: (value: Rival) => rivals.push(value) });
      const button = elementsIn(tree).find((element) => element.type === 'button' && propsOf(element)['data-rival'] === option);
      if (button === undefined) throw new Error(`没有 ${option} 那个按钮`);
      expect(Object.keys(propsOf(button)).filter((key) => /^on[A-Z]/.test(key))).toEqual(['onClick']);
      const onClick = propsOf(button).onClick;
      if (typeof onClick !== 'function') throw new Error('onClick 不是函数');
      onClick();
      expect(rivals).toEqual([option]);
    }
  });

  it('动作栏：班次结束以后"看结算"只挂了 onClick，就是 onSettlement，还挂了 ref；主界面把 onSettlement 原样交给动作栏', () => {
    const world = controlledWorld({ 1201: stayover() });
    const ended = play(world, waitUntil(world, play(world, waitUntil(world, initial(world), 120), act.break()), 510), act.finish());
    const view = observe(world, ended);
    const onSettlement = (): void => undefined;
    const base = { view, params: world.params, onSelect: (_action: Action) => undefined, onCancel: ignore, onConfirm: ignore };
    const [button, ...more] = withClass(callInRender(ActionBar, { ...base, preview: null, onSettlement }), 'ab-settle');
    if (button === undefined || more.length > 0) throw new Error('"看结算"应当正好一个');
    expect(Object.keys(propsOf(button)).filter((key) => /^on[A-Z]/.test(key))).toEqual(['onClick']);
    expect(propsOf(button).onClick).toBe(onSettlement);
    expect(propsOf(button).ref).toEqual({ current: null });
    const screen = callInRender(ShiftScreen, { ...base, selected: null, onSettlement });
    expect(propsOf(onlyElement(screen, ActionBar)).onSettlement).toBe(onSettlement);
  });

  it('主界面的游戏名挂了 ref、tabIndex 为 -1（开新的一班时取得焦点）；画出来是 <h1 tabindex="-1">', () => {
    const world = controlledWorld({ 1201: stayover() });
    const view = observe(world, initial(world));
    const props = { view, params: world.params, selected: null, onSelect: (_action: Action) => undefined, onCancel: ignore, onConfirm: ignore };
    const heading = propsOf(onlyElement(callInRender(ShiftScreen, props), 'h1'));
    expect(heading.tabIndex).toBe(-1);
    expect(heading.ref).toEqual({ current: null });
    expect(renderToStaticMarkup(<ShiftScreen {...props} />)).toContain(`<h1 tabindex="-1">${zhUi.title}</h1>`);
  });
});

const SETTLEMENT_WIRING: readonly (readonly [string, string])[] = [
  ['对手从新手开始', "const [rival, setRival] = useState<Rival>('novice');"],
  ['显示切换的状态从两条都看开始', "const [shown, setShown] = useState<RouteShown>('both');"],
  ['对手切换按状态画，点了换状态', '<RivalSwitch rival={rival} onRival={setRival} />'],
  ['显示切换按状态和对手画，点了换状态', '<ShownSwitch shown={shown} rival={rival} onShow={setShown} />'],
  [
    '轨迹图按状态和对手画，画的是三边的日志',
    '<RouteMap logs={{ you: you.log, novice: novice.log, oracle: oracle.log }} params={params} shown={shown} rival={rival} stamp={stampOf(settlement)} />',
  ],
  ['事后看那一块拿 hindsight、房里多乱和 params', '<HindsightBlock hindsight={hindsight} mess={settlement.mess} params={params} />'],
  ['结论挂上以后取得焦点', 'useEffect(() => { headingRef.current?.focus(); }, []);'],
  ['焦点放在结论的 h2 上', '<h2 tabIndex={-1} ref={headingRef}>'],
];

const ACTION_BAR_WIRING: readonly (readonly [string, string])[] = [
  ['从结算页回来时焦点落在"看结算"上', 'useEffect(() => { if (ended) settleRef.current?.focus(); }, [ended]);'],
  ['"看结算"挂上 ref', 'ref={settleRef}'],
];

const SHIFT_SCREEN_WIRING: readonly (readonly [string, string])[] = [
  ['刚开的一班：日志是空的', 'const fresh = view.log.length === 0;'],
  ['开新的一班时焦点落在游戏名上', 'useEffect(() => { if (fresh) headingRef.current?.focus(); }, [fresh]);'],
  ['游戏名挂上 ref，能取得焦点', '<h1 tabIndex={-1} ref={headingRef}>'],
];

describe('接线（照源码查）', () => {
  it('结算页：对手和显示切换的状态、两排切换、轨迹图和事后看都接上了，结论挂上以后取得焦点', () => {
    expect(missingWiring(settlementSource, SETTLEMENT_WIRING)).toEqual([]);
  });

  it('动作栏："看结算"画出来时取得焦点', () => {
    expect(missingWiring(actionBarSource, ACTION_BAR_WIRING)).toEqual([]);
  });

  it('主界面：开新的一班时游戏名取得焦点', () => {
    expect(missingWiring(shiftScreenSource, SHIFT_SCREEN_WIRING)).toEqual([]);
  });

  it('自检：几种写错的样子都会被抓到', () => {
    const settlementProblems = (source: string): string[] => missingWiring(source, SETTLEMENT_WIRING);
    const actionBarProblems = (source: string): string[] => missingWiring(source, ACTION_BAR_WIRING);
    const shiftScreenProblems = (source: string): string[] => missingWiring(source, SHIFT_SCREEN_WIRING);
    /** 说明、改哪个文件、查的函数、把哪一段（正好一处）换成什么。 */
    const broken: readonly (readonly [string, string, (source: string) => string[], string, string])[] = [
      ['开始只看你', settlementSource, settlementProblems, "useState<RouteShown>('both')", "useState<RouteShown>('you')"],
      ['对手从全知开始', settlementSource, settlementProblems, "useState<Rival>('novice')", "useState<Rival>('oracle')"],
      ['切换按钮点了不换状态', settlementSource, settlementProblems, 'onShow={setShown}', 'onShow={() => undefined}'],
      ['对手切换点了不换对手', settlementSource, settlementProblems, 'onRival={setRival}', 'onRival={() => undefined}'],
      ['对手切换按钮写死新手按下', settlementSource, settlementProblems, '<RivalSwitch rival={rival}', '<RivalSwitch rival="novice"'],
      ['显示切换写死对手是新手：只看对手的按钮不跟着换名字', settlementSource, settlementProblems, 'shown={shown} rival={rival} onShow', 'shown={shown} rival="novice" onShow'],
      ['轨迹图写死两条都看', settlementSource, settlementProblems, 'params={params} shown={shown}', 'params={params} shown="both"'],
      ['轨迹图写死对手是新手', settlementSource, settlementProblems, 'shown={shown} rival={rival} stamp', 'shown={shown} rival="novice" stamp'],
      ['轨迹图不盖章', settlementSource, settlementProblems, 'stamp={stampOf(settlement)}', 'stamp={null}'],
      ['轨迹图画了两遍你的日志', settlementSource, settlementProblems, 'novice: novice.log', 'novice: you.log'],
      ['全知的线画的是新手的日志', settlementSource, settlementProblems, 'oracle: oracle.log', 'oracle: novice.log'],
      ['事后看那一块总是正在算', settlementSource, settlementProblems, '<HindsightBlock hindsight={hindsight}', '<HindsightBlock hindsight={null}'],
      ['结论不取得焦点', settlementSource, settlementProblems, 'headingRef.current?.focus();', ''],
      ['焦点放在别处：h2 没挂 ref', settlementSource, settlementProblems, 'tabIndex={-1} ref={headingRef}', 'tabIndex={-1}'],
      ['回来时不取得焦点', actionBarSource, actionBarProblems, 'if (ended) settleRef.current?.focus();', ''],
      ['取得焦点的依赖写成空数组', actionBarSource, actionBarProblems, '}, [ended]);', '}, []);'],
      ['"看结算"没挂 ref', actionBarSource, actionBarProblems, 'ref={settleRef}', ''],
      ['开新的一班时不取得焦点', shiftScreenSource, shiftScreenProblems, 'if (fresh) headingRef.current?.focus();', ''],
      ['每画一次都取得焦点（依赖写错）', shiftScreenSource, shiftScreenProblems, '}, [fresh]);', '});'],
      ['做过动作也算刚开的一班', shiftScreenSource, shiftScreenProblems, 'view.log.length === 0', 'view.log.length >= 0'],
      ['游戏名没挂 ref', shiftScreenSource, shiftScreenProblems, '<h1 tabIndex={-1} ref={headingRef}>', '<h1 tabIndex={-1}>'],
    ];
    for (const [label, source, problemsOf, search, replace] of broken) {
      expect(source.split(search).length - 1, `${label}：源码里正好有一处`).toBe(1);
      expect(problemsOf(source.split(search).join(replace)), label).not.toEqual([]);
    }
  });
});
