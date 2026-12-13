/**
 * 结算页（src/ui/SettlementScreen.tsx）和轨迹图（src/ui/RouteMap.tsx）的渲染测试：在 Node 里用 react-dom/server 渲染成
 * HTML 字符串，局面用 tests/helpers/settlement.ts 的，经 settle 得到结算数据。预期的文字从 zh/ui.ts 的表里取，成绩从 score
 * 和 settle 算，坐标从 route.ts 的 routeOf、routeDrawing 和 floorGeometry 算，不写死。不套 LanguageProvider（中文）；
 * 用测试语言画的在 tests/ui-language.test.tsx。
 *
 * 1. 结算页：页头、结论（早、晚、一样，图标所在的那一节带编号的类名）、结论前面的图标（早是对勾、晚是向下的箭头、一样是
 *    等号，三种各查一次）、结论下面三句、成绩表的列（colgroup：行头一列，你、新手两列）、行和格子（还完车和等效下班时间
 *    分开写，强制下班的说明挂在那一边，罚时的格子带房号，一类都没罚过时只有一行罚时）、表下的说明（没做完的按真相算；
 *    你收工时还挂着请勿打扰的房间不算没做完，只按你的 hungAtQuit 写，空的不写）、三个按钮、显示切换、DOM 的顺序（成绩表在
 *    轨迹图前面）。
 * 2. 轨迹图：两条线的点就是 routeDrawing 的点；结的编号、提示文字；等待的圆点；截断的结、被拒的叉；图例只列画了的（只有
 *    截断的结时不列"打扫"，截断的钟点从参数读，ODD_PARAMS 是 16:30）；shown 为 you、novice 时只画那一边；深度冻结的
 *    结算数据照样画得出来。
 * 3. 点击这条路（tests/helpers/probe.tsx 的探针）：结算页的四个按钮和复制链接收到的就是传进来的回调，切换按钮点了交给
 *    onShow 那一个值，轨迹图收到的是两边的日志；班次结束后动作栏的"看结算"点了调 onSettlement，主界面把它交给动作栏；
 *    主界面的游戏名挂了 ref、tabIndex 为 -1。
 * 4. 接线（照源码查）：显示切换的状态从两条都看开始、切换按钮和轨迹图都按它画；结论挂上以后取得焦点；从结算页回来时
 *    "看结算"取得焦点；开新的一班（日志是空的）时主界面的游戏名取得焦点。effect 和 useState 在服务端渲染里看不到；
 *    自检把几种写错的样子写进源码试过，都会被抓到。
 * 测不到的留给 npm run dev 的手动检查：样式（宽屏两栏、窄屏一列、线型和颜色）、真的点切换、真的取得焦点。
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
import { StatusIcon, VerdictIcon } from '../src/ui/icons';
import { RouteMap, type RouteMapProps } from '../src/ui/RouteMap';
import { CROSS_ARM, routeDrawing, routeOf, waitRadius, type RouteShown, type Side } from '../src/ui/route';
import { settle, verdictOf, type Settlement, type VerdictCode } from '../src/ui/settlement';
import { SettlementScreen, ShownSwitch, type SettlementScreenProps } from '../src/ui/SettlementScreen';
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
  type Game,
} from './helpers/settlement';
import { controlledWorld, stayover } from './helpers/world';

const text = zhUi.settlement;

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;
const copyNothing = (): Promise<boolean> => Promise.resolve(false);

/** 局面结束以后的结算数据和画出来的结算页。 */
function pageOf(game: Game): { readonly settlement: Settlement; readonly params: Params; readonly html: string } {
  const settlement = settle(game.world, game.state);
  const params = game.world.params;
  return { settlement, params, html: screenOf(settlement, params) };
}

/** 成绩表一行的 HTML。 */
function rowOf(html: string, name: string): string {
  const match = new RegExp(`<tr class="st-row" data-row="${name}">([\\s\\S]*?)</tr>`).exec(html);
  if (match?.[1] === undefined) throw new Error(`成绩表里没有 ${name} 那一行`);
  return match[1];
}

/** 成绩表一行里一边的那一格（去掉标签以后的字，标签之间不加空格）。 */
function cellOf(html: string, name: string, side: Side): string {
  const match = new RegExp(`<td data-side="${side}">([\\s\\S]*?)</td>`).exec(rowOf(html, name));
  if (match?.[1] === undefined) throw new Error(`${name} 那一行没有 ${side} 那一格`);
  return match[1].replace(/<[^>]+>/g, '');
}

/** 成绩表的行，按出现的顺序。 */
function rowsIn(html: string): string[] {
  return [...html.matchAll(/<tr class="st-row" data-row="(\w+)">/g)].map((match) => match[1] ?? '');
}

/** 表下的说明，按出现的顺序。 */
function notesIn(html: string): string[] {
  return [...html.matchAll(/<p class="st-note">([^<]*)<\/p>/g)].map((match) => match[1] ?? '');
}

/** 结算数据直接画成结算页（不经局面，用来改动结算数据里的一项）。 */
function screenOf(settlement: Settlement, params: Params): string {
  return renderToStaticMarkup(
    <SettlementScreen
      settlement={settlement}
      params={params}
      onBack={ignore}
      onReplay={ignore}
      onNewShift={ignore}
      onHome={ignore}
      onCopyLink={copyNothing}
    />,
  );
}

/** 结论那一句（h2 里图标后面的字）。 */
function verdictIn(html: string): string {
  const match = /<h2 tabindex="-1"><svg[\s\S]*?<\/svg>([^<]*)<\/h2>/.exec(html);
  if (match?.[1] === undefined) throw new Error('没有结论');
  return match[1];
}

interface KnotSeen {
  readonly side: string;
  readonly cut: boolean;
  readonly room: number;
  readonly title: string;
  readonly order: number;
}

/** 图上的结，按出现的顺序。 */
function knotsIn(html: string): KnotSeen[] {
  const pattern =
    /<g class="rm-knot is-(you|novice)( is-cut)?" data-side="(?:you|novice)" data-room="(\d+)"><title>([^<]*)<\/title><circle[^>]*><\/circle><text class="rm-knot-order"[^>]*>(\d+)<\/text><\/g>/g;
  return [...html.matchAll(pattern)].map((match) => ({
    side: match[1] ?? '',
    cut: match[2] !== undefined,
    room: Number(match[3]),
    title: match[4] ?? '',
    order: Number(match[5]),
  }));
}

/** 图上的叉：哪一边、房号、提示文字。 */
function crossesIn(html: string): { readonly side: string; readonly room: number; readonly title: string }[] {
  const pattern = /<g class="rm-cross is-(you|novice)" data-side="(?:you|novice)" data-room="(\d+)"><title>([^<]*)<\/title><path d="[^"]*"><\/path><\/g>/g;
  return [...html.matchAll(pattern)].map((match) => ({ side: match[1] ?? '', room: Number(match[2]), title: match[3] ?? '' }));
}

/** 图上的等待圆点。 */
function waitsIn(html: string): { readonly side: string; readonly x: number; readonly y: number; readonly r: number; readonly title: string }[] {
  const pattern =
    /<circle class="rm-wait is-(you|novice)" data-side="(?:you|novice)" cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"><title>([^<]*)<\/title><\/circle>/g;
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
  const pattern = /<polyline class="rm-line is-(you|novice)" data-side="(?:you|novice)" points="([^"]*)"><title>([^<]*)<\/title><\/polyline>/g;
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
  const { you, novice } = settlement;

  it('页头：游戏名、难度档、"结算"、回到班次', () => {
    expect(html).toContain(
      `<header class="st-header"><h1>${zhUi.title}</h1><span class="st-tier">${zhUi.tier.standard}</span><span class="st-title">${text.title}</span><button type="button" class="st-back st-button">${text.back}</button></header>`,
    );
  });

  it('结论是早几分钟，那一节带 is-ahead；下面是两边的等效下班时间、等效下班时间怎么算、新手是谁', () => {
    expect(settlement.lead).toBeGreaterThan(0);
    expect(verdictIn(html)).toBe(text.ahead(settlement.lead));
    expect(html).toContain('<section class="st-verdict is-ahead">');
    expect(html).toContain(
      `<p class="st-headline">${text.headline(toClock(155), toClock(novice.score.equivalentFinish))}</p>`,
    );
    expect(toClock(155)).toBe('11:05');
    expect(html).toContain(`<p class="st-formula">${text.formula}</p>`);
    expect(html).toContain(`<p class="st-about">${text.noviceAbout}</p>`);
  });

  it('成绩表的列：caption 后面是 colgroup，行头一列（st-col-head），你、新手两列（st-col-side，等宽由样式定）', () => {
    expect(html).toContain(
      `<caption>${text.tableLabel}</caption><colgroup><col class="st-col-head"/><col class="st-col-side"/><col class="st-col-side"/></colgroup><thead>`,
    );
  });

  it('成绩表的行：还完车、贵宾超时、等效下班时间、步行；没有催房、没做完、罚时那一行', () => {
    expect(rowsIn(html)).toEqual(['returned', 'vipLate', 'equivalentFinish', 'walked']);
    expect(rowOf(html, 'vipLate')).toContain(`<th scope="row">${text.penaltyKind.vipLate}</th>`);
    expect(html).toContain(
      `<thead><tr><td></td><th scope="col" data-side="you">${text.you}</th><th scope="col" data-side="novice">${text.novice}</th></tr></thead>`,
    );
  });

  it('还完车和等效下班时间各写各的：新手那两格不同（还完车没写成等效下班时间）', () => {
    for (const side of ['you', 'novice'] as const) {
      expect(cellOf(html, 'returned', side)).toBe(toClock(settlement[side].score.finishMinute));
      expect(cellOf(html, 'equivalentFinish', side)).toBe(toClock(settlement[side].score.equivalentFinish));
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

  it('你的贵宾超时那一格是没有，新手的是 1 间 1307、罚 30 分钟；你的步行是 18 分钟', () => {
    expect(cellOf(html, 'vipLate', 'you')).toBe(text.noPenalty);
    expect(cellOf(html, 'vipLate', 'novice')).toBe(text.penalty([1307], 30));
    expect(cellOf(html, 'walked', 'you')).toBe(text.minutes(18));
    expect(cellOf(html, 'walked', 'novice')).toBe(text.minutes(novice.score.walkedMinutes));
    expect(you.score.walkedMinutes).toBe(18);
  });

  it('三个切换按钮，两条都看是按下的；再玩这一局、换一局、回首页三个按钮和复制链接都在；成绩表和按钮在轨迹图前面', () => {
    const shown = [...html.matchAll(/<button type="button" class="st-button" data-shown="(\w+)" aria-pressed="(\w+)">([^<]*)<\/button>/g)];
    expect(shown.map((match) => [match[1], match[2], match[3]])).toEqual([
      ['both', 'true', text.shownBoth],
      ['you', 'false', text.shownYou],
      ['novice', 'false', text.shownNovice],
    ]);
    expect(html).toContain(`<div class="st-shown" role="group" aria-label="${text.shownLabel}">`);
    expect(html).toContain(
      `<div class="st-actions"><button type="button" class="st-replay st-button">${text.replay}</button><button type="button" class="st-new st-button">${text.newShift}</button><button type="button" class="st-home st-button">${text.home}</button><div class="copy-link">`,
    );
    expect(html.split('data-copy="link"').length - 1).toBe(1);
    expect(html.indexOf('class="st-side"')).toBeGreaterThan(html.indexOf('class="st-verdict'));
    expect(html.indexOf('class="st-side"')).toBeLessThan(html.indexOf('class="st-route"'));
    expect(html).toContain(`<h2>${text.routeTitle}</h2>`);
  });
});

describe('轨迹图：leadGame', () => {
  const { settlement, params, html } = pageOf(leadGame());
  const geometry = floorGeometry(params);

  it('两条线，points 分别是两边 routeDrawing 的点，提示文字是谁的路线', () => {
    expect(linesIn(html)).toEqual([
      { side: 'you', points: expectedPoints(settlement.you.log, params, 'you'), title: text.line(text.you) },
      { side: 'novice', points: expectedPoints(settlement.novice.log, params, 'novice'), title: text.line(text.novice) },
    ]);
    expect(html).toContain(`role="img" aria-label="${text.routeLabel}"`);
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
    expect(knots.every((knot) => !knot.cut)).toBe(true);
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

  it('图例只列画了的：两条线、打扫、等待；没有截断和被拒', () => {
    expect(legendIn(html)).toEqual(['line-you', 'line-novice', 'knot', 'wait']);
    expect(html).toContain(text.knot);
    expect(html).toContain(text.wait);
    expect(html).not.toContain(text.cross);
    expect(crossesIn(html)).toEqual([]);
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

describe('结算页：别的结论和局面', () => {
  it('evenGame：结论是和新手一样，带 is-even；behindGame：晚 5 分钟，带 is-behind', () => {
    const even = pageOf(evenGame()).html;
    expect(verdictIn(even)).toBe(text.even);
    expect(even).toContain('<section class="st-verdict is-even">');
    const behind = pageOf(behindGame()).html;
    expect(verdictIn(behind)).toBe(text.behind(5));
    expect(behind).toContain('<section class="st-verdict is-behind">');
  });

  it('forcedGame（ODD_PARAMS）：你还完车那一格后面写 16:30 起强制下班，新手没有；贵宾超时和没做完两行，表下有说明', () => {
    const { html } = pageOf(forcedGame());
    expect(cellOf(html, 'returned', 'you')).toBe(`${toClock(487)}${text.forced('16:30')}`);
    expect(cellOf(html, 'returned', 'novice')).not.toContain(text.forced('16:30'));
    expect(rowsIn(html)).toEqual(['returned', 'vipLate', 'unfinished', 'equivalentFinish', 'walked']);
    expect(rowOf(html, 'vipLate')).toContain(`<th scope="row">${text.penaltyKind.vipLate}</th>`);
    expect(rowOf(html, 'unfinished')).toContain(`<th scope="row">${text.penaltyKind.unfinished}</th>`);
    expect(cellOf(html, 'vipLate', 'you')).toBe(text.penalty([301], 35));
    expect(cellOf(html, 'unfinished', 'you')).toBe(text.penalty([301, 302], 100));
    expect(cellOf(html, 'unfinished', 'novice')).toBe(text.noPenalty);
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

  it('催房（leadGame 结束时 1201 带 30 的催房时限）：多一行催房超时，行头是催房超时，你的格子是 1 间 1201、罚 20 分钟', () => {
    const game = leadGame();
    const { html } = pageOf({ world: game.world, state: withRush(game.state, { 1201: 30 }) });
    expect(rowsIn(html)).toEqual(['returned', 'vipLate', 'rushLate', 'equivalentFinish', 'walked']);
    expect(rowOf(html, 'rushLate')).toContain(`<th scope="row">${text.penaltyKind.rushLate}</th>`);
    expect(cellOf(html, 'rushLate', 'you')).toBe(text.penalty([1201], 20));
    expect(cellOf(html, 'rushLate', 'novice')).toBe(text.noPenalty);
  });

  it('dndGame：没做完那一行你的格子是 1 间 1207、罚 45 分钟，新手的是没有；表下两句，还挂着的名单里没有收工时已经摘牌的 1207', () => {
    const { settlement, html } = pageOf(dndGame());
    expect(cellOf(html, 'unfinished', 'you')).toBe(text.penalty([1207], 45));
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

  it('cleanGame：只有一行罚时，两格都是没有；表下没有"按真相算"那一句，只有还挂着的那一句', () => {
    const { settlement, html } = pageOf(cleanGame());
    expect(rowsIn(html)).toEqual(['returned', 'penalties', 'equivalentFinish', 'walked']);
    expect(rowOf(html, 'penalties')).toContain(`<th scope="row">${text.penalties}</th>`);
    expect(cellOf(html, 'penalties', 'you')).toBe(text.noPenalty);
    expect(cellOf(html, 'penalties', 'novice')).toBe(text.noPenalty);
    expect(notesIn(html)).toEqual([text.hungNote(settlement.you.hungAtQuit)]);
    expect(settlement.you.hungAtQuit).toEqual([1202, 1203, 1204, 1205, 1206, 1207, 1208, 1301, 1302, 1303, 1304, 1305, 1306, 1307]);
  });

  it('cutGame：你的 1201 是截断的结（is-cut），提示文字是 cutTitle；图例有 17:00 停下、没做完', () => {
    const { html } = pageOf(cutGame());
    const cut = knotsIn(html).filter((knot) => knot.side === 'you' && knot.cut);
    expect(cut).toEqual([{ side: 'you', cut: true, room: 1201, title: text.cutTitle(text.you, 1201, '16:51', '17:00'), order: 1 }]);
    expect(html).toContain('<g class="rm-knot is-you is-cut"');
    expect(legendIn(html)).toContain('cut');
    expect(html).toContain(text.cut('17:00'));
  });

  it('oddCutGame（ODD_PARAMS）：截断的结的提示文字和图例的钟点从参数读（16:25 到 16:30 停下）', () => {
    const { params, html } = pageOf(oddCutGame());
    const hardStop = toClock(params.shift.hardStop);
    expect(hardStop).toBe('16:30');
    expect(knotsIn(html).filter((knot) => knot.side === 'you')).toEqual([
      { side: 'you', cut: true, room: 301, title: text.cutTitle(text.you, 301, '16:25', hardStop), order: 1 },
    ]);
    expect(html).toContain(text.cut(hardStop));
    expect(html).not.toContain(text.cut('17:00'));
  });

  it('只看你、你只有截断的结（cutGame、oddCutGame）：图例有"停下，没做完"，没有"打扫"', () => {
    for (const game of [cutGame(), oddCutGame()]) {
      const settlement = settle(game.world, game.state);
      const html = renderToStaticMarkup(
        <RouteMap logs={{ you: settlement.you.log, novice: settlement.novice.log }} params={game.world.params} shown="you" />,
      );
      expect(knotsIn(html).every((knot) => knot.cut)).toBe(true);
      expect(knotsIn(html).length).toBeGreaterThan(0);
      expect(legendIn(html)).toContain('cut');
      expect(legendIn(html)).not.toContain('knot');
      expect(html).not.toContain(text.knot);
    }
  });

  it('refusedGame：你在 1203 门外的叉，提示文字是 crossTitle；图例有敲门被拒', () => {
    const { html } = pageOf(refusedGame());
    expect(crossesIn(html).filter((cross) => cross.side === 'you')).toEqual([
      { side: 'you', room: 1203, title: text.crossTitle(text.you, 1203, '08:32') },
    ]);
    expect(legendIn(html)).toContain('cross');
    expect(html).toContain(text.cross);
  });

  it('refusedGame：叉是两条交叉的短线，交在叉的中心（routeDrawing 给的），半边长 CROSS_ARM', () => {
    const { settlement, params, html } = pageOf(refusedGame());
    const [cross] = routeDrawing(routeOf(settlement.you.log, params), floorGeometry(params), 'you').crosses;
    if (cross === undefined) throw new Error('你没有叉');
    const { x, y } = cross.center;
    const a = CROSS_ARM;
    expect(html).toContain(
      `<g class="rm-cross is-you" data-side="you" data-room="1203"><title>${text.crossTitle(text.you, 1203, '08:32')}</title><path d="M${x - a} ${y - a}L${x + a} ${y + a}M${x - a} ${y + a}L${x + a} ${y - a}"></path></g>`,
    );
  });

  it('深度冻结的结算数据照样画得出来，和没冻结时逐字相同', () => {
    const game = dndGame();
    const { html } = pageOf(game);
    const frozen = deepFreeze(settle(game.world, game.state));
    expect(screenOf(frozen, game.world.params)).toBe(html);
  });
});

describe('轨迹图：只看一边', () => {
  const { settlement, params } = pageOf(refusedGame());
  const logs: RouteMapProps['logs'] = { you: settlement.you.log, novice: settlement.novice.log };
  const mapOf = (shown: RouteShown): string => renderToStaticMarkup(<RouteMap logs={logs} params={params} shown={shown} />);

  it.each(['you', 'novice'] as const)('shown 为 %s：只有那一边的线、结、叉和圆点；图例只列那一条线', (side) => {
    const html = mapOf(side);
    const other = side === 'you' ? 'novice' : 'you';
    for (const mark of ['rm-line', 'rm-knot', 'rm-cross', 'rm-wait']) {
      expect(html, mark).not.toContain(`${mark} is-${other}`);
    }
    expect(linesIn(html).map((line) => line.side)).toEqual([side]);
    expect(knotsIn(html).length).toBeGreaterThan(0);
    expect(knotsIn(html).every((knot) => knot.side === side)).toBe(true);
    expect(legendIn(html).filter((mark) => mark.startsWith('line-'))).toEqual([`line-${side}`]);
  });

  it('只看你、你一次都没等（busyGame）：没有你的等待圆点，图例没有"等待"', () => {
    const game = busyGame();
    const settlement = settle(game.world, game.state);
    const html = renderToStaticMarkup(
      <RouteMap logs={{ you: settlement.you.log, novice: settlement.novice.log }} params={game.world.params} shown="you" />,
    );
    expect(waitsIn(html)).toEqual([]);
    expect(legendIn(html)).toEqual(['line-you', 'knot']);
    expect(html).not.toContain(text.wait);
  });

  it('两条都看等于两边都画：只看一边的记号都在两条都看的图里', () => {
    const both = mapOf('both');
    for (const side of ['you', 'novice'] as const) {
      for (const knot of knotsIn(mapOf(side))) expect(knotsIn(both)).toContainEqual(knot);
    }
    expect(crossesIn(mapOf('you'))).toEqual(crossesIn(both).filter((cross) => cross.side === 'you'));
  });
});

describe('显示切换', () => {
  it.each(['both', 'you', 'novice'] as const)('shown 为 %s：那个按钮按下，别的没按下', (shown) => {
    const html = renderToStaticMarkup(<ShownSwitch shown={shown} onShow={ignore} />);
    const pressed = [...html.matchAll(/data-shown="(\w+)" aria-pressed="(\w+)"/g)].map((match) => [match[1], match[2] === 'true']);
    expect(pressed).toEqual([
      ['both', shown === 'both'],
      ['you', shown === 'you'],
      ['novice', shown === 'novice'],
    ]);
  });
});

describe('点击这条路：把组件当函数调，查返回的元素树', () => {
  it('结算页：回到班次、再玩这一局、换一局、回首页的按钮只挂了 onClick，就是传进来的回调；复制链接收到的是 onCopyLink', () => {
    const game = leadGame();
    const props: SettlementScreenProps = {
      settlement: settle(game.world, game.state),
      params: game.world.params,
      onBack: () => undefined,
      onReplay: () => undefined,
      onNewShift: () => undefined,
      onHome: () => undefined,
      onCopyLink: () => Promise.resolve(true),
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
  });

  it('结算页：切换按钮和轨迹图开始都是两条都看；轨迹图收到的是两边的日志和 params；结论的 h2 挂了 ref、tabIndex 为 -1', () => {
    const game = cutGame();
    const settlement = settle(game.world, game.state);
    const tree = callInRender(SettlementScreen, {
      settlement,
      params: game.world.params,
      onBack: ignore,
      onReplay: ignore,
      onNewShift: ignore,
      onHome: ignore,
      onCopyLink: copyNothing,
    });
    const shownSwitch = propsOf(onlyElement(tree, ShownSwitch));
    expect(shownSwitch.shown).toBe('both');
    expect(typeof shownSwitch.onShow).toBe('function');
    const map = propsOf(onlyElement(tree, RouteMap)) as unknown as RouteMapProps;
    expect(map.shown).toBe('both');
    expect(map.logs.you).toBe(settlement.you.log);
    expect(map.logs.novice).toBe(settlement.novice.log);
    expect(map.params).toBe(game.world.params);
    // 两个 h2：结论和轨迹图的标题，只有结论能取得焦点。
    const headings = elementsIn(tree).filter((element) => element.type === 'h2');
    expect(headings.map((heading) => propsOf(heading).tabIndex)).toEqual([-1, undefined]);
    const [verdict] = headings;
    if (verdict === undefined) throw new Error('没有结论的 h2');
    expect(propsOf(verdict).ref).toEqual({ current: null });
  });

  it('显示切换：每个按钮只挂了 onClick，一调用就把它那个值交给 onShow，正好一次', () => {
    for (const option of ['both', 'you', 'novice'] as const) {
      const shown: RouteShown[] = [];
      const tree = callInRender(ShownSwitch, { shown: 'both', onShow: (value: RouteShown) => shown.push(value) });
      const button = elementsIn(tree).find((element) => element.type === 'button' && propsOf(element)['data-shown'] === option);
      if (button === undefined) throw new Error(`没有 ${option} 那个按钮`);
      expect(Object.keys(propsOf(button)).filter((key) => /^on[A-Z]/.test(key))).toEqual(['onClick']);
      const onClick = propsOf(button).onClick;
      if (typeof onClick !== 'function') throw new Error('onClick 不是函数');
      onClick();
      expect(shown).toEqual([option]);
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
  ['显示切换的状态从两条都看开始', "const [shown, setShown] = useState<RouteShown>('both');"],
  ['切换按钮按状态画，点了换状态', '<ShownSwitch shown={shown} onShow={setShown} />'],
  ['轨迹图按状态画，画的是两边的日志', '<RouteMap logs={{ you: you.log, novice: novice.log }} params={params} shown={shown} />'],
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
  it('结算页：显示切换的状态、切换按钮和轨迹图都接上了，结论挂上以后取得焦点', () => {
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
      ['切换按钮点了不换状态', settlementSource, settlementProblems, 'onShow={setShown}', 'onShow={() => undefined}'],
      ['轨迹图写死两条都看', settlementSource, settlementProblems, 'params={params} shown={shown}', 'params={params} shown="both"'],
      ['轨迹图画了两遍你的日志', settlementSource, settlementProblems, 'novice: novice.log', 'novice: you.log'],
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
