/**
 * 千里眼老手：阶段 2 的评测工具（docs/TASKS.md 阶段 2 的"评测工具"）。只用于评测，不作为幽灵出现，界面导入不到
 * （tests/ui-boundary.test.ts 第 10 条：界面不导入 src/sim）。
 *
 * 1. 做什么。老手每到一个决策点，对几个候选动作各推演到下班，挑平均成绩最好的（docs/DESIGN.md 的"老手"）。千里眼老手
 *    照这个做法，只是推演看的是真实世界，不采样：每个候选动作在真实世界上做一步，再让基础策略做到收工，按 score 的
 *    等效下班时间比。它知道全部真相，所以和全知一样拿 World 和 State，类型是 OraclePolicy，按 kind: 'oracle' 驱动；
 *    docs/DESIGN.md 的公平性约束里记着它算全知一类的评测工具。基础策略只看 View：推演的每一步只给它
 *    observe(world, state) 的结果和 world.params。
 *
 * 2. 量的是什么。推演看得见真相、没有采样的误差，候选是全部合法动作，三样都比真的老手乐观；它和全知的差剩下的，
 *    是只往前看一步、后面照基础策略做的代价，约等于算力的价格。这个差要明显小于不知情的代价的目标（老手落后全知
 *    8 到 20 分钟，docs/DESIGN.md 的"平衡与评测"），才给信息的价格留出空间。基础策略有两种：新手和手写规则
 *    （src/policies/rulebook.ts），在 npm run sim 里各跑一遍，再定老手用哪一个。
 *
 * 3. 候选。基础策略此刻自己的动作排第一，后面是 legalActions(world, state) 里别的动作（等待只列上限那一档，
 *    和合法动作的列法一样；基础策略自己的等待分钟数不同时另算一个候选）。有待回应的事件时，违规和判负的选项不算候选：
 *    幽灵永远按规矩做（docs/DESIGN.md 的"违规和判负"），不然不处理失物省几分钟，它就会选；判负的班次也没有成绩。
 *
 * 4. 挑法。每个候选的值：在真实世界上执行它，班次没结束就让基础策略从那里做到结束（第 5 条），取 score 的等效下班时间。
 *    挑值最小的，一样小时取排在前面的，所以基础策略自己的动作在打平时胜出。世界是确定的，基础策略无记忆、只看 View
 *    （View 由状态决定），所以挑出来的动作的值不大于基础策略自己动作的值，也就是基础策略从这里接着做的成绩；
 *    照这样一步步做下去，值不会变大，整班的成绩不比基础策略从同一个状态起做差（策略改进）。
 *    tests/clairvoyant.property.test.ts 检查这两条。
 *
 * 5. 推演不走共用驱动函数 runShift：它每一步深度冻结交给策略的 View，千里眼每个决策点要推演十几次，实测一班的耗时翻倍
 *    （约 38 毫秒对 84 毫秒）。推演给基础策略的东西和 runShift 一样（observe 的结果和 world.params），只是不冻结；
 *    基础策略不修改 View 由它们自己的契约测试管（交给它们的 View 深度冻结）。测试核对推演和 runShift 走到同一个结束的状态。
 *    步数上界和 runShift 相同（hardStop + 事件数 + 1），超了就抛错。
 *
 * 6. 纯函数：没有随机数，不读系统时间，不在决策之间记东西。同样的 world、state 和基础策略给出同样的动作。
 *    基础策略返回非法动作时，apply 的报错原样抛出。班次已经结束时调用会抛错。
 */

import {
  apply,
  legalActions,
  observe,
  score,
  type Action,
  type Minute,
  type OraclePolicy,
  type Policy,
  type State,
  type World,
} from '../engine';

/** 一个候选动作和它的值：做了它，再让基础策略做到收工的等效下班时间。 */
export interface Candidate {
  readonly action: Action;
  readonly value: Minute;
}

/** 千里眼老手：以 base 为基础策略，挑值最小的候选动作（见文件开头第 3、4 条）。 */
export function clairvoyant(base: Policy): OraclePolicy {
  return (world, state) => {
    let best: Candidate | null = null;
    for (const candidate of clairvoyantCandidates(world, state, base)) {
      if (best === null || candidate.value < best.value) best = candidate;
    }
    // 候选里至少有基础策略自己的动作。
    if (best === null) throw new Error('千里眼：没有候选动作');
    return best.action;
  };
}

/** 回应事件时选的是不是按规矩的选项（既不违规也不判负）；别的动作都算。 */
function byTheRules(action: Action, state: State): boolean {
  if (action.type !== 'respond') return true;
  const option = state.prompts[0]?.options.find((candidate) => candidate.id === action.option);
  return option !== undefined && !option.violation && !option.endsShift;
}

/**
 * 这一步的全部候选和它们的值，按文件开头第 3 条的顺序：基础策略自己的动作排第一。班次已经结束时抛错。
 */
export function clairvoyantCandidates(world: World, state: State, base: Policy): Candidate[] {
  if (state.ended !== null) throw new Error('千里眼：班次已经结束，没有合法动作');
  const own = base(observe(world, state), world.params);
  const others = legalActions(world, state).filter((action) => !sameAction(action, own) && byTheRules(action, state));
  const actions = [own, ...others];
  return actions.map((action) => {
    const next = apply(world, state, action);
    return { action, value: score(world, next.ended === null ? rollout(world, next, base) : next).equivalentFinish };
  });
}

/**
 * 基础策略从 state 起一直做到班次结束，返回结束时的状态（文件开头第 5 条）：每一步只给它 observe 的结果和 world.params，
 * 用 apply 执行。走满 hardStop + 事件数 + 1 步班次还没结束就抛错。
 */
export function rollout(world: World, state: State, base: Policy): State {
  const limit = world.params.shift.hardStop + world.events.length + 1;
  let current = state;
  for (let steps = 0; current.ended === null; steps++) {
    if (steps >= limit) throw new Error(`千里眼：推演走了 ${limit} 步，班次还没结束`);
    current = apply(world, current, base(observe(world, current), world.params));
  }
  return current;
}

function sameAction(a: Action, b: Action): boolean {
  switch (a.type) {
    case 'service':
      return b.type === 'service' && b.room === a.room;
    case 'wait':
      return b.type === 'wait' && b.minutes === a.minutes;
    case 'respond':
      return b.type === 'respond' && b.option === a.option;
    default:
      return b.type === a.type;
  }
}
