/**
 * 回放、走法和"和上一局比"的测试用的小工具（tests/ui-replay*.ts、tests/ui-moves.test.ts、tests/ui-compare*.ts、
 * tests/ui-race-render.test.tsx）。
 *
 * 1. 成绩单从走法推：cardOf 把一班的日志写成走法（moves.ts）、在同一个世界里照着重走一遍（settlement.ts 的 lastRunOf），
 *    和界面里"上一局的你"走的是同一条路。不跑幽灵，不抽样，所以随便什么受控局面都能用，也快。
 * 2. 受控的一班：cardAfter 从开工照一串动作做完，动作由 apply 校验。waits 是原地等的那几步。
 * 3. 性质测试的几班（runsIn）：同一个世界里，新手的、手写规则的、照随机下标走几步再交给新手的、整班随机的；判负的没有成绩单，
 *    不要。它们互相当对手。
 */

import { initial, runShift, type Action, type Minute, type State, type World } from '../../src/engine';
import { novice } from '../../src/policies/novice';
import { rulebook } from '../../src/policies/rulebook';
import { writeMoves } from '../../src/ui/moves';
import { lastRunOf, type ScoreCard } from '../../src/ui/settlement';
import { act, play } from './drive';
import { lastOf, playShift, policyChooser } from './play';
import { HAND_PARAMS } from './world';

/** 你做完的一班的成绩单（文件开头第 1 条）；判负的没有成绩，抛错。 */
export function cardOf(world: World, state: State): ScoreCard {
  const card = lastRunOf(world, writeMoves(state.log));
  if (card === null) throw new Error('测试：这一班没有成绩单');
  return card;
}

/** 从开工照 actions 做完一班的成绩单。 */
export function cardAfter(world: World, ...actions: readonly Action[]): ScoreCard {
  return cardOf(world, play(world, initial(world), ...actions));
}

/** 从 from 等到 to 的那几步，每一步至多 waitStepMinutes（标准档 5 分钟）。 */
export function waits(from: Minute, to: Minute, step: Minute = HAND_PARAMS.standard.waitStepMinutes): Action[] {
  const actions: Action[] = [];
  for (let minute = from; minute < to; minute += step) actions.push(act.wait(Math.min(step, to - minute)));
  return actions;
}

/** 同一个世界里的几班（文件开头第 3 条），按说明里的顺序，判负的去掉；至少有新手和手写规则的两份。 */
export function runsIn(world: World, picks: readonly number[], takeOverAt: number): ScoreCard[] {
  const finals = [
    runShift(world, { kind: 'view', policy: novice }).final,
    runShift(world, { kind: 'view', policy: rulebook }).final,
    lastOf(playShift(world, picks, Number.POSITIVE_INFINITY, policyChooser(novice, takeOverAt)).states),
    lastOf(playShift(world, picks).states),
  ];
  return finals.flatMap((final) => (final.ended === 'failed' ? [] : [cardOf(world, final)]));
}

/** 几份里两两组成的场次：每一份都当一次你、当一次对手，也和自己比。 */
export function pairsOf<T>(cards: readonly T[]): [T, T][] {
  return cards.flatMap((you) => cards.map((rival): [T, T] => [you, rival]));
}
