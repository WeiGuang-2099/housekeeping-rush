/**
 * 老手：正式对手，看到的和玩家一样多（docs/DESIGN.md 的"老手：确定化采样加推演"）。每一步抽一批和现在的 View 对得上的世界，
 * 把每个合法动作在每个世界里各推演到下班，比平均几点下班。
 *
 * 1. 契约和新手、手写规则一样（docs/DESIGN.md 的"策略的契约"）：类型是 Policy，只拿到 View 和 params；无记忆的纯函数，同一个
 *    View 给出同一个动作，不修改 View；只返回合法动作。要用的随机数由 View 里的任务单派生（sampling.ts 文件开头第 3 条），
 *    所以同一个 View 抽出来的总是同一批世界。只从引擎的对外入口、采样、推演和手写规则导入，不导入 generate，不读种子
 *    （tests/engine-purity.test.ts）。
 *
 * 2. 每一步：
 *    (1) 有事件等着回应，按规矩回应（properResponse），不推演。
 *    (2) 候选是手写规则（rulebook.ts）自己的动作，加上别的全部合法动作（等待只试列出的那一档，和 legalActionsForView 一样）。
 *        只有一个就直接做它。
 *    (3) 抽 params.veteran.scenarios 个世界，所有候选共用。每个候选在每个世界里先做它，再照手写规则做到下班，记下等效下班时间。
 *    (4) 手写规则自己的动作打底。别的候选逐个世界减它的，平均要早出 params.veteran.deviateErrors 个标准误以上才够格；够格的里面
 *        取平均最早的，一样早取排在前面的；一个都不够格，就照手写规则。
 *
 * 3. 为什么要打底。世界只有几十个，直接挑平均最早的，会把碰巧早一两分钟的动作当真，绕很多没道理的路。
 *    门槛按标准误算，不按固定的分钟数：差别稳定的时候早一分钟也算数，忽早忽晚的时候早三分钟也不信。
 *
 * 4. 推演里接下来的动作照手写规则，它只看推演时的 View，所以老手不会以为自己以后看得见真相，电话值多少分钟是算得出来的。
 */

import { legalActionsForView, properResponse, type Action, type Minute, type Params, type Policy, type View } from '../engine';
import { Rollout, scenarioOf } from './rollout';
import { rulebook } from './rulebook';
import { knownFrom, sampleWorld } from './sampling';

/** 一个候选动作，和它在每个抽出来的世界里推演到下班的等效下班时间；同一批候选的 finishes 按同样的世界、同样的顺序。 */
export interface Choice {
  readonly action: Action;
  readonly finishes: readonly Minute[];
}

/** 老手。每一步怎么决定见文件开头第 2 条。 */
export const veteran: Policy = (view, params) => {
  if (view.ended !== null) throw new Error('老手：班次已经结束，没有合法动作');
  if (view.prompts.length > 0) return properResponse(view.prompts);
  return bestChoice(veteranChoices(view, params), params).action;
};

/**
 * 这一步的全部候选（文件开头第 2 条的 (2) 和 (3)），手写规则自己的动作排在第一个，别的按 legalActionsForView 的顺序。
 * 只有一个候选时不推演，finishes 是空的。view 里不能有等着回应的事件，班次也不能已经结束。
 */
export function veteranChoices(view: View, params: Params): readonly Choice[] {
  const own = rulebook(view, params);
  const others = legalActionsForView(view, params).filter((action) => !sameAction(action, own));
  if (others.length === 0) return [{ action: own, finishes: [] }];
  const known = knownFrom(view, params);
  const scenarios = Array.from({ length: params.veteran.scenarios }, (_, index) =>
    scenarioOf(sampleWorld(known, index), view),
  );
  const rollout = new Rollout(view, params);
  return [own, ...others].map((action) => ({
    action,
    finishes: scenarios.map((scenario) => rollout.play(scenario, action)),
  }));
}

/** 从候选里挑（文件开头第 2 条的 (4)）。choices 的第一个是手写规则自己的动作。 */
export function bestChoice(choices: readonly Choice[], params: Params): Choice {
  const [own, ...others] = choices;
  if (own === undefined) throw new Error('老手：没有候选动作');
  let best = own;
  let bestGain = 0;
  for (const choice of others) {
    const { mean, error } = gainOver(own, choice);
    if (mean > bestGain && mean > params.veteran.deviateErrors * error) {
      best = choice;
      bestGain = mean;
    }
  }
  return best;
}

/** choice 比 own 平均早几分钟，和这个平均数的标准误。逐个世界配对相减，两者共有的运气就减掉了。 */
function gainOver(own: Choice, choice: Choice): { mean: number; error: number } {
  const gains = own.finishes.map((finish, index) => {
    const other = choice.finishes[index];
    if (other === undefined) throw new Error('老手：两个候选推演的世界不一样多');
    return finish - other;
  });
  const count = gains.length;
  const mean = gains.reduce((sum, gain) => sum + gain, 0) / count;
  const variance = gains.reduce((sum, gain) => sum + (gain - mean) ** 2, 0) / Math.max(1, count - 1);
  return { mean, error: Math.sqrt(variance / count) };
}

function sameAction(a: Action, b: Action): boolean {
  if (a.type === 'service') return b.type === 'service' && a.room === b.room;
  if (a.type === 'wait') return b.type === 'wait' && a.minutes === b.minutes;
  if (a.type === 'respond') return b.type === 'respond' && a.option === b.option;
  return a.type === b.type;
}
