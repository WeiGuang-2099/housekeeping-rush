/**
 * 赶不赶得上车（docs/DESIGN.md 的"成败：每班赶一班车"）：从一个 View 起照手写规则做下去，几点下班，各有多大可能。今天要赶
 * 哪班车、现在的把握、开门以前三种脏乱各有几成把握，都从这里算出来的几组下班时间里读。
 *
 * 1. 只收 View 和 params，和策略一样拿不到 World：采样（sampling.ts）按公开的分布，从"和这个 View 对得上"的世界里抽，推演
 *    （rollout.ts）在每一个抽出来的世界里照手写规则做到下班。所以算出来的只含玩家已知的信息，两个世界里看得到的东西一样，
 *    结果就一样（tests/odds.property.test.ts 的不泄露）。
 * 2. finishes 是 params.bus.scenarios 个场景各自的等效下班时间（罚时算在里面），从早到晚排好。把握（chanceBy）是其中不晚于
 *    那班车的占几分之几。它假定接下来照手写规则那样做：玩家做得比它好，实际赶上的就比写的多，做得差就少。
 * 3. 随机数由任务单派生（sampling.ts），前后两步抽的大多还是同一批世界，所以把握变了是因为发生了事，不是重新抽了一次签。
 * 4. 今天要赶的那班（busLine）：至少有 share 那么大一部分场景赶得上的最早一班。车从整点数起，每 params.bus.every 分钟一班
 *    （busAtOrAfter）。用开工的 View 算，同一个种子、同一档、同样的松紧，谁打开都一样。照真实的世界定线会先漏出今天
 *    难不难，所以不那样做。
 * 5. 一扇门（doorFinishes）：在确认"去打扫这间房"以前的 View 上，把这间房的脏乱分别换成三档、别的都不动，各推演一遍。第一步
 *    就是去这间房；只留门真的开了的场景：客人在房里、里面有淋浴声的不算，因为看到门开的时候已经知道不是那样。三档用的是
 *    同一批场景，互相比的时候共有的运气就减掉了。
 * 6. 班次已经结束的 View 抛错：下班时间已经定了，没有把握可说。
 */

import {
  SHIFT_START_OF_DAY,
  MESS_LEVELS,
  type BusPace,
  type MessLevel,
  type Minute,
  type Params,
  type RoomId,
  type View,
} from '../engine';
import { Rollout, scenarioOf } from './rollout';
import { knownFrom, sampleWorld } from './sampling';

/** 从 view 起照手写规则做到下班，每个场景的等效下班时间，从早到晚排好（文件开头第 2 条）。 */
export function finishes(view: View, params: Params): readonly Minute[] {
  const known = knownFrom(view, params);
  const rollout = new Rollout(view, params);
  return sorted(
    Array.from({ length: params.bus.scenarios }, (_, index) =>
      rollout.play(scenarioOf(sampleWorld(known, index), view), null),
    ),
  );
}

/** 从早到晚排好的下班时间里，不晚于 line 的占几分之几。一个场景都没有时抛错。 */
export function chanceBy(times: readonly Minute[], line: Minute): number {
  if (times.length === 0) throw new Error('赶车：没有推演出下班时间');
  // 二分找第一个晚于 line 的。
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (minuteAt(times, middle) <= line) low = middle + 1;
    else high = middle;
  }
  return low / times.length;
}

/** 从早到晚排好的下班时间里，至少占 share 的场景做得到的最早时刻。share 在 0 到 1 之间，不含 0。 */
export function finishBy(times: readonly Minute[], share: number): Minute {
  if (times.length === 0) throw new Error('赶车：没有推演出下班时间');
  // 减去一点点再取整：0.3 乘 600 这样的积可能比 180 大一丁点。
  const count = Math.ceil(share * times.length - 1e-9);
  return minuteAt(times, Math.min(times.length, Math.max(1, count)) - 1);
}

/** 不早于 minute 的第一班车。车从整点数起，每 params.bus.every 分钟一班。 */
export function busAtOrAfter(minute: Minute, params: Params): Minute {
  const { every } = params.bus;
  return Math.ceil((minute + SHIFT_START_OF_DAY) / every) * every - SHIFT_START_OF_DAY;
}

/** 今天要赶的那班（文件开头第 4 条）。times 是开工那一刻的 finishes。 */
export function busLine(times: readonly Minute[], params: Params, pace: BusPace): Minute {
  return busAtOrAfter(finishBy(times, params.bus.share[pace]), params);
}

/**
 * 第一次去开 room 的门，三种脏乱各自的等效下班时间，从早到晚排好（文件开头第 5 条）。view 是确认以前的，"去打扫这间房"要
 * 合法，这间房还没开过门。每个场景里门都不开时，三组都是空的。scenarios 是抽几个场景，少抽的是多抽的前面那些。
 */
export function doorFinishes(
  view: View,
  params: Params,
  room: RoomId,
  scenarios = params.bus.scenarios,
): Readonly<Record<MessLevel, readonly Minute[]>> {
  const known = knownFrom(view, params);
  const rollout = new Rollout(view, params);
  const times: Record<MessLevel, Minute[]> = { tidy: [], normal: [], disaster: [] };
  for (let index = 0; index < scenarios; index += 1) {
    for (const mess of MESS_LEVELS) {
      const scenario = scenarioOf(sampleWorld(known, index, { room, mess }), view);
      const finish = rollout.play(scenario, { type: 'service', room });
      if (rollout.opened) times[mess].push(finish);
    }
  }
  return { tidy: sorted(times.tidy), normal: sorted(times.normal), disaster: sorted(times.disaster) };
}

function sorted(times: Minute[]): Minute[] {
  return times.sort((a, b) => a - b);
}

function minuteAt(times: readonly Minute[], index: number): Minute {
  const minute = times[index];
  if (minute === undefined) throw new Error(`赶车：没有第 ${index} 个下班时间`);
  return minute;
}
