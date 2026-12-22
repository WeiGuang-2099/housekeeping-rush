/**
 * 画主界面的性质测试共用的（tests/ui-screen.property.test.tsx、tests/ui-events.property.test.tsx、tests/ui-motion.property.test.tsx、
 * tests/helpers/motionCheck.tsx）：一步，App 画这一步的整屏，和只画任务单、动作栏两块。
 *
 * 1. 一步（ScreenStep）是一个世界、这一步以前和以后的状态、今天要赶的车。数据和 App 一样经 src/ui/shift.ts 的 screenProps 拿，只有
 *    View 和 params；同一个世界、同一个状态给出的 View 是同一个对象，上一步算过的把握这一步不用再算（bus.ts 的 busBar 按 View 记着）。
 * 2. 今天要赶的车，规则里由开工的 View 抽样定（bus.ts 的 todaysBus）；主界面只拿它画、拿它算轴，测试给一个合理的钟点就行。
 * 3. 主界面每画一次都要抽样算把握，第一次开一间房的门还要为三种脏乱各抽一遍（先拿 params.bus.glance 那几个场景看一眼）。抽几个
 *    场景写在 params.bus 里，三档是 600（看一眼 120），画一屏几十到一百毫秒。fewScenarios 只把它们换成 40 和 15（和 ODD_PARAMS
 *    一样多），走的还是同一条路，一屏几毫秒，轨迹的每一步都画得起。
 * 4. 抽样要求玩家知道的事都在公开的时段里。撒得密的事件（tests/helpers/events.ts 的 scatterEvents）时刻可能在时段以外，那样的世界
 *    画不了整屏；要密的事件用 denseEvents 的参数生成，或者只画任务单和动作栏（boardOf，不抽样）。
 */

import fc from 'fast-check';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Action, Minute, Params, State, World } from '../../src/engine';
import { ActionBar } from '../../src/ui/ActionBar';
import { previewAction } from '../../src/ui/preview';
import { screenProps, type ScreenData } from '../../src/ui/shift';
import { ShiftScreen } from '../../src/ui/ShiftScreen';
import { TaskSheet } from '../../src/ui/TaskSheet';
import { at } from './play';

/** 今天要赶的车：14:40 到 17:20 里的一班，有早有晚，含 17:00 以后的（轴延到它）。 */
export const lineArb: fc.Arbitrary<Minute> = fc.constantFrom(370, 410, 450, 490, 530);

/** 一步（文件开头第 1 条）：before 是这一步以前的状态，开工时没有，为 null；state 是这一步以后的。 */
export interface ScreenStep {
  readonly world: World;
  readonly before: State | null;
  readonly state: State;
  readonly line: Minute;
}

/** 轨迹的第 index 个状态是哪一步。 */
export function stepAt(world: World, states: readonly State[], index: number, line: Minute): ScreenStep {
  return { world, before: index === 0 ? null : at(states, index - 1), state: at(states, index), line };
}

/** 主界面拿到的数据，selected 是正在预览的动作。 */
export function dataOf({ world, before, state }: ScreenStep, selected: Action | null = null): ScreenData {
  return screenProps({ world, state, before, selected, page: 'shift', picking: false });
}

/** 只把抽的场景数换少的一套参数（文件开头第 3 条）。 */
export function fewScenarios(params: Params): Params {
  return { ...params, bus: { ...params.bus, scenarios: 40, glance: { ...params.bus.glance, scenarios: 15 } } };
}

/** 不做任何事的回调：服务端渲染不会调用它们。 */
const ignore = (): void => undefined;
/** 不做任何事的复制回调，App 传的是 address.ts 的 copyLink。 */
const copyNothing = (): Promise<boolean> => Promise.resolve(false);

/** 给画出来的套上外层，例如测试语言（tests/helpers/language.tsx 的 inTestLanguage）。 */
type Wrap = (screen: ReactElement) => ReactElement;

/** App 画出的主界面，selected 是正在预览的动作；复制链接和看结算的回调也给。 */
export function appScreen(step: ScreenStep, selected: Action | null = null, wrap: Wrap = (screen) => screen): string {
  const { view, before, params } = dataOf(step);
  return renderToStaticMarkup(
    wrap(
      <ShiftScreen
        view={view}
        before={before}
        params={params}
        selected={selected}
        line={step.line}
        onSelect={ignore}
        onCancel={ignore}
        onConfirm={ignore}
        onCopyLink={copyNothing}
        onSettlement={ignore}
      />,
    ),
  );
}

/**
 * 只画任务单和动作栏，照主界面的接法（src/ui/ShiftScreen.tsx），没有定成败的门的那一句。不抽样，哪种世界都画得出来（文件开头第 4 条），
 * 也快得多，轨迹的每一步都画得起。
 */
export function boardOf(step: ScreenStep, selected: Action | null = null): string {
  const { view, params } = dataOf(step);
  const preview = selected === null ? null : previewAction(view, params, selected);
  return renderToStaticMarkup(
    <>
      <TaskSheet view={view} params={params} preview={preview} onSelect={ignore} />
      <ActionBar
        view={view}
        params={params}
        preview={preview}
        onSelect={ignore}
        onCancel={ignore}
        onConfirm={ignore}
        onSettlement={ignore}
      />
    </>,
  );
}
