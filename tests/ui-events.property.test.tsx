/**
 * 事件的界面在主界面上的性质测试（2026-12-19 事件的界面，第 1 到 4 条），单元测试在 tests/ui-events.test.tsx。
 * 带事件的世界由 tests/helpers/events.ts 的 eventWorld 造（照真实的概率掷，或者撒得密），带通用内容包（GENERAL_POOL，
 * 每间房都有描述），三档和 ODD_PARAMS 都跑。挑法一半是随机合法序列（tests/helpers/play.ts 的 choose：回应时两个选项各
 * 一半，会挑到违规和判负的），一半是随机走几步以后交给新手（按规矩回应，做的房间多，碰上的事件也多）。
 *
 * 1. 画得出来：轨迹的每个状态（含有事件要先回应、回应以后、判负以后）都画得出来：没选动作；有事件要先回应时再画选了每个
 *    选项的；别的状态隔一步画选了这一步接下来真的做的动作。没选动作时，班次进行中、有事件要先回应，动作栏里正好一块事件：
 *    data-prompt 是第一件的种类，说明是它的 promptText、开头是做完那间房的钟点，选项按钮和它的选项一一对应（data-option 和按钮上的字），后面还
 *    排着几件写在说明下面；动作栏的五个按钮都不能点，任务单上没有能点的房号。没有要回应的、班次结束以后没有这一块。
 *    选了一个选项：这一块还在，没有选项按钮，标题是这个选项的 optionText，违规和判负的选项预览的几句用醒目的样子，
 *    别的不用。
 * 2. 结果句：不预览时动作栏的结果句（data-result）照最后一条日志直接推，不经 rooms.ts：先是这一步自己的那一句（第一次
 *    开门的打扫是开门看到，回来接着做的是接着做；客人回来请你稍后再来再接一句；敲门被拒、听到淋浴声、布草不够、来不及
 *    敲门、电话、补货、休息、三种回应各一句，帮人开门判负了没有），再是这一步日志里的加送毛巾、客人回来说请继续、
 *    前台催房、报修，按日志里的顺序（引擎记进日志时按时刻排好）各一句（布草不够、来不及敲门是加送毛巾耽误的，
 *    这两种时加送毛巾那一句在前），最后至多是贵宾房赶上时限、都做完了、在门口看到
 *    摘牌（按这个顺序）。种类各不相同，每一句都写得出字。班次结束以后一句都没有。
 * 3. 不泄露：随机前缀以后用 tests/helpers/hidden.ts 的 hideDifferently 造第二个世界（玩家到那时还不知道的隐藏信息和
 *    还没发生的事件都换掉，种子也换掉），前缀的每一步两个世界画出的主界面逐字相同。每一步轮流画三种：没选动作；选了
 *    这一步接下来真的做的动作；有事件要先回应时选第一件的一个选项，没有时选去随机一间房打扫（合法不合法都有）。
 * 4. 动效：轨迹的每个状态照 tests/helpers/motionCheck.tsx 的 checkMotion 核对（加送毛巾停下的那一下、方块填到打扫做完、
 *    事件那一块在放完时淡入、结果句出现的时刻、选择器对得上画出来的主界面）。
 * 5. 自检：固定种子的样本（fc.sample）里，七种事件都发生过，四个选项都被选过，同一步弹出两件、判负都出现过；结果句里
 *    事件的每一种都出现过（加送毛巾以后布草不够少见，另用撒得密的样本）；动效里圆点在加送毛巾的门位停过、报修的那一步
 *    方块在做完以前填满过、事件那一块淡入过。加送毛巾以后来不及敲门更少见（tests/events.property.test.ts 的自检量过，
 *    每套参数一千多局里只有几局），这里不要求，那一句由 tests/ui-events.test.tsx 的受控世界管。
 *
 * 渲染比引擎慢，班次数比引擎的性质测试少（RUNS 的五分之一，和 tests/ui-screen.property.test.tsx 一样）。
 */

import fc from 'fast-check';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GENERAL_POOL } from '../src/content';
import { zhUi } from '../src/content/zh/ui';
import { observe, PARAMS, recall, toClock, type Action, type LogEntry, type Params, type State, type View, type World } from '../src/engine';
import { novice } from '../src/policies/novice';
import { optionText, promptText, resultLines } from '../src/ui/format';
import { motionPlan } from '../src/ui/motion';
import { resultKinds } from '../src/ui/rooms';
import { screenProps } from '../src/ui/shift';
import { ShiftScreen } from '../src/ui/ShiftScreen';
import { eventSourceArb, eventWorld, EVENT_TYPES, type EventSource } from './helpers/events';
import { hideDifferently } from './helpers/hidden';
import { parseMarkup, selectAll } from './helpers/markup';
import { checkMotion } from './helpers/motionCheck';
import { ODD_PARAMS } from './helpers/params';
import { at, choose, lastOf, picksArb, playShift, policyChooser, RUNS, seedArb, TIMEOUT, TIERS, type Chooser, type Trace } from './helpers/play';

const UI_RUNS = Math.max(1, Math.floor(RUNS / 5));
const prefixArb = fc.nat({ max: 60 });
const noiseArb = fc.array(fc.nat(), { minLength: 1, maxLength: 64 });
/** 挑法：null 是随机合法序列，数字是随机走这么多步以后交给新手。 */
const takeOverArb = fc.option(fc.nat({ max: 40 }), { nil: null });
/** 自检用的固定种子（fc.sample 的 seed）和每套参数的样本数。 */
const SAMPLE_SEED = 20261219;
const SAMPLE_RUNS = 12;

const PARAM_SETS: readonly (readonly [string, Params])[] = [
  ...TIERS.map((tier) => [tier, PARAMS[tier]] as const),
  ['ODD_PARAMS', ODD_PARAMS],
];

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;
/** 不做任何事的复制回调，App 传的是 address.ts 的 copyLink。 */
const copyNothing = (): Promise<boolean> => Promise.resolve(false);

function chooserOf(takeOver: number | null): Chooser {
  return takeOver === null ? choose : policyChooser(novice, takeOver);
}

/** 带事件的世界上的一条轨迹（文件开头）。 */
function traceOf(
  seed: string,
  params: Params,
  source: EventSource,
  picks: readonly number[],
  takeOver: number | null,
  maxSteps = Number.POSITIVE_INFINITY,
): Trace {
  return playShift(eventWorld(seed, params, source, GENERAL_POOL), picks, maxSteps, chooserOf(takeOver));
}

/** App 画出的主界面：经 screenProps 只拿 View、params 和正在预览的动作，加上复制链接和看结算的回调。 */
function screenOf(world: World, state: State, selected: Action | null): string {
  const props = screenProps({ world, state, selected, page: 'shift', picking: false });
  return renderToStaticMarkup(
    <ShiftScreen
      view={props.view}
      params={props.params}
      selected={props.selected}
      onSelect={ignore}
      onCancel={ignore}
      onConfirm={ignore}
      onCopyLink={copyNothing}
      onSettlement={ignore}
    />,
  );
}

/** react-dom/server 转义文字的写法。 */
function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#x27;');
}

/** 画得出来，动作栏里事件那一块对得上 View（文件开头第 1 条）。 */
function checkPanel(world: World, state: State, next: Action | undefined, step: number, label: string): void {
  const view = observe(world, state);
  const html = screenOf(world, state, null);
  const root = parseMarkup(html);
  const panels = selectAll(root, '.ab-prompt');
  const prompt = view.ended === null ? view.prompts[0] : undefined;
  if (prompt === undefined) {
    expect(panels, label).toHaveLength(0);
    if (next !== undefined && step % 2 === 1) expect(screenOf(world, state, next), label).toContain('ab-title');
    return;
  }
  expect(panels.map((panel) => panel.attributes.get('data-prompt')), label).toEqual([prompt.type]);
  // 说明开头的钟点是做完那间房的时刻（同一步里报修了的话，弹出的时刻要晚报修的那几分钟）。
  const doneAt = view.rooms.find((room) => room.id === prompt.room)?.doneAt ?? null;
  if (doneAt === null) throw new Error(`${label}：弹出事件的 ${prompt.room} 还没做完`);
  const text = promptText(prompt, view, zhUi);
  expect(text.startsWith(`${toClock(doneAt)} 做完 ${prompt.room}`), label).toBe(true);
  expect(html, label).toContain(`<p class="ab-prompt-text" tabindex="-1">${escapeHtml(text)}</p>`);
  const more = view.prompts.length - 1;
  if (more > 0) expect(html, label).toContain(`<p class="ab-prompt-more">${escapeHtml(zhUi.events.more(more))}</p>`);
  else expect(html, label).not.toContain('ab-prompt-more');
  expect(
    selectAll(root, '.ab-option').map((button) => button.attributes.get('data-option')),
    label,
  ).toEqual(prompt.options.map((option) => option.id));
  for (const option of prompt.options) {
    expect(html, label).toContain(`data-option="${option.id}">${escapeHtml(optionText(prompt, option, zhUi))}</button>`);
  }
  expect(selectAll(root, '.ab-button').every((button) => button.attributes.has('disabled')), label).toBe(true);
  expect(selectAll(root, '.ts-pick'), label).toHaveLength(0);
  for (const option of prompt.options) {
    const chosen = screenOf(world, state, { type: 'respond', option: option.id });
    const chosenRoot = parseMarkup(chosen);
    const optionLabel = `${label} 选了 ${option.id}`;
    expect(selectAll(chosenRoot, '.ab-prompt'), optionLabel).toHaveLength(1);
    expect(selectAll(chosenRoot, '.ab-option'), optionLabel).toHaveLength(0);
    expect(chosen, optionLabel).toContain(`<h2 class="ab-title">${escapeHtml(optionText(prompt, option, zhUi))}</h2>`);
    expect(selectAll(chosenRoot, '.ab-lines'), optionLabel).toHaveLength(1);
    expect(selectAll(chosenRoot, '.is-grave'), optionLabel).toHaveLength(option.violation || option.endsShift ? 1 : 0);
  }
}

/** 回应以后那一句的种类，按选项的编号（引擎的 eventPrompt 定的）；帮人开门判负了，没有这一句。 */
const RESPONSE_KINDS: Readonly<Record<string, readonly string[]>> = {
  register: ['registered'],
  ignore: ['ignored'],
  refuse: ['refusedImpostor'],
  open: [],
};

/** 这一步自己的那一句（文件开头第 2 条），照日志直接推。index 是 entry 在 view.log 里的下标。 */
function ownKindsOf(view: View, entry: LogEntry, index: number): string[] {
  const { outcome } = entry;
  const openedBefore = (room: number): boolean =>
    view.log
      .slice(0, index)
      .some((earlier) => (earlier.outcome.type === 'cleaned' || earlier.outcome.type === 'interrupted') && earlier.outcome.room === room);
  switch (outcome.type) {
    case 'cleaned':
      return [openedBefore(outcome.room) ? 'resumed' : 'opened'];
    case 'interrupted':
      if (outcome.reason === 'guestReturns') return openedBefore(outcome.room) ? ['guestBack'] : ['opened', 'guestBack'];
      return [openedBefore(outcome.room) ? 'resumed' : 'opened'];
    case 'knockRefused':
      return ['refused'];
    case 'turnedBack':
      return [{ showerNoise: 'shower', linenShort: 'linenShort', hardStop: 'tooLate' }[outcome.reason]];
    case 'called':
      return ['called'];
    case 'restocked':
      return ['restocked'];
    case 'breakTaken':
      return ['rested'];
    case 'responded': {
      const kinds = RESPONSE_KINDS[outcome.option];
      if (kinds === undefined) throw new Error(`没见过的选项 ${outcome.option}`);
      return [...kinds];
    }
    case 'waited':
    case 'finished':
      return [];
  }
}

/** 这一步日志里的事件各一句（文件开头第 2 条），照日志直接推。 */
function eventKindsOf(entry: LogEntry): string[] {
  return entry.events.flatMap((record): string[] => {
    switch (record.type) {
      case 'extraTowels':
        return ['towels'];
      case 'guestReturns':
        return record.outcome === 'continue' ? ['guestStays'] : [];
      case 'rushRequest':
        return ['rush'];
      case 'maintenance':
        return ['maintenance'];
      default:
        return [];
    }
  });
}

const EXTRA_KINDS = ['vipInTime', 'doneAll', 'noticed'];

/** 结果句（文件开头第 2 条）：返回这一步画出来的种类。 */
function checkResults(world: World, state: State, label: string): string[] {
  const view = observe(world, state);
  const html = screenOf(world, state, null);
  const drawn = selectAll(parseMarkup(html), '.ab-result').map((element) => element.attributes.get('data-result') ?? '');
  const entry = view.log[view.log.length - 1];
  if (entry === undefined || view.ended !== null) {
    expect(drawn, label).toEqual([]);
    return drawn;
  }
  const own = ownKindsOf(view, entry, view.log.length - 1);
  // 到了门口布草不够、来不及敲门，是路上加送毛巾耽误的：加送毛巾那一句在前。
  const causeFirst = own.includes('linenShort') || own.includes('tooLate');
  const head = causeFirst ? [...eventKindsOf(entry), ...own] : [...own, ...eventKindsOf(entry)];
  expect(drawn.slice(0, head.length), label).toEqual(head);
  const extras = drawn.slice(head.length);
  expect(extras, label).toEqual(EXTRA_KINDS.filter((kind) => extras.includes(kind)));
  expect(new Set(drawn).size, label).toBe(drawn.length);
  const lines = resultLines(view, world.params, zhUi);
  expect(lines.map((line) => line.kind), label).toEqual(drawn);
  expect(resultKinds(view, world.params, recall(view, world.params)), label).toEqual(drawn);
  for (const line of lines) expect(html, `${label} ${line.kind}`).toContain(`data-result="${line.kind}">${escapeHtml(line.text)}</p>`);
  return drawn;
}

describe('事件：画得出来，动作栏里的事件那一块', () => {
  it.each(PARAM_SETS)(
    '%s：每个状态都画得出来；有事件要先回应时正好一块事件，说明、后面还有几件、选项按钮对得上第一件；选了选项画它的预览',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, eventSourceArb, picksArb, takeOverArb, (seed, source, picks, takeOver) => {
          const { world, states, actions } = traceOf(seed, params, source, picks, takeOver);
          for (const [index, state] of states.entries()) {
            checkPanel(world, state, actions[index], index, `${seed} 第 ${index} 步`);
          }
        }),
        { numRuns: UI_RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('事件：结果句', () => {
  it.each(PARAM_SETS)(
    '%s：动作栏的结果句照最后一条日志直接推：自己的那一句、事件按日志的顺序各一句、原来就有的几句；种类各不相同',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, eventSourceArb, picksArb, takeOverArb, (seed, source, picks, takeOver) => {
          const { world, states } = traceOf(seed, params, source, picks, takeOver);
          for (const [index, state] of states.entries()) checkResults(world, state, `${seed} 第 ${index} 步`);
        }),
        { numRuns: UI_RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('事件：不泄露', () => {
  it.each(PARAM_SETS)(
    '%s：随机前缀以后换掉还不知道的隐藏信息和还没发生的事件，前缀的每一步两个世界画出的主界面逐字相同',
    (_name, params) => {
      fc.assert(
        fc.property(
          seedArb,
          eventSourceArb,
          picksArb,
          takeOverArb,
          prefixArb,
          noiseArb,
          fc.nat(),
          (seed, source, picks, takeOver, prefix, noise, roomPick) => {
            const { world, states, actions } = traceOf(seed, params, source, picks, takeOver, prefix);
            const other = hideDifferently(world, lastOf(states), noise);
            for (const [index, state] of states.entries()) {
              const view = observe(world, state);
              const prompt = view.ended === null ? view.prompts[0] : undefined;
              const room = at(view.rooms, (roomPick + index) % view.rooms.length).id;
              const option = prompt === undefined ? undefined : prompt.options[(roomPick + index) % prompt.options.length];
              const probes: (Action | null)[] = [
                null,
                actions[index] ?? null,
                option === undefined ? { type: 'service', room } : { type: 'respond', option: option.id },
              ];
              const selected = probes[index % probes.length] ?? null;
              expect(screenOf(other, state, selected), `${seed} 第 ${index} 步`).toBe(screenOf(world, state, selected));
            }
          },
        ),
        { numRuns: UI_RUNS },
      );
    },
    TIMEOUT,
  );
});

describe('事件：动效', () => {
  it.each(PARAM_SETS)(
    '%s：每一步的时间表、关键帧和选择器照日志直接核对（加送毛巾停下、填到打扫做完、事件那一块淡入）',
    (_name, params) => {
      fc.assert(
        fc.property(seedArb, eventSourceArb, picksArb, takeOverArb, (seed, source, picks, takeOver) => {
          const { world, states } = traceOf(seed, params, source, picks, takeOver);
          for (const [index, state] of states.entries()) checkMotion(world, state, `${seed} 第 ${index} 步`);
        }),
        { numRuns: UI_RUNS },
      );
    },
    TIMEOUT,
  );
});

/** 自检要看到的（文件开头第 5 条）。 */
interface Seen {
  readonly events: Set<string>;
  readonly options: Set<string>;
  readonly kinds: Set<string>;
  twoPrompts: boolean;
  failed: boolean;
  towelPause: boolean;
  filledEarly: boolean;
  promptFades: boolean;
}

function look(trace: Trace, seen: Seen): void {
  const { world, states } = trace;
  for (const state of states) {
    const view = observe(world, state);
    if (view.prompts.length >= 2) seen.twoPrompts = true;
    if (view.ended === 'failed') seen.failed = true;
    const entry = view.log[view.log.length - 1];
    if (entry === undefined) continue;
    for (const record of entry.events) seen.events.add(record.type);
    if (entry.outcome.type === 'responded') seen.options.add(entry.outcome.option);
    for (const kind of resultKinds(view, world.params, recall(view, world.params))) seen.kinds.add(kind);
    const plan = motionPlan(view, world.params);
    if (plan === null) continue;
    if (plan.walk.some((point, index) => index > 0 && point.point.x === plan.walk[index - 1]?.point.x && point.point.y === plan.walk[index - 1]?.point.y)) {
      seen.towelPause = true;
    }
    if (plan.filled !== null && plan.done < plan.end) seen.filledEarly = true;
    if (plan.prompt) seen.promptFades = true;
  }
}

/** 弹出的两种事件记在回应里：失物和有人请你开门不进日志的 events，看回应的标识。 */
function respondedEvents(trace: Trace): string[] {
  const final = lastOf(trace.states);
  return final.log.flatMap((entry) => (entry.outcome.type === 'responded' ? [entry.outcome.event.split(':')[0] ?? ''] : []));
}

describe('自检', () => {
  it(
    '固定种子的样本里七种事件都发生过、四个选项都被选过、同一步弹出两件和判负都出现过，事件的结果句和动效都出现过',
    () => {
      const seen: Seen = {
        events: new Set(),
        options: new Set(),
        kinds: new Set(),
        twoPrompts: false,
        failed: false,
        towelPause: false,
        filledEarly: false,
        promptFades: false,
      };
      const sampleArb = fc.tuple(seedArb, eventSourceArb, picksArb, takeOverArb);
      for (const [, params] of PARAM_SETS) {
        for (const [seed, source, picks, takeOver] of fc.sample(sampleArb, { seed: SAMPLE_SEED, numRuns: SAMPLE_RUNS })) {
          const trace = traceOf(seed, params, source, picks, takeOver);
          look(trace, seen);
          for (const type of respondedEvents(trace)) seen.events.add(type);
        }
      }
      expect([...seen.events].sort()).toEqual([...EVENT_TYPES].sort());
      expect([...seen.options].sort()).toEqual(['ignore', 'open', 'refuse', 'register']);
      expect(seen.twoPrompts).toBe(true);
      expect(seen.failed).toBe(true);
      const eventKinds = ['shower', 'guestBack', 'resumed', 'towels', 'guestStays', 'rush', 'maintenance', 'registered', 'ignored', 'refusedImpostor'];
      expect(eventKinds.filter((kind) => !seen.kinds.has(kind))).toEqual([]);
      expect([seen.towelPause, seen.filledEarly, seen.promptFades]).toEqual([true, true, true]);
    },
    TIMEOUT,
  );

  it(
    '撒得密的样本里加送毛巾以后布草不够出现过',
    () => {
      const kinds = new Set<string>();
      const sampleArb = fc.tuple(seedArb, fc.array(fc.nat(), { minLength: 1, maxLength: 4 }), picksArb, takeOverArb);
      for (const [, params] of PARAM_SETS) {
        for (const [seed, noise, picks, takeOver] of fc.sample(sampleArb, { seed: SAMPLE_SEED, numRuns: SAMPLE_RUNS * 2 })) {
          const { world, states } = traceOf(seed, params, { kind: 'scattered', noise }, picks, takeOver);
          for (const state of states) {
            const view = observe(world, state);
            for (const kind of resultKinds(view, world.params, recall(view, world.params))) kinds.add(kind);
          }
        }
      }
      expect(kinds.has('linenShort')).toBe(true);
    },
    TIMEOUT,
  );
});
