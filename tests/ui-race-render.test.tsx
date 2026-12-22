/**
 * 下班回放画出来的样子（src/ui/RaceMap.tsx、src/ui/RaceStage.tsx），服务端渲染，不需要浏览器：
 *
 * 1. RaceMap：两个圆点在那一刻的位置，拖着走过的线；每间房上半格填你做了多少，下半格填对手的；白跑的叉只留 40 分钟；贵宾房写
 *    时限，时限到了还没做完的那一边写罚了几分钟。
 * 2. RaceStage 的三种样子：正在放（只有跳到结尾）、拖着看（再放一遍、进度条、看整天）、看整天（轨迹图，下面是看哪几条线的切换）；
 *    钟点、两条跑道、谁领先的那一行、说的话；和谁比的切换。
 * 3. 正在放、你还没还完车的时候，页面的字和属性里找不到两边几点下班（tests/ui-settlement-render.test.tsx 查整页）。
 * 4. 按钮点下去、拖进度条调的是哪个回调：组件当函数调，查元素树（tests/helpers/probe.tsx）。跳到结尾、再放一遍在同一个位置上，
 *    连点两下的第二下不算：浏览器数的连点次数大于 1，或者离上一下不到半秒。点了看整天，焦点交给进度条，这一处照源码查。
 *    正在放时按 Esc 跳到结尾是结算页听的（src/ui/keyboard.ts 的 watchEscape），接线在 tests/ui-settlement-render.test.tsx 照源码查。
 *
 * 用的一场（leadGame、evenGame 的世界）：1307 是贵宾房，时限 40。你 40 做完 1307，64 做完 1201，155 还完车，没有罚时；对手 16
 * 做完 1201，57 才做完 1307，286 还完车，罚 30 分钟，等效下班时间 316。坐标取 replay.ts 的函数（tests/ui-replay.test.ts 管着）。
 */

import { useState, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { zhUi } from '../src/content/zh/ui';
import { toClock } from '../src/engine';
import { FloorBase } from '../src/ui/FloorBase';
import { floorGeometry } from '../src/ui/floorGeometry';
import { raceText, replayLineText, versusText } from '../src/ui/format';
import { RaceMap } from '../src/ui/RaceMap';
import { RaceStage, RivalSwitch, type RaceStageProps } from '../src/ui/RaceStage';
import raceStageSource from '../src/ui/RaceStage.tsx?raw';
import { fillAt, lineAt, pointAt, raceOf, trailAt, type Race } from '../src/ui/replay';
import type { VipRoom } from '../src/ui/settlement';
import { act } from './helpers/drive';
import { parseMarkup, selectAll, type MarkupElement } from './helpers/markup';
import { callInRender, elementsIn, missingWiring, onlyElement, propsOf, withClass } from './helpers/probe';
import { cardAfter, cardOf, waits } from './helpers/race';
import { evenGame, leadGame, refusedGame } from './helpers/settlement';
import { controlledWorld, HAND_PARAMS, stayover } from './helpers/world';

const STANDARD = HAND_PARAMS.standard;
const GEOMETRY = floorGeometry(STANDARD);
const VIPS: readonly VipRoom[] = [{ room: 1307, deadline: 40 }];
/** 今天的车：14:30，两边都早还完车，不会说车的事。 */
const BUS = 360;

/** 你早下班的一场（文件开头）。 */
function winning(): Race {
  const [you, rival] = [leadGame(), evenGame()];
  return raceOf(cardOf(you.world, you.state), cardOf(rival.world, rival.state), 'novice', VIPS, BUS, STANDARD, GEOMETRY);
}

/** 换过来看：你晚下班。 */
function losing(): Race {
  const [you, rival] = [evenGame(), leadGame()];
  return raceOf(cardOf(you.world, you.state), cardOf(rival.world, rival.state), 'veteran', VIPS, BUS, STANDARD, GEOMETRY);
}

function render(node: ReactNode): string {
  return renderToStaticMarkup(node);
}

/** 画出来的页面里合选择器的元素。 */
function find(html: string, selector: string): MarkupElement[] {
  return selectAll(parseMarkup(html), selector);
}

function attribute(element: MarkupElement | undefined, name: string): string | undefined {
  return element?.attributes.get(name);
}

/** 类名是 name 的每个元素里的字，按先后，去掉标签；元素里不能再有同样的标签。 */
function texts(html: string, tag: string, name: string): string[] {
  return [...html.matchAll(new RegExp(`<${tag} class="${name}"[^>]*>(.*?)</${tag}>`, 'g'))].map(([, inner = '']) =>
    inner.replace(/<[^>]*>/g, ''),
  );
}

describe('RaceMap：两边各在哪儿', () => {
  const race = winning();
  const at = (minute: number): string =>
    render(<RaceMap race={race} geometry={GEOMETRY} minute={minute} vips={VIPS} params={STANDARD} label="回放" />);

  it('一张图：底图和轨迹图的一样，有名称', () => {
    const html = at(0);
    const base = render(
      <svg>
        <FloorBase geometry={GEOMETRY} />
      </svg>,
    ).replace(/^<svg>|<\/svg>$/g, '');
    expect(html).toContain(base);
    const [map] = find(html, 'svg.race-map');
    expect(attribute(map, 'role')).toBe('img');
    expect(attribute(map, 'aria-label')).toBe('回放');
    expect(attribute(map, 'viewBox')).toBe(`0 0 ${GEOMETRY.width} ${GEOMETRY.height}`);
  });

  it('两个圆点在那一刻的位置，你的大一点、画在上面；走过的线拖到圆点', () => {
    for (const minute of [0, 5.5, 40, 120, 286]) {
      const html = at(minute);
      const dots = find(html, 'circle.race-dot');
      expect(dots.map((dot) => attribute(dot, 'class'))).toEqual(['race-dot is-rival', 'race-dot is-you']);
      const [rival, you] = dots;
      expect([attribute(you, 'cx'), attribute(you, 'cy')].map(Number)).toEqual(Object.values(pointAt(race.you, minute)));
      expect([attribute(rival, 'cx'), attribute(rival, 'cy')].map(Number)).toEqual(Object.values(pointAt(race.rival, minute)));
      expect(Number(attribute(you, 'r'))).toBeGreaterThan(Number(attribute(rival, 'r')));
      const trails = find(html, 'polyline.race-trail');
      expect(trails.map((trail) => attribute(trail, 'class'))).toEqual(['race-trail is-rival', 'race-trail is-you']);
      for (const [index, side] of [race.rival, race.you].entries()) {
        expect(attribute(trails[index], 'points')).toBe(trailAt(side, minute).map(({ x, y }) => `${x},${y}`).join(' '));
      }
    }
  });

  it('每间房一格：上半格填你做了多少，下半格填对手的，房号写着', () => {
    // 25：你在 1307 里做了一半（10 到 40），对手做完了 1201，还没到 1307（27 到）。
    const html = at(25);
    const rooms = find(html, 'g.race-room');
    expect(rooms.map((room) => Number(attribute(room, 'data-room')))).toEqual(GEOMETRY.rooms.map(({ id }) => id));
    expect(texts(html, 'text', 'race-id')).toEqual(GEOMETRY.rooms.map(({ id }) => `${id}`));
    for (const box of GEOMETRY.rooms) {
      const fills = find(html, `g[data-room="${box.id}"] > rect.race-fill`);
      expect(fills.map((fill) => attribute(fill, 'class'))).toEqual(['race-fill is-you', 'race-fill is-rival']);
      const [you, rival] = fills.map((fill) => ['x', 'y', 'width', 'height'].map((name) => Number(attribute(fill, name))));
      const half = box.height / 2;
      expect(you).toEqual([box.x, box.y, box.width * fillAt(race.you, box.id, 25), half]);
      expect(rival).toEqual([box.x, box.y + half, box.width * fillAt(race.rival, box.id, 25), half]);
    }
    const width = (room: number, side: string): number =>
      Number(attribute(find(html, `g[data-room="${room}"] > rect.race-fill.${side}`)[0], 'width'));
    expect(width(1307, 'is-you')).toBe(60);
    expect(width(1307, 'is-rival')).toBe(0);
    expect(width(1201, 'is-you')).toBe(0);
    expect(width(1201, 'is-rival')).toBe(120);
  });

  it('贵宾房写着时限；时限到了还没做完的那一边写罚了几分钟，你在上、对手在下', () => {
    expect(texts(at(0), 'text', 'race-vip')).toEqual([zhUi.replay.vip(toClock(40))]);
    // 你正好在 40 做完，对手没有。
    expect(find(at(39.9), 'text.race-fine')).toEqual([]);
    const late = find(at(40), 'text.race-fine');
    expect(late.map((text) => attribute(text, 'class'))).toEqual(['race-fine is-rival']);
    expect(texts(at(40), 'text', 'race-fine is-rival')).toEqual([zhUi.replay.fine(STANDARD.penalties.vipLate)]);
    // 后来做完了也还写着：罚了就是罚了。
    expect(find(at(200), 'text.race-fine')).toHaveLength(1);
    // 只有贵宾房有这两行。
    expect(find(at(40), 'g[data-room="1307"] > text.race-fine')).toHaveLength(1);
    // 时限早到两边都赶不上时，两边都写，高低错开。
    const both = render(
      <RaceMap race={race} geometry={GEOMETRY} minute={39} vips={[{ room: 1307, deadline: 39 }]} params={STANDARD} label="回放" />,
    );
    const fines = find(both, 'text.race-fine');
    expect(fines.map((text) => attribute(text, 'class'))).toEqual(['race-fine is-you', 'race-fine is-rival']);
    const [you, rival] = fines.map((text) => Number(attribute(text, 'y')));
    expect(you).toBeLessThan(rival ?? NaN);
  });

  it('到下班也没做的贵宾房，时限到了就写罚了', () => {
    const html = render(
      <RaceMap race={race} geometry={GEOMETRY} minute={300} vips={[{ room: 1305, deadline: 270 }]} params={STANDARD} label="回放" />,
    );
    expect(find(html, 'g[data-room="1305"] > text.race-fine')).toHaveLength(2);
  });

  it('进去过、没做完就停下的贵宾房，时限到了也写罚了', () => {
    // 你 10 到 40 在 1307 里，算作停在 40 没做完：正好在时限走出来不算赶上。
    const stopped: Race = { ...race, you: { ...race.you, visits: race.you.visits.map((visit) => ({ ...visit, done: false })) } };
    const html = render(<RaceMap race={stopped} geometry={GEOMETRY} minute={40} vips={VIPS} params={STANDARD} label="回放" />);
    expect(find(html, 'text.race-fine').map((text) => attribute(text, 'class'))).toEqual(['race-fine is-you', 'race-fine is-rival']);
  });

  it('白跑的叉从那一刻起留 40 分钟，画在门外，是哪一边的看颜色', () => {
    // refusedGame：2 到 1203 的门口，敲门被拒。对手没白跑过。
    const { world, state } = refusedGame();
    const quiet = controlledWorld({ 1201: stayover() });
    const other = cardAfter(quiet, act.service(1201), ...waits(16, 119), act.break(), act.finish());
    const mine = raceOf(cardOf(world, state), other, 'novice', [], BUS, STANDARD, GEOMETRY);
    const theirs = raceOf(other, cardOf(world, state), 'novice', [], BUS, STANDARD, GEOMETRY);
    const crosses = (each: Race, minute: number): MarkupElement[] =>
      find(
        render(<RaceMap race={each} geometry={GEOMETRY} minute={minute} vips={[]} params={STANDARD} label="回放" />),
        'path.race-cross',
      );
    expect([1.9, 2, 41.9, 42].map((minute) => crosses(mine, minute).length)).toEqual([0, 1, 1, 0]);
    expect(attribute(crosses(mine, 2)[0], 'class')).toBe('race-cross is-you');
    expect(attribute(crosses(theirs, 2)[0], 'class')).toBe('race-cross is-rival');
    const { x, y } = pointAt(mine.you, 2);
    expect(attribute(crosses(mine, 2)[0], 'd')).toBe(`M${x - 5} ${y - 5}L${x + 5} ${y + 5}M${x - 5} ${y + 5}L${x + 5} ${y - 5}`);
  });
});

const noop = (): void => undefined;

/** 正在放、走到 0 的一张纸；要换的写在 given 里。 */
function stage(given: Partial<RaceStageProps> = {}): RaceStageProps {
  return {
    race: winning(),
    geometry: GEOMETRY,
    vips: VIPS,
    params: STANDARD,
    rival: 'novice',
    rivals: ['last', 'veteran', 'novice', 'oracle'],
    lead: 316 - 155,
    minute: 0,
    playing: true,
    stamp: null,
    whole: <div className="test-whole" />,
    switches: <div className="test-switches" />,
    headingRef: null,
    onRival: noop,
    onSkip: noop,
    onAgain: noop,
    onMinute: noop,
    ...given,
  };
}

const show = (given: Partial<RaceStageProps> = {}): string => render(<RaceStage {...stage(given)} />);

/** 纸上从上到下的几块（section 的直接子元素）的类名。 */
function blocks(html: string): (string | undefined)[] {
  return (find(html, 'section.st-stage')[0]?.children ?? []).map((child) => child.attributes.get('class'));
}

/** 控件那一行里的几个控件，从左到右。 */
function controls(html: string): (string | undefined)[] {
  return (find(html, 'div.race-controls')[0]?.children ?? []).map((child) => child.attributes.get('class'));
}

describe('RaceStage：三种样子', () => {
  it('正在放：画那一分钟，下面说的话，只有一个跳到结尾', () => {
    const html = show({ minute: 45.7 });
    expect(blocks(html)).toEqual(['race-top', 'race-head', 'race-field', 'race-say', 'race-controls']);
    expect(controls(html)).toEqual(['st-button race-skip']);
    expect(html).toContain(`>${zhUi.replay.skip}</button>`);
    expect(find(html, 'div.race-field > svg.race-map')).toHaveLength(1);
    expect(html).not.toContain('test-whole');
    expect(html).not.toContain('test-switches');
    expect(html).not.toContain('<input');
    expect(html).toContain(`aria-label="${zhUi.replay.mapLabel(zhUi.settlement.novice)}"`);
  });

  it('放完拖着看：画那一分钟，再放一遍、进度条、看整天', () => {
    const html = show({ playing: false, minute: 45 });
    expect(blocks(html)).toEqual(['race-top', 'race-head', 'race-field', 'race-say', 'race-controls']);
    expect(controls(html)).toEqual(['st-button race-again', 'race-scrub', 'st-button race-whole']);
    expect(find(html, 'div.race-field > svg.race-map')).toHaveLength(1);
    expect(html).not.toContain('test-whole');
    expect(html).not.toContain('test-switches');
    const [scrub] = find(html, 'input.race-scrub');
    expect(['type', 'min', 'max', 'step', 'value', 'aria-label', 'aria-valuetext'].map((name) => attribute(scrub, name))).toEqual([
      'range',
      '0',
      '286',
      '1',
      '45',
      zhUi.replay.scrub,
      toClock(45),
    ]);
    // 停在两分钟之间也只写整分，和读屏软件读的钟点一样。
    const [between] = find(show({ playing: false, minute: 45.7 }), 'input.race-scrub');
    expect([attribute(between, 'value'), attribute(between, 'aria-valuetext')]).toEqual(['45', toClock(45)]);
  });

  it('看整天：换成轨迹图，不说话，看哪几条线的切换在进度条下面，进度条停在末尾', () => {
    const html = show({ playing: false, minute: null });
    expect(blocks(html)).toEqual(['race-top', 'race-head', 'race-field', 'race-controls', 'test-switches']);
    expect(controls(html)).toEqual(['st-button race-again', 'race-scrub']);
    expect(find(html, 'div.race-field > div.test-whole')).toHaveLength(1);
    expect(html).not.toContain('race-map');
    const [scrub] = find(html, 'input.race-scrub');
    expect([attribute(scrub, 'value'), attribute(scrub, 'aria-valuetext')]).toEqual(['286', toClock(286)]);
  });

  it('章盖在图上', () => {
    const html = show({ minute: 200, stamp: <b className="test-stamp">章</b> });
    expect(find(html, 'div.race-field > b.test-stamp')).toHaveLength(1);
    expect(show({ minute: 200 })).not.toContain('test-stamp');
  });

  it('标题能取得焦点', () => {
    const heading = onlyElement(callInRender(RaceStage, stage()), 'h2');
    expect(propsOf(heading)).toMatchObject({ tabIndex: -1, children: zhUi.replay.title });
  });
});

describe('RaceStage：钟点、跑道、领先', () => {
  const race = winning();
  const clock = (html: string): string[] => texts(html, 'p', 'race-clock');
  const gap = (html: string): string[] => texts(html, 'p', 'race-gap');
  const nums = (html: string): string[] => texts(html, 'span', 'race-num');

  it('钟点按整分走，不到下一分钟不跳；看整天停在两边都还完车的时刻', () => {
    expect(clock(show({ minute: 0 }))).toEqual([toClock(0)]);
    expect(clock(show({ minute: 45.99 }))).toEqual([toClock(45)]);
    expect(clock(show({ playing: false, minute: null }))).toEqual([toClock(286)]);
  });

  it('两条跑道：你在上，对手在下，写着谁；一间房一格，按做的先后填', () => {
    const html = show({ minute: 45 });
    const lanes = find(html, 'div.race-lane');
    expect(lanes.map((lane) => attribute(lane, 'class'))).toEqual(['race-lane is-you', 'race-lane is-rival']);
    expect(texts(html, 'span', 'race-who')).toEqual([zhUi.settlement.you, zhUi.settlement.novice]);
    const widths = (side: string): (string | undefined)[] =>
      find(html, `div.${side} > span.race-cells > i > b`).map((cell) => attribute(cell, 'style'));
    const rooms = GEOMETRY.rooms.length;
    // 45：你做完了 1307（第一格），还没到 1201（49 到）；对手做完了 1201，1307 做了 27 到 45，30 分钟里的 18 分钟。
    expect(widths('is-you')).toEqual(['width:100%', ...Array<string>(rooms - 1).fill('width:0%')]);
    expect(widths('is-rival')).toEqual(['width:100%', 'width:60%', ...Array<string>(rooms - 2).fill('width:0%')]);
  });

  it('分两趟做完的房间只占一格，第二趟接着填', () => {
    // 1201 的客人在 6 回来，1203 在 7 到 22 做完；等到 36 再去 1201，37 到 47 做完。
    const world = controlledWorld(
      { 1201: stayover(), 1203: stayover() },
      { events: [{ type: 'guestReturns', room: 1201, afterWork: 5, outcome: 'comeBackLater' }] },
    );
    const again = [act.service(1201), act.service(1203), ...waits(22, 36), act.service(1201)];
    const card = cardAfter(world, ...again, ...waits(47, 119), act.break(), act.finish());
    const twice = raceOf(card, card, 'novice', [], BUS, STANDARD, GEOMETRY);
    const empty = Array<string>(GEOMETRY.rooms.length - 2).fill('width:0%');
    const cells = (minute: number): (string | undefined)[] =>
      find(show({ race: twice, minute }), 'div.is-you > span.race-cells > i > b').map((cell) => attribute(cell, 'style'));
    expect(cells(22)).toEqual([`width:${(5 / 15) * 100}%`, 'width:100%', ...empty]);
    expect(cells(47)).toEqual(['width:100%', 'width:100%', ...empty]);
  });

  it('跑道后面写做完了几间；还完车换成钟点；看整天写等效下班时间', () => {
    expect(nums(show({ minute: 39 }))).toEqual([zhUi.replay.rooms(0), zhUi.replay.rooms(1)]);
    expect(nums(show({ minute: 64 }))).toEqual([zhUi.replay.rooms(2), zhUi.replay.rooms(2)]);
    expect(nums(show({ minute: 154.9 }))[0]).toBe(zhUi.replay.rooms(2));
    expect(nums(show({ minute: 155 }))).toEqual([toClock(155), zhUi.replay.rooms(2)]);
    // 对手 286 还完车，罚 30 分钟：放到末尾写 316。
    for (const given of [{ minute: 286 }, { playing: false, minute: null }]) {
      expect(nums(show(given))).toEqual([toClock(155), toClock(316)]);
    }
    // 先还完车、又被罚了 45 分钟的一边：放到末尾以前写还完车的钟点，罚了多少到末尾才写。
    const fined: Race = { ...race, you: { ...race.you, finish: 200 } };
    for (const minute of [155, 200, 285]) expect(nums(show({ race: fined, minute }))[0]).toBe(toClock(155));
    expect(nums(show({ race: fined, minute: 286 }))[0]).toBe(toClock(200));
  });

  it('谁领先的那一行照那一刻算；放到末尾写早了还是晚了几分钟', () => {
    for (const minute of [0, 20, 45, 200]) expect(gap(show({ minute }))).toEqual([raceText(race, minute, 'novice', zhUi)]);
    expect(gap(show({ minute: 200 }))).toEqual([zhUi.replay.youBack(zhUi.settlement.novice)]);
    for (const given of [{ minute: 286 }, { playing: false, minute: null }]) {
      expect(gap(show(given))).toEqual([versusText(161, 'novice', zhUi)]);
    }
    const lost = show({ race: losing(), rival: 'veteran', lead: 155 - 316, playing: false, minute: null });
    expect(gap(lost)).toEqual([versusText(-161, 'veteran', zhUi)]);
  });

  it('说的话：那一刻最后的一句，前面是它的钟点；没有要说的就空着，那一行还在', () => {
    for (let minute = 0; minute <= race.end; minute += 5) {
      const line = lineAt(race.lines, minute);
      const [said] = texts(show({ race, minute }), 'p', 'race-say');
      expect(said, `第 ${minute} 分钟`).toBe(line === null ? '' : `${toClock(line.at)} ${replayLineText(line, 'novice', zhUi)}`);
    }
    const stale: Race = { ...race, lines: [{ kind: 'ahead', at: 10, who: 'you', until: 20 }] };
    expect(texts(show({ race: stale, minute: 15 }), 'p', 'race-say')).toEqual([
      `${toClock(10)} ${zhUi.replay.line.ahead(zhUi.settlement.you)}`,
    ]);
    expect(texts(show({ race: stale, minute: 20 }), 'p', 'race-say')).toEqual(['']);
  });
});

describe('RaceStage：放的时候不提前说', () => {
  it('你还没还完车的每一分钟，字和属性里找不到两边几点下班、放到哪一分钟为止', () => {
    const race = winning();
    const secrets = [toClock(155), toClock(286), toClock(316), '"286"', '"155"', '"316"'];
    // 这几个写法放完以后都找得到（155 只写钟点），不是选了几个永远不出现的字。
    const whole = show({ playing: false, minute: null });
    for (const secret of [toClock(155), toClock(286), toClock(316), '"286"']) expect(whole).toContain(secret);
    for (let minute = 0; minute < 155; minute++) {
      const html = show({ race, minute });
      expect(secrets.filter((secret) => html.includes(secret)), `第 ${minute} 分钟`).toEqual([]);
    }
  });

  it('你还完车以后，只多知道你自己的：对手几点下班还不写', () => {
    const html = show({ minute: 200 });
    expect(html).toContain(toClock(155));
    for (const secret of [toClock(286), toClock(316), '"286"']) expect(html).not.toContain(secret);
  });
});

describe('RaceStage：点下去', () => {
  /** 记下调了哪个回调、带什么。 */
  function recorded(given: Partial<RaceStageProps> = {}): { readonly calls: unknown[][]; readonly tree: ReactNode } {
    const calls: unknown[][] = [];
    const record =
      (name: string) =>
      (...values: readonly unknown[]): void => {
        calls.push([name, ...values]);
      };
    const tree = callInRender(
      RaceStage,
      stage({ onSkip: record('skip'), onAgain: record('again'), onMinute: record('minute'), onRival: record('rival'), ...given }),
    );
    return { calls, tree };
  }

  /**
   * 按一下 className 是 name 的那个按钮。detail 是浏览器数的连点次数：鼠标头一下是 1，连点的第二下是 2，键盘按出来的是 0；
   * timeStamp 是第几毫秒按的。
   */
  function click(tree: ReactNode, name: string, detail = 1, timeStamp?: number): void {
    const [button] = withClass(tree, name);
    if (button === undefined) throw new Error(`没有 ${name}`);
    const { onClick } = propsOf(button);
    if (typeof onClick !== 'function') throw new Error(`${name} 没有 onClick`);
    onClick({ detail, timeStamp });
  }

  /**
   * 正在放的那张纸上，照 [detail, 第几毫秒] 依次点同一个位置：放着的时候那里是跳到结尾，跳过去就换成再放一遍，点了又放起来。
   * 每点一下照新的样子再画一遍，还是同一张纸（在同一个探针组件里当函数调，记着的时刻还在）。返回依次做成了什么。
   */
  function tapped(...taps: readonly (readonly [detail: number, timeStamp: number])[]): string[] {
    const done: string[] = [];
    function Probe() {
      const [count, setCount] = useState(0);
      const [playing, setPlaying] = useState(true);
      const change =
        (name: string, next: boolean) =>
        (): void => {
          done.push(name);
          setPlaying(next);
        };
      const tree = RaceStage(stage({ playing, minute: 45, onSkip: change('跳到结尾', false), onAgain: change('再放一遍', true) }));
      const tap = taps[count];
      if (tap !== undefined) {
        click(tree, playing ? 'race-skip' : 'race-again', ...tap);
        setCount(count + 1);
      }
      return null;
    }
    render(<Probe />);
    return done;
  }

  it('跳到结尾、再放一遍、看整天', () => {
    const playing = recorded();
    click(playing.tree, 'race-skip');
    expect(playing.calls.map(([name]) => name)).toEqual(['skip']);
    const dragged = recorded({ playing: false, minute: 45 });
    click(dragged.tree, 'race-again');
    click(dragged.tree, 'race-whole');
    expect(dragged.calls.map(([name]) => name)).toEqual(['again', 'minute']);
    expect(dragged.calls[1]).toEqual(['minute', null]);
  });

  it('跳到结尾、再放一遍在同一个位置上：浏览器数出来是连点的第二下、第三下，隔多久都不算', () => {
    expect(tapped([1, 1000], [1, 3000], [1, 5000])).toEqual(['跳到结尾', '再放一遍', '跳到结尾']);
    expect(tapped([1, 1000], [2, 3000])).toEqual(['跳到结尾']);
    expect(tapped([1, 1000], [1, 3000], [2, 5000], [3, 7000])).toEqual(['跳到结尾', '再放一遍']);
    // 头一下总是算的，页面刚打开就点也算。
    expect(tapped([1, 0])).toEqual(['跳到结尾']);
  });

  it('手机上连点，次数不一定数得出来：离上一下（算不算数的都看）不到 500 毫秒的也不算，正好 500 毫秒算', () => {
    expect(tapped([1, 1000], [1, 1200])).toEqual(['跳到结尾']);
    expect(tapped([1, 1000], [1, 1499])).toEqual(['跳到结尾']);
    expect(tapped([1, 1000], [1, 1500])).toEqual(['跳到结尾', '再放一遍']);
    // 反过来，点了再放一遍以后跟着的那一下，也不会马上又跳到结尾。
    expect(tapped([1, 1000], [1, 2000], [1, 2200])).toEqual(['跳到结尾', '再放一遍']);
    // 连点三下：第三下离第二下 400 毫秒，不算；离第二下 500 毫秒，算。
    expect(tapped([1, 1000], [1, 1200], [1, 1600])).toEqual(['跳到结尾']);
    expect(tapped([1, 1000], [1, 1200], [1, 1700])).toEqual(['跳到结尾', '再放一遍']);
  });

  it('键盘按出来的次数是 0：隔得够久照样算，挨得太近的一样不算', () => {
    expect(tapped([0, 1000], [0, 1500], [0, 2100])).toEqual(['跳到结尾', '再放一遍', '跳到结尾']);
    expect(tapped([0, 1000], [0, 1200])).toEqual(['跳到结尾']);
  });

  it('看整天点了就没了，焦点交给进度条（照源码查）', () => {
    const wiring = [
      ['点了看整天，焦点给进度条', 'props.onMinute(null); scrubRef.current?.focus({ preventScroll: true });'],
      ['进度条挂上 ref', '<input ref={scrubRef} className="race-scrub"'],
    ] as const;
    expect(missingWiring(raceStageSource, wiring)).toEqual([]);
    expect(missingWiring(raceStageSource.replace('ref={scrubRef}', ''), wiring)).toHaveLength(1);
    expect(missingWiring(raceStageSource.replace('scrubRef.current?.focus(', 'void ('), wiring)).toHaveLength(1);
  });

  it('拖进度条：带着拖到的那一分钟', () => {
    const { calls, tree } = recorded({ playing: false, minute: null });
    const { onChange } = propsOf(onlyElement(tree, 'input'));
    if (typeof onChange !== 'function') throw new Error('进度条没有 onChange');
    onChange({ currentTarget: { value: '123' } });
    expect(calls).toEqual([['minute', 123]]);
  });

  it('和谁比：每个对手一个按钮，照给的先后，现在的那个是按下的；点哪个就换哪个', () => {
    const html = show({ rival: 'oracle' });
    const [group] = find(html, 'div.st-rival');
    expect([attribute(group, 'role'), attribute(group, 'aria-label')]).toEqual(['group', zhUi.settlement.rivalLabel]);
    const buttons = find(html, 'div.st-rival > button');
    expect(buttons.map((button) => [attribute(button, 'data-rival'), attribute(button, 'aria-pressed')])).toEqual([
      ['last', 'false'],
      ['veteran', 'false'],
      ['novice', 'false'],
      ['oracle', 'true'],
    ]);
    expect(find(show({ rivals: ['veteran', 'novice', 'oracle'] }), 'div.st-rival > button')).toHaveLength(3);
    const { calls, tree } = recorded();
    const switcher = onlyElement(tree, RivalSwitch);
    expect(propsOf(switcher).rivals).toEqual(['last', 'veteran', 'novice', 'oracle']);
    const inner = callInRender(RivalSwitch, {
      rivals: ['last', 'veteran'],
      rival: 'veteran',
      onRival: propsOf(switcher).onRival as RaceStageProps['onRival'],
    });
    const options = elementsIn(inner).filter(({ type }) => type === 'button');
    expect(options.map((option) => propsOf(option).children)).toEqual([zhUi.settlement.last, zhUi.settlement.veteran]);
    for (const option of options) {
      const { onClick } = propsOf(option);
      if (typeof onClick !== 'function') throw new Error('没有 onClick');
      onClick();
    }
    expect(calls).toEqual([
      ['rival', 'last'],
      ['rival', 'veteran'],
    ]);
  });
});
