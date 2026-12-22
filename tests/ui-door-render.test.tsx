/**
 * 定成败的那扇门画出来的样子（src/ui/DoorReveal.tsx）和揭晓以后的那一句（src/ui/format.ts 的 doorText，写在动作栏里）。
 * 哪扇门算、第几毫秒走到哪儿在 tests/ui-door.test.ts；主界面什么时候画它、揭晓以前别的地方照什么画，在主界面自己的测试里。
 *
 * 1. 那一句：真的是哪一档、打扫多久，要是另外两档还有几成，真的这一档不重复写几成。
 * 2. 牌子（DoorReveal）：哪间房、赶几点的车；三个记号各写几点做完、几成把握，画在轴上该在的地方；门晃、掀开；指针和它下面的
 *    钟点；走过去的划掉，停住的反白；屋里的笔画越走越多。揭晓以前，真的是哪一档都画得一样。
 * 3. 从头放到尾（DoorStage）：服务端渲染不跑 effect，也不重画，这里把 React 的三个 hook 换成记下来（vi.mock），再在假的一帧
 *    一帧上跑：响的几下一下不漏、各响一次，揭晓、收走各叫一次，中途收掉就不再叫；每一帧放到第几毫秒都交给牌子；重画时换了
 *    回调，后面叫的是新的。
 * 4. 动作栏：慢慢开着时只写在敲哪间的门；揭晓以后，那一句写在这一步的结果后面。
 * 5. 用测试语言画，一个中文都没有。
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PACKS } from '../src/content';
import { apply, observe, type View } from '../src/engine';
import { ActionBar, type ActionBarProps } from '../src/ui/ActionBar';
import { atDoor, HAND_AT, HOLD_MS, KNOCK_AT, KNOCK_MS, OPEN_AT, revealAt, SWING_MS, type Door, type DoorSound } from '../src/ui/door';
import { DoorReveal, DoorStage } from '../src/ui/DoorReveal';
import { doorText } from '../src/ui/format';
import { previewAction } from '../src/ui/preview';
import { plainText, quietWorld, readyAt, textsIn } from './helpers/bus';
import { act, play } from './helpers/drive';
import { inTestLanguage } from './helpers/language';
import { parseMarkup, selectAll, type MarkupElement } from './helpers/markup';
import { at } from './helpers/play';
import { chineseIn } from './helpers/source';
import { departure } from './helpers/world';

/**
 * DoorStage 登记的 effect 和它的依赖，改状态时交来的值：react-dom/server 不跑 effect、不重画，换成记下来，由测试自己跑。
 * state 不为 null 时 useState 从它起，相当于改过以后重画；keepRef 为 true 时每次画拿到的是同一个 ref，相当于同一块重画。
 */
const hooks = vi.hoisted(() => ({
  effects: [] as { run: () => unknown; deps: readonly unknown[] | undefined }[],
  moved: [] as unknown[],
  state: null as number | null,
  keepRef: false,
  ref: null as { current: unknown } | null,
}));
const { effects, moved } = hooks;
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useEffect: (run: () => unknown, deps?: readonly unknown[]) => {
      effects.push({ run, deps });
    },
    useState: (initial: unknown) => {
      const [value] = actual.useState(hooks.state ?? initial);
      return [value, (next: unknown) => moved.push(next)];
    },
    useRef: (initial: unknown) => {
      const ref = actual.useRef(initial);
      if (!hooks.keepRef) return ref;
      hooks.ref ??= ref;
      return hooks.ref;
    },
  };
});

beforeEach(() => {
  effects.length = 0;
  moved.length = 0;
  Object.assign(hooks, { state: null, keepRef: false, ref: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const zh = PACKS.zh.ui;
const LINE = 450;

/**
 * 1201 住一晚的退房房，419（15:29）到门口：整洁的 443（15:53）做完、九成赶得上 16:00 的车，普通的 449（15:59）、四成，灾难的
 * 467（16:17）、赶不上。真的是第 found 档。
 */
function doorOfMess(found: number, extra: Partial<Door> = {}): Door {
  return {
    room: 1201,
    kind: 'departure',
    clue: 'oneNight',
    arrive: 419,
    marks: [
      { mess: 'tidy', minutes: 24, at: 443, tenths: 9 },
      { mess: 'normal', minutes: 30, at: 449, tenths: 4 },
      { mess: 'disaster', minutes: 48, at: 467, tenths: 0 },
    ],
    found,
    ...extra,
  };
}

function draw(door: Door, ms: number): string {
  return renderToStaticMarkup(<DoorReveal door={door} line={LINE} ms={ms} />);
}

/** html 里正好一个的那个元素。 */
function only(html: string, selector: string): MarkupElement {
  const found = selectAll(parseMarkup(html), selector);
  expect(found, selector).toHaveLength(1);
  return at(found, 0);
}

function styleOf(html: string, selector: string): string {
  return only(html, selector).attributes.get('style') ?? '';
}

/** 样式里写的位置或者宽度，百分之几。 */
function percentOf(style: string): number {
  const [, percent] = /^(?:left|width):([\d.]+)%$/.exec(style) ?? [];
  if (percent === undefined) throw new Error(`测试：不是百分比的样式 ${style}`);
  return Number(percent);
}

/** 屋里画了几笔。 */
function strokes(html: string): number {
  return selectAll(parseMarkup(html), 'svg.dr-inside > line').length;
}

/** 三个记号各自多出来的类名。 */
function markStates(html: string): string[] {
  return selectAll(parseMarkup(html), '.dr-line > .dr-mark').map((mark) => (mark.attributes.get('class') ?? '').replace('dr-mark', '').trim());
}

describe('揭晓以后的一句（doorText）', () => {
  it.each<[found: number, text: string]>([
    [0, '这扇门定成败：整洁，打扫 24 分钟。要是普通，4 成赶得上；要是灾难，赶不上。'],
    [1, '这扇门定成败：普通，打扫 30 分钟。要是整洁，9 成赶得上；要是灾难，赶不上。'],
    [2, '这扇门定成败：灾难，打扫 48 分钟。要是整洁，9 成赶得上；要是普通，4 成赶得上。'],
  ])('真的是第 %i 档', (found, text) => {
    expect(doorText(doorOfMess(found), zh)).toBe(text);
  });

  it('十成写赶得上', () => {
    const { marks } = doorOfMess(1);
    const sure = doorOfMess(1, { marks: marks.map((mark) => (mark.mess === 'tidy' ? { ...mark, tenths: 10 } : mark)) });
    expect(doorText(sure, zh)).toBe('这扇门定成败：普通，打扫 30 分钟。要是整洁，赶得上；要是灾难，赶不上。');
  });

  it('记号里没有真的那一档：没有这一句', () => {
    expect(doorText(doorOfMess(3), zh)).toBeNull();
  });
});

describe('牌子（DoorReveal）', () => {
  const [tidy, normal, disaster] = [doorOfMess(0), doorOfMess(1), doorOfMess(2)];

  it('上面一行：哪间房、什么房、什么客人，这扇门定成败，几成说的是哪班车；读屏软件不读', () => {
    const html = draw(normal, 1000);
    expect(textsIn(html, 'dr-head')).toEqual([`1201 ${zh.kind.departure} ${zh.clue.oneNight}这扇门定成败几成：赶上 16:00 的把握`]);
    expect(only(html, 'div.dr').attributes.get('aria-hidden')).toBe('true');
  });

  it('三个记号：各写哪一档、几点做完、几成把握，画在轴上该在的地方', () => {
    const html = draw(normal, 1000);
    expect(textsIn(html, 'dr-mark')).toEqual(['整洁15:539 成', '普通15:594 成', '灾难16:17赶不上']);
    const marks = selectAll(parseMarkup(html), '.dr-line > .dr-mark');
    expect(marks.map((mark) => mark.attributes.get('data-mess'))).toEqual(['tidy', 'normal', 'disaster']);
    // 整洁在 24%，灾难在头上，普通在中间 6 / 24 的地方：24 + 76 / 4。
    const spots = marks.map((mark) => percentOf(mark.attributes.get('style') ?? ''));
    [24, 43, 100].forEach((percent, index) => expect(spots[index]).toBeCloseTo(percent));
  });

  it('刚确认：牌子还没出来，门关着，指针在到门口的时刻，屋里什么也没画', () => {
    const html = draw(normal, 0);
    expect(styleOf(html, 'div.dr')).toBe('opacity:0');
    expect(styleOf(html, '.dr-door > .dr-flap')).toBe('transform:translateX(0px) rotateY(0deg)');
    expect(textsIn(html, 'dr-now')).toEqual(['15:29']);
    expect(styleOf(html, '.dr-line > .dr-hand')).toBe('left:0%');
    expect(strokes(html)).toBe(0);
    expect(markStates(html)).toEqual(['', '', '']);
  });

  it('敲门时左右晃，掀开绕左边的门轴转过去，门上写着房号', () => {
    // 第一下晃到头在它那三分之一的四分之一处：2.5 像素。
    const flap = (ms: number): number[] => {
      const [, x, turned] = /^transform:translateX\((.+)px\) rotateY\((.+)deg\)$/.exec(styleOf(draw(normal, ms), '.dr-door > .dr-flap')) ?? [];
      return [Number(x), Number(turned)].map((value) => Math.round(value * 100) / 100 || 0);
    };
    expect(flap(KNOCK_AT + KNOCK_MS / 12)).toEqual([2.5, 0]);
    expect(flap(OPEN_AT + SWING_MS / 2)).toEqual([0, -78]);
    expect(flap(OPEN_AT + SWING_MS)).toEqual([0, -104]);
    expect(textsIn(draw(normal, 0), 'dr-flap')).toEqual(['1201']);
  });

  it('指针、走过的那一段和下面的钟点一起走，钟点只写整分钟', () => {
    // 走到整洁要 700 毫秒，先快后慢：一半的时候走了四分之三，437 分钟，轴上 18%。
    const html = draw(normal, HAND_AT + 350);
    expect(textsIn(html, 'dr-now')).toEqual(['15:47']);
    for (const part of ['.dr-line > .dr-hand', '.dr-line > .dr-now', '.dr-rail > .dr-run']) {
      expect(percentOf(styleOf(html, part)), part).toBeCloseTo(18);
    }
    // 再早一点，走了 201 / 700：419 + 24 × (1 - (499 / 700) 的平方) 是 430.8，写 15:40，不写成 15:41。
    expect(textsIn(draw(normal, HAND_AT + 201), 'dr-now')).toEqual(['15:40']);
  });

  it('走过去的记号划掉，停住的反白，后面的不动；揭晓以前没有一个反白', () => {
    expect(markStates(draw(tidy, revealAt(tidy) - 1))).toEqual(['', '', '']);
    expect(markStates(draw(tidy, revealAt(tidy)))).toEqual(['is-found', '', '']);
    expect(markStates(draw(normal, revealAt(tidy)))).toEqual(['is-passed', '', '']);
    expect(markStates(draw(normal, revealAt(normal) - 1))).toEqual(['is-passed', '', '']);
    expect(markStates(draw(normal, revealAt(normal)))).toEqual(['is-passed', 'is-found', '']);
    expect(markStates(draw(disaster, revealAt(disaster)))).toEqual(['is-passed', 'is-passed', 'is-found']);
  });

  it('屋里的笔画跟着指针越来越多：整洁 6 笔，普通 12 笔，灾难 30 笔；前面的是后面的一部分，都画在框里', () => {
    expect([tidy, normal, disaster].map((door) => strokes(draw(door, revealAt(door))))).toEqual([6, 12, 30]);
    const counts = Array.from({ length: 60 }, (_, index) => strokes(draw(disaster, index * 70)));
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    const inside = (door: Door): string => /<svg.*?<\/svg>/.exec(draw(door, revealAt(door)))?.[0].replace('</svg>', '') ?? '';
    expect(inside(tidy).length).toBeGreaterThan(0);
    expect(inside(normal).startsWith(inside(tidy))).toBe(true);
    expect(inside(disaster).startsWith(inside(normal))).toBe(true);
    const html = draw(disaster, revealAt(disaster));
    const [, , width, height] = (only(html, 'svg.dr-inside').attributes.get('viewBox') ?? '').split(' ').map(Number);
    for (const line of selectAll(parseMarkup(html), 'svg.dr-inside > line')) {
      const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((name) => Number(line.attributes.get(name)));
      for (const x of [x1, x2]) expect(x).toBeGreaterThan(0);
      for (const x of [x1, x2]) expect(x).toBeLessThan(width ?? 0);
      for (const y of [y1, y2]) expect(y).toBeGreaterThan(0);
      for (const y of [y1, y2]) expect(y).toBeLessThan(height ?? 0);
    }
  });

  it('屋里的几笔是排好的，不是随机数：重新打开页面，画的还是一样', async () => {
    const before = draw(disaster, revealAt(disaster));
    vi.resetModules();
    const again = await import('../src/ui/DoorReveal');
    expect(again.DoorReveal).not.toBe(DoorReveal);
    expect(renderToStaticMarkup(<again.DoorReveal door={disaster} line={LINE} ms={revealAt(disaster)} />)).toBe(before);
  });

  it('真的是普通，普通和灾难都做不完、都停在 17:00：屋里还是普通的 12 笔，不画成灾难', () => {
    // 480 出发的那扇门（tests/ui-door.test.ts 的"17:00 以前做不完的"）：普通要做到 511，灾难要做到 529，都写 17:00。
    const marks = normal.marks.map((mark, index) => ({ ...mark, at: index === 0 ? 505 : 510 }));
    const late = doorOfMess(1, { arrive: 481, marks });
    expect(strokes(draw(late, revealAt(late)))).toBe(12);
  });

  it('揭晓以前，真的是哪一档都画得一模一样', () => {
    for (let ms = 0; ms < revealAt(tidy); ms += 50) {
      expect(draw(normal, ms)).toBe(draw(tidy, ms));
      expect(draw(disaster, ms)).toBe(draw(tidy, ms));
    }
    for (let ms = revealAt(tidy); ms < revealAt(normal); ms += 50) expect(draw(disaster, ms)).toBe(draw(normal, ms));
    // 揭晓以后就不一样了。
    expect(draw(normal, revealAt(tidy))).not.toBe(draw(tidy, revealAt(tidy)));
  });
});

describe('从头放到尾（DoorStage）', () => {
  /** 假的一帧一帧：frame(now) 把登记着的那一帧跑掉。 */
  function fakeFrames(): { frame: (now: number) => void; waiting: () => boolean } {
    let next: ((now: number) => void) | null = null;
    vi.stubGlobal('window', {
      requestAnimationFrame: (callback: (now: number) => void) => {
        next = callback;
        return 1;
      },
      cancelAnimationFrame: () => {
        next = null;
      },
    });
    return {
      frame: (now) => {
        const callback = next;
        next = null;
        callback?.(now);
      },
      waiting: () => next !== null,
    };
  }

  interface Told {
    readonly at: number;
    readonly what: DoorSound | 'landed' | 'end';
  }

  /** 画一次 DoorStage，拿到它登记的那个 effect；told 记着第几毫秒叫了哪个回调。 */
  function stage(door: Door): { told: Told[]; start: (clock: () => number) => () => void; deps: readonly unknown[] | undefined } {
    const told: Told[] = [];
    let clock = (): number => 0;
    renderToStaticMarkup(
      <DoorStage
        door={door}
        line={LINE}
        onLanded={() => told.push({ at: clock(), what: 'landed' })}
        onEnd={() => told.push({ at: clock(), what: 'end' })}
        onSound={(what) => told.push({ at: clock(), what })}
      />,
    );
    expect(effects).toHaveLength(1);
    const { run, deps } = at(effects, 0);
    return {
      told,
      deps,
      start: (now) => {
        clock = now;
        const stop = run();
        if (typeof stop !== 'function') throw new Error('测试：effect 应该给出收掉的办法');
        return () => {
          stop();
        };
      },
    };
  }

  it('第一帧画的是第 0 毫秒的样子', () => {
    const door = doorOfMess(1);
    const html = renderToStaticMarkup(<DoorStage door={door} line={LINE} onLanded={vi.fn()} onEnd={vi.fn()} onSound={vi.fn()} />);
    expect(html).toBe(draw(door, 0));
  });

  it.each([0, 1, 2])('真的是第 %i 档：每一下都响、只响一次，停住的那一刻揭晓，留 2.2 秒收走，不再要下一帧', (found) => {
    const door = doorOfMess(found);
    const { frame, waiting } = fakeFrames();
    const { told, start } = stage(door);
    let now = 0;
    start(() => now);
    // 10 毫秒一帧，从 5000 数起：只看差多少，不看钟走到几点。
    for (; waiting() && now < 20_000; now += 10) frame(5000 + now);
    const ticks = Array.from({ length: found + 1 }, () => 'tick');
    expect(told.map(({ what }) => what)).toEqual(['knock', 'knock', 'knock', 'open', ...ticks, 'land', 'landed', 'end']);
    const reveal = revealAt(door);
    expect(told.filter(({ what }) => what === 'land' || what === 'landed').map((one) => one.at)).toEqual([reveal, reveal].map((ms) => Math.ceil(ms / 10) * 10));
    expect(told.at(-1)?.at).toBe(Math.ceil((reveal + HOLD_MS) / 10) * 10);
    expect(waiting()).toBe(false);
  });

  it('每一帧都卡了半秒：一帧只当 100 毫秒（ticker.ts），每一下还是都响、只响一次', () => {
    const door = doorOfMess(0);
    const { frame, waiting } = fakeFrames();
    const { told, start } = stage(door);
    let now = 0;
    start(() => now);
    for (; waiting() && now < 60_000; now += 500) frame(now);
    expect(told.map(({ what }) => what)).toEqual(['knock', 'knock', 'knock', 'open', 'tick', 'land', 'landed', 'end']);
  });

  it('中途收掉（点了一下、换了一步）：不再响，不揭晓，不收走', () => {
    const door = doorOfMess(1);
    const { frame, waiting } = fakeFrames();
    const { told, start } = stage(door);
    let now = 0;
    const stop = start(() => now);
    for (; now <= OPEN_AT; now += 10) frame(now);
    expect(told.map(({ what }) => what)).toEqual(['knock', 'knock', 'knock', 'open']);
    stop();
    expect(waiting()).toBe(false);
    for (; now < 9000; now += 10) frame(now);
    expect(told).toHaveLength(4);
  });

  it('每一帧放到第几毫秒都交给牌子，牌子照它画', () => {
    const door = doorOfMess(1);
    const { frame } = fakeFrames();
    stage(door).start(() => 0);
    // 一帧最多当 100 毫秒，所以隔得都不超过它。
    for (const now of [3000, 3016, 3050, 3150]) frame(now);
    expect(moved).toEqual([0, 16, 50, 150]);
    for (const ms of [0, 700, revealAt(door)]) {
      hooks.state = ms;
      const html = renderToStaticMarkup(<DoorStage door={door} line={LINE} onLanded={vi.fn()} onEnd={vi.fn()} onSound={vi.fn()} />);
      expect(html).toBe(draw(door, ms));
    }
  });

  it('只有换了一扇门才从头来；放到一半主界面重画、几个回调换了：不重放，后面叫的是新的', () => {
    const door = doorOfMess(0);
    hooks.keepRef = true;
    const { frame, waiting } = fakeFrames();
    const { told, start, deps } = stage(door);
    expect(deps).toEqual([door]);
    let now = 0;
    start(() => now);
    for (; now <= OPEN_AT; now += 10) frame(now);
    expect(told.map(({ what }) => what)).toEqual(['knock', 'knock', 'knock', 'open']);

    const later: string[] = [];
    renderToStaticMarkup(
      <DoorStage
        door={door}
        line={LINE}
        onLanded={() => later.push('landed')}
        onEnd={() => later.push('end')}
        onSound={(what) => later.push(what)}
      />,
    );
    // 门没换，依赖还是同一扇，React 不重跑 effect。
    expect(at(effects, 1).deps?.[0]).toBe(door);
    for (; waiting() && now < 20_000; now += 10) frame(now);
    expect(told).toHaveLength(4);
    expect(later).toEqual(['tick', 'land', 'landed', 'end']);
  });
});

describe('动作栏里那一句（ActionBar）', () => {
  /** 只剩 1201 一间普通的退房房，418 出发、449 做完：确认以前、以后的 View。 */
  const world = quietWorld({ 1201: departure() });
  const ready = readyAt(world, 418);
  const before = observe(world, ready);
  const view = observe(world, apply(world, ready, act.service(1201)));
  const door = doorOfMess(1);

  function bar(shown: View, props: Partial<ActionBarProps> = {}): string {
    return renderToStaticMarkup(
      <ActionBar view={shown} params={world.params} preview={null} onSelect={vi.fn()} onCancel={vi.fn()} onConfirm={vi.fn()} {...props} />,
    );
  }

  /** 预览位置上的几句：是哪一句（说明写 hint），写了什么。 */
  function lines(html: string): [string, string][] {
    const kinds = selectAll(parseMarkup(html), '.ab-preview > p').map((line) => line.attributes.get('data-result') ?? 'hint');
    const texts = [...html.matchAll(/<p class="ab-(?:result|hint)"[^>]*>(.*?)<\/p>/g)].map((match) => plainText(match[1] ?? ''));
    expect(texts).toHaveLength(kinds.length);
    return kinds.map((kind, index) => [kind, at(texts, index)]);
  }

  it('慢慢开着的时候：只写在敲哪间的门，没有结果，也不提示点哪儿', () => {
    expect(lines(bar(atDoor(before, view, door), { door: { ...door, told: false } }))).toEqual([['hint', '敲 1201 的门。']]);
    // 就算误给了做完以后的 View，也不写结果。
    expect(lines(bar(view, { door: { ...door, told: false } }))).toEqual([['hint', '敲 1201 的门。']]);
  });

  it('揭晓以后：这一步的结果照写，后面多一句这扇门定了什么', () => {
    const plain = lines(bar(view));
    expect(plain.length).toBeGreaterThan(0);
    expect(plain.map(([kind]) => kind)).not.toContain('hint');
    expect(lines(bar(view, { door: { ...door, told: true } }))).toEqual([
      ...plain,
      ['door', '这扇门定成败：普通，打扫 30 分钟。要是整洁，9 成赶得上；要是灾难，赶不上。'],
    ]);
  });

  it('不是定成败的门：没有这一句', () => {
    expect(lines(bar(view, { door: null })).map(([kind]) => kind)).not.toContain('door');
  });

  it('只剩一种动作能做：先写结果，再写那一句，最后写原因', () => {
    const late = observe(world, apply(world, readyAt(world, 481), act.service(1201)));
    expect(late.minute).toBe(510);
    expect(lines(bar(late, { door: { ...door, told: true } })).map(([kind]) => kind).slice(-2)).toEqual(['door', 'hint']);
  });

  it('班次结束以后：只写几点还完车，不管门', () => {
    const ended = observe(world, play(world, ready, act.service(1201), act.finish()));
    for (const told of [false, true]) {
      expect(lines(bar(ended, { door: { ...door, told } }))).toEqual(lines(bar(ended)));
    }
  });

  it('选了下一个动作：换成它的预览，那一句收起来', () => {
    const html = bar(view, { door: { ...door, told: true }, preview: previewAction(view, world.params, act.wait(1)) });
    expect(selectAll(parseMarkup(html), 'p[data-result="door"]')).toHaveLength(0);
  });

  it('画着门的牌子放在最前面，不在播报区里', () => {
    const html = bar(view, { panel: <DoorReveal door={door} line={LINE} ms={1000} /> });
    const [first] = only(html, 'section.action-bar').children;
    expect(first?.attributes.get('class')).toBe('dr');
    expect(selectAll(parseMarkup(html), '.ab-preview > .dr')).toHaveLength(0);
  });

  it('用测试语言画，牌子和那一句都没有中文', () => {
    const elements = [
      <DoorReveal door={door} line={LINE} ms={5000} />,
      <ActionBar
        view={view}
        params={world.params}
        preview={null}
        door={{ ...door, told: true }}
        onSelect={vi.fn()}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
      <ActionBar
        view={atDoor(before, view, door)}
        params={world.params}
        preview={null}
        door={{ ...door, told: false }}
        onSelect={vi.fn()}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    ];
    for (const element of elements) {
      const html = renderToStaticMarkup(inTestLanguage(element));
      expect(chineseIn(html)).toEqual([]);
      expect(html).toContain('[bus.door.');
    }
  });
});
