/**
 * 全知幽灵：知道全部隐藏信息的上界（docs/DESIGN.md 的"全知：已知一切的上界"）。阶段 0 用束搜索，是近似全知，
 * 不保证最优；阶段 2 升级为子集动态规划，在 6 间房的小关卡上和暴力枚举对照。
 *
 * 1. 契约。类型是 OraclePolicy：拿到 World 和 State，返回一个动作。和玩家用同一套合法性：退房房要打电话标记以后
 *    才能去；请勿打扰房要打电话，或者路过、停留在它的门位，得知摘牌以后才能去。知道隐藏信息不等于可以直接去，
 *    所以打电话和路过、停留也在计划里。返回的动作在 legalActions(world, state) 里，等待是 1 到列出的上限之间的
 *    整数分钟；返回之前用 legalActions 核对一遍，不合法就抛错（说明第 7 条的模型和规则对不上）。
 *    纯函数：不在决策之间记东西，同样的 world 和 state 给出同样的动作，不修改传入的参数，没有随机数
 *    （第 5 条新手的走法交给 runShift，它会冻结 state 里的日志条目，值不变，见 src/engine/drive.ts）。
 *    数值都从 world.params 读，束宽是 params.oracle.beamWidth。只从引擎的对外入口和新手（./novice，见第 5 条）导入，
 *    不导入 generate，也用不着种子（tests/engine-purity.test.ts 检查）。班次结束以后调用会抛错。
 *
 * 2. 每一步重新规划。oraclePlan 从传入的状态搜出一份做到收工的完整计划，oracle 返回它的第一个动作，下一步再从新的
 *    状态重新搜。不缓存计划：同一个状态不管从哪里来、什么时候问，答案都一样，回放和中途接手都可以直接调用。
 *    代价是每个决策点都搜一遍。本机实测（束宽 24，2026-12-19）一班二十来个决策点，每个约 2 毫秒，一班约 40 毫秒
 *    （含新手的走法），带事件的班次慢两成左右。
 *    束搜索不是时间一致的：开工时的计划，和照着每一步重新规划实际做出来的结果，可能差几分钟，多数时候相同，
 *    不同时多半是实际的更好。
 *
 * 3. 动作的粒度。搜索里的一步是"去某间房的下一趟"，展开成一串引擎动作：
 *      [回服务间补货] [回服务间休息] [原地等待……] [打电话] [原地等待……] 去这间房 [回应……]
 *    方括号里的都可以没有。等待按 waitStepMinutes 拆成几次，最后一次等剩下的分钟数。
 *    - 一间房要去几趟由掷好的事件定（第 8 条），先后是固定的：第一次要开门时会听到淋浴声的，先去一趟，到门口听一声
 *      就走；客人中途回来说请稍后再来的，第一次开门的那一趟做到那一分钟停下；最后一趟做完。没有这两种事件的房间一趟做完。
 *    - 补货和休息只放在去某间房之前，两样都要时先补货再休息（同在服务间）；14:30 起还没休息，下一个动作只能是休息，
 *      这时先休息。还没到能休息的时候，先原地等到走过去正好 10:30。
 *    - 退房房还没标记：去之前打一次电话，挂断时刻正好是它退房的时刻，已经过了就马上打。
 *    - 请勿打扰房还不知道摘牌：去之前打一次电话，挂断时刻正好是摘牌的时刻；或者人已经在它的门位上，就原地等到摘牌。
 *      路过、停留时看到摘牌，照规则逐个门位算，看到了就不用再打。
 *    - 客人还没出门的续住房和请勿打扰房：原地等到出发以后正好在客人出门时到门口（也不早于状态里已有的回来时间，
 *      和计划里听过淋浴声、做到一半以后的回来时间），不敲会被拒的门。电话要是也得打，就放在这段等待的末尾，
 *      挂断时刻尽量晚，问出来的消息不会更少。
 *    - 一通电话标记挂断以前退房的全部退房房，也得知那以前摘牌的全部请勿打扰房；后面要去的房间因此已经标记、
 *      已知摘牌的，就不用再打。
 *    - 做完一间房时有失物、冒充者要回应的，计划里紧跟着按规矩回应（第 8 条）。
 *    收尾是最后一步：还没休息先休息；17:00 前收工不合法（还有要做、却来不及在 17:00 前做完的房间）时，来得及就先
 *    回服务间补一次货，在那里等到 17:00，17:00 起还车不用再走路；然后收工还车。
 *
 * 4. 束搜索。按计划里做完的趟数分层（没有事件时就是做完的房间数）：每一步正好做完一趟，同一层里的局面做完的趟数相同。
 *    每层从上一层留下的每个局面出发，试每间没做完的房间的下一趟，配上可选的补货、休息和得知能进的办法（打电话、
 *    在门口等摘牌），去掉进不去、来不及、做到 17:00 会被截断的，以及单看这间房、照不耽误的到达时刻算，后面几趟也
 *    来不及在 17:00 前做完的（听一声、做一半都不算完成）。这只是剪枝：别的房间更划算时，计划里也可能听过淋浴声就不再
 *    回来。同样的（做完的房间、听过淋浴声和做到一半的房间、已知的标记和摘牌、位置、布草、是否休息过、
 *    加送毛巾和冒充者发生过没有）只留估值小的那个，再按估值留 beamWidth 个。
 *    每个局面也试一次收尾，所有收尾里等效下班时间最小的就是计划。估值是估计的等效下班时间：现在加上剩下的打扫、
 *    休息、补货、电话、事件和步行的下界，不早于每间房最早能做完的时刻（几趟之间要隔开的分钟也算上），再加上已有的
 *    罚时和看得出来躲不掉的罚时（赶不上的时限、17:00 前做不完的房间）。只在同一层里比较，不要求是下界。
 *
 * 5. 不比新手差。新手从这个状态起做到收工的走法（用共用驱动函数 runShift 按规则真的走一遍）也是候选，严格更好时用它的第一个动作。
 *    所以每一步的计划都不比新手从这一步接着做差。实际做出来的结果因为第 2 条的重新规划，不严格保证这一点，
 *    测试在一批固定的种子上核对平均成绩不差于新手。
 *
 * 6. 近似。docs/TASKS.md 里也列了。
 *    - 不去会被拒的房间，所以不会得知新的回来时间；状态里已有的回来时间照样遵守。也就用不上"敲一扇会被拒的门，
 *      换个位置"这种走法。
 *    - 电话只在去一间要它的房间之前打，挂断时刻掐在第 3 条说的时刻；不在空等的时候顺路先打一通，留给后面的房间用
 *      （试过这种走法，平均成绩几乎不变，搜索却慢三分之一，就去掉了）。
 *    - 补货和休息只放在去某间房之前和收尾里。
 *    - 不开始做到 17:00 会被截断的房间：截断的房间不算完成。
 *    - 束搜索不穷举，每层只留 beamWidth 个局面；每一步重新规划，前后的计划不一定一致（第 2 条）。
 *    - 不专门等前台催房来标记那间退房房：到了催的时刻它自然算已标记，在那以前要去还是打电话。
 *    - 会被加送毛巾耽误的那一步，出发的时刻照旧按不耽误算（本来可以早几分钟出发，到门口时客人照样已经出门）。
 *    - 不为了在空等的时候把加送毛巾送掉而专门走一趟：布草够用时不补货，比如离 10:30 还早、没有房间可做时，本来可以先回
 *      服务间补货，路上被叫住也不耽误什么，全知却等到去休息的路上才被叫住。试过收尾和去房间之前都可以为此补货，三档各
 *      300 个种子开工时的计划一局也没有变好，新手走出来的两千多个决策点上只有一个早了 2 分钟，搜索却慢 7% 左右，就没加。
 *    - 不打算在门口进不去的步（加送毛巾以后来不及在 17:00 前敲一次门、布草不够第一次开门）；听淋浴声那一趟躲不掉，照样去。
 *    - 一步里要打电话才能去的房间（第 3 条），要是在这一步前面的补货、休息里就已经得知能进（路上看到摘牌，或者到了
 *      催房的时刻），这一步就不成立，不改成不打电话直接去。审查时试过改成直接去，三档各 150 个种子开工时的计划平均只早
 *      0.02 到 0.10 分钟，没有事件的班次也会跟着变，就没改。
 *
 * 7. 模型和规则。搜索不调用 apply（太慢），在一个只有数字的模型里照 rules.ts 的规则推演：合法性、逐个门位的步行和
 *    门位观察、等待和动作结束时的门位观察、电话按挂断时刻标记、打扫的分钟数（cleanMinutes）、布草、14:30 和 17:00、
 *    事件（第 8 条），以及 score.ts 的计分。测试从随机可达的状态出发（有的世界带事件），用 apply 重放 oraclePlan 的
 *    全部动作，成绩必须和计划给出的完全相同。
 *
 * 8. 事件（docs/DESIGN.md 的"事件"）。掷好的事件全知都知道：模型读 world.events，去掉 state.fired 里已经发生的，
 *    照 rules.ts 开头第 5 条推演。有待回应的事件时先按规矩回应（properResponse），再从回应以后的状态规划。
 *    - 淋浴声、客人说请稍后再来：多出来的那一趟（第 3 条）。听到淋浴声的时刻、停下的时刻加上 params 的分钟数，
 *      才能再来。客人说请继续的什么都不变。
 *    - 加送毛巾：游标的步行（打扫、补货、休息、收工）在掷好的时刻以后、17:00 以前到的第一个门位不是 0 的门位停下
 *      （起点也算），车里扣布草，之后的到达时刻往后挪。合法性照旧按不耽误的时刻判断，到了门口按耽误以后的时刻判断。
 *    - 再也不会发生的不放进模型：加送毛巾、前台催房掷在 17:00 起（含 17:00 整）的，冒充者掷得比 17:00 还晚的（恰好
 *      17:00 做完的房间照样碰得上掷在 17:00 的冒充者）。
 *    - 维修、失物、冒充者：做完那一刻报修，再按规矩回应，先失物再冒充者；回应的动作和分钟数取 eventPrompt 拼出的弹出事件。
 *      时限按打扫做完的那一刻算。冒充者在掷好的时刻以后第一次做完一间房时发生。
 *    - 前台催房：rules 在每个动作收尾时看催的时刻落没落在这一步里、那一刻那间房做完了没有；动作一个接一个，所以催没催
 *      只由那间房做完的时刻定，局面里不另记：时刻到了、它还没做完，就算已标记；晚于催的时刻才做完的，时限从催的时刻算；
 *      收工时还没做完的，一定已经被催过。
 *    没有这些事件的世界上，模型、键和估值和以前一模一样。
 */

import {
  apply,
  cleanMinutes,
  eventKeyOf,
  eventPrompt,
  legalActions,
  properResponse,
  runShift,
  score,
  walkMinutes,
  walkPath,
  type Action,
  type EventPrompt,
  type Minute,
  type OraclePolicy,
  type Params,
  type Place,
  type RoomId,
  type RoomKind,
  type ScheduledEvent,
  type State,
  type World,
} from '../engine';
import { novice } from './novice';

/** 全知幽灵：从这个状态重新规划，返回计划的第一个动作（见文件开头）。 */
export const oracle: OraclePolicy = (world, state) => {
  const first = oraclePlan(world, state).actions[0];
  if (first === undefined) throw new Error('全知：计划里没有动作');
  if (!isLegal(first, legalActions(world, state))) {
    throw new Error(`全知：计划的第一个动作 ${JSON.stringify(first)} 不合法，搜索用的模型和规则对不上`);
  }
  return first;
};

/** 全知从某个状态做到收工的计划。 */
export interface OraclePlan {
  /** 从传入的状态起一直到收工还车的全部动作，按执行的顺序。 */
  readonly actions: readonly Action[];
  /** 照这些动作做完这一班的等效下班时间，也就是 score 给出的 equivalentFinish。 */
  readonly equivalentFinish: Minute;
  /** 计划从哪来：束搜索，或者新手的走法（只在它严格更好时）。 */
  readonly source: 'search' | 'novice';
}

/**
 * 从 state 起做到收工的计划（文件开头第 2 到 5 条）：束搜索的结果和新手的走法里，取等效下班时间小的，一样时取束搜索的。
 * 有待回应的事件时，先按规矩回应（properResponse，幽灵永远按规矩做），再从回应以后的状态规划。班次已经结束时抛错。
 */
export function oraclePlan(world: World, state: State): OraclePlan {
  if (state.ended !== null) throw new Error('全知：班次已经结束，没有合法动作');
  if (state.prompts.length > 0) {
    const respond = properResponse(state.prompts);
    const rest = oraclePlan(world, apply(world, state, respond));
    return { ...rest, actions: [respond, ...rest.actions] };
  }
  const searched = searchPlan(world, state);
  const greedy = novicePlan(world, state);
  return greedy.equivalentFinish < searched.equivalentFinish ? greedy : searched;
}

/** 等待可以是 1 到列出的上限之间的任意整数分钟，其余的动作要出现在合法动作的列表里。 */
function isLegal(action: Action, legal: readonly Action[]): boolean {
  if (action.type === 'wait') {
    const listed = legal.find((candidate) => candidate.type === 'wait');
    return (
      listed?.type === 'wait' && Number.isInteger(action.minutes) && action.minutes >= 1 && action.minutes <= listed.minutes
    );
  }
  return legal.some((candidate) => sameAction(candidate, action));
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

// ---------------------------------------------------------------------------
// 新手的走法（文件开头第 5 条）
// ---------------------------------------------------------------------------

/**
 * 新手从 state 起做到收工：交给共用驱动函数 runShift（每一步只给新手 observe 的结果和 world.params，用 apply 执行），
 * 最后用 score 计分。
 */
function novicePlan(world: World, state: State): OraclePlan {
  const run = runShift(world, { kind: 'view', policy: novice }, state);
  return { actions: run.actions, equivalentFinish: score(world, run.final).equivalentFinish, source: 'novice' };
}

// ---------------------------------------------------------------------------
// 搜索用的模型（文件开头第 7 条）
// ---------------------------------------------------------------------------

/** 位掩码用 32 位整数的位运算，最高用到第 29 位，房间再多就抛错。 */
const MAX_ROOMS = 30;

/** Node.fired 和 Cursor.fired 的位：计划里加送毛巾、冒充者已经发生（只在模型里它们还会发生时才用到）。 */
const TOWELS = 1;
const IMPOSTOR = 2;

/** 按规矩回应一个弹出的事件：回应的动作，和选中的选项花的分钟数。 */
interface Response {
  readonly action: Action;
  readonly minutes: Minute;
}

/** 模型里的一间房：还没做完，这一班还可能要做。整班不摘牌的请勿打扰房永远不能做，也不算未完成，不进模型。 */
interface ModelRoom {
  /** 在 model.rooms 里的下标。 */
  readonly index: number;
  /** 这间房在各个房间集合（位掩码）里的位，是 1 左移 index。 */
  readonly bit: number;
  readonly id: RoomId;
  readonly kind: RoomKind;
  /** 门位在位置表里的编号。 */
  readonly place: number;
  /** 门位所在楼层在楼层表里的编号，以及门位号。估值算步行的下界用。 */
  readonly floor: number;
  readonly door: number;
  /** 还要打扫的分钟数，几趟加起来（从搜索开始时已做的分钟数算起）。 */
  readonly minutes: Minute;
  /** 第一次开门时要扣的布草；搜索开始前已经开过门（做了几分钟）的为 0。 */
  readonly linen: number;
  /**
   * 到门口不早于这个时刻才进得去，早到就会被拒或者不合法：续住房和请勿打扰房是客人出门的时刻，状态里有回来时间的
   * 取两者中晚的；退房房标记了就一定已退，只看回来时间。没有限制时是负无穷。计划里听过淋浴声、做到一半以后的
   * 回来时间另记在局面里（Cursor.enterFromOf）。
   */
  readonly enterFrom: Minute;
  /**
   * 要打电话问的事发生的时刻：退房房是退房时刻，请勿打扰房是摘牌时刻。挂断时刻不早于它的电话就能问出来，
   * 请勿打扰房在这个时刻以后路过、停留也能看到。续住房为 null。
   */
  readonly infoAt: Minute | null;
  readonly vipDeadline: Minute | null;
  readonly rushDeadline: Minute | null;
  /** 第一次要开门时会听到淋浴声：要先单独去一趟（文件开头第 3、8 条）。 */
  readonly shower: boolean;
  /** 客人中途回来说请稍后再来：第一次开门的那一趟打扫多少分钟就停下（从搜索开始时已做的分钟数算起）；不会发生为 null。 */
  readonly pause: Minute | null;
  /** 做完时报修花的分钟数，没有维修为 0。 */
  readonly repair: Minute;
  /** 做完时弹出的失物，按规矩回应；没有为 null。 */
  readonly lost: Response | null;
}

/** 步行途中经过一个有请勿打扰房的门位：位置编号，以及从出发算起第几分钟到那里。 */
interface Sighting {
  readonly place: number;
  readonly offset: Minute;
}

/** 步行途中到的一个门位不是 0 的门位（加送毛巾用）：从出发算起第几分钟到；门位上有请勿打扰房时是位置编号，没有为 -1。 */
interface Stop {
  readonly offset: Minute;
  readonly sight: number;
}

/** 还会发生的加送毛巾：掷好的时刻，停下的分钟数，要给的布草份数。 */
interface Towels {
  readonly at: Minute;
  readonly minutes: Minute;
  readonly linen: number;
}

/** 还会发生的冒充者：掷好的时刻，按规矩回应。 */
interface Impostor {
  readonly at: Minute;
  readonly response: Response;
}

/** 还会发生的前台催房：那间退房房，催的时刻，被催以后的时限。 */
interface Rush {
  readonly room: ModelRoom;
  readonly at: Minute;
  readonly deadline: Minute;
}

/** 一次规划用的模型。位置只有服务间、开始时所在的位置和各房间的门位，各出现一次，按编号查表。 */
interface Model {
  readonly params: Params;
  /** 按 world.rooms 的顺序。 */
  readonly rooms: readonly ModelRoom[];
  readonly placeCount: number;
  /** 服务间的位置编号。 */
  readonly service: number;
  /** 每个位置所在楼层在楼层表里的编号，以及门位号。 */
  readonly placeFloor: readonly number[];
  readonly placeDoor: readonly number[];
  /** 楼层表的长度，以及服务间所在楼层的编号。 */
  readonly floorCount: number;
  readonly serviceFloor: number;
  /** walk[a * placeCount + b]：从 a 走到 b 的分钟数（walkMinutes）。 */
  readonly walk: readonly Minute[];
  /** sightings[a * placeCount + b]：从 a 走到 b 途中（含起点和终点）经过的有请勿打扰房的门位（walkPath）。 */
  readonly sightings: readonly (readonly Sighting[])[];
  /** stops[a * placeCount + b]：从 a 走到 b 途中（含起点和终点）经过的门位不是 0 的门位，按到达的先后（walkPath）。 */
  readonly stops: readonly (readonly Stop[])[];
  /** doorRooms[p]：门位 p 上模型里的请勿打扰房。 */
  readonly doorRooms: readonly (readonly ModelRoom[])[];
  /** 要去不止一趟的房间（有淋浴声或者会做到一半），按 rooms 的顺序：去重的键里记它们走到了第几趟。 */
  readonly visitRooms: readonly ModelRoom[];
  /** 还会发生的加送毛巾、冒充者、前台催房（文件开头第 8 条）；不会发生为 null。 */
  readonly towels: Towels | null;
  readonly impostor: Impostor | null;
  readonly rush: Rush | null;
  /** 搜索开始之前已经做完的房间的超时罚时（贵宾、催房）。 */
  readonly settled: Minute;
  /** 去重用的数字键的进位；房间太多、数字键可能超过安全整数时为 null，改用字符串键。 */
  readonly keyScale: { readonly rooms: number; readonly cart: number; readonly extra: number } | null;
}

/** 搜索树上的一个局面：从开始的状态照计划做了若干步以后。 */
interface Node {
  readonly t: Minute;
  readonly place: number;
  readonly cart: number;
  readonly rested: boolean;
  /** 计划里做完的房间。 */
  readonly done: number;
  /** 已被标记已退的退房房和已知摘牌的请勿打扰房（两种房型，位不重叠）。 */
  readonly known: number;
  /** 计划里听过淋浴声的房间、做到一半（客人说请稍后再来）的房间。 */
  readonly heard: number;
  readonly paused: number;
  /** 计划里听过淋浴声、做到一半以后几点以后能再来，按 model.rooms 的下标，别的房间是负无穷；一间都没有时为 null。 */
  readonly back: readonly Minute[] | null;
  /** 计划里已经发生的加送毛巾（TOWELS）和冒充者（IMPOSTOR）。 */
  readonly fired: number;
  /** 计划里做完的房间超时的罚时。 */
  readonly late: Minute;
  readonly parent: Node | null;
  /** 从 parent 走到这里的那一步；开始的局面为 null。 */
  readonly step: Step | null;
  /** 排序用的估值：估计的等效下班时间（文件开头第 4 条）。 */
  readonly estimate: number;
}

/** 去之前怎样得知这间房能进：不用（续住房，或者已经标记、已知摘牌）；打一次电话；在它的门位原地等到摘牌。 */
type Learn = 'none' | 'call' | 'door';

/** 计划里的一步（文件开头第 3 条）：可选的补货、休息，然后去这间房的下一趟。 */
interface Step {
  readonly restock: boolean;
  readonly rest: boolean;
  readonly room: ModelRoom;
  readonly learn: Learn;
}

/** 搜索里收尾的局面和它的等效下班时间。 */
interface Ending {
  readonly node: Node;
  readonly score: Minute;
}

function item<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined) throw new Error(`全知：下标 ${index} 越界`);
  return value;
}

/** 还会发生的 type 类事件（events 已经去掉了发生过的）：绑定房间的四种按 room 找，每班至多一个的三种 room 给 null。 */
function pendingOf<T extends ScheduledEvent['type']>(
  events: readonly ScheduledEvent[],
  type: T,
  room: RoomId | null,
): Extract<ScheduledEvent, { type: T }> | undefined {
  return events.find(
    (event): event is Extract<ScheduledEvent, { type: T }> =>
      event.type === type && (room === null || eventKeyOf(event) === `${type}:${room}`),
  );
}

/** 按规矩回应一个弹出的事件（properResponse）：回应的动作和选中的选项花的分钟数。 */
function responseTo(prompt: EventPrompt): Response {
  const action = properResponse([prompt]);
  const option = prompt.options.find((candidate) => action.type === 'respond' && candidate.id === action.option);
  if (option === undefined) throw new Error('全知：按规矩的回应不在弹出的选项里');
  return { action, minutes: option.minutes };
}

/** 从 world 和 state 建模型，以及搜索开始的局面。 */
function buildModel(world: World, state: State): { model: Model; root: Node } {
  const { params } = world;
  if (state.rooms.length !== world.rooms.length) throw new Error('全知：state 和 world 的房间对不上');

  const places: Place[] = [];
  const placeIds = new Map<string, number>();
  const placeKey = (place: Place): string => `${place.floor}:${place.door}`;
  const placeOf = (place: Place): number => {
    const found = placeIds.get(placeKey(place));
    if (found !== undefined) return found;
    places.push({ floor: place.floor, door: place.door });
    placeIds.set(placeKey(place), places.length - 1);
    return places.length - 1;
  };
  const service = placeOf(params.layout.servicePoint);
  const start = placeOf(state.place);
  for (const truth of world.rooms) placeOf(truth.place);

  const floors = [...new Set(places.map((place) => place.floor))];
  const placeFloor = places.map((place) => floors.indexOf(place.floor));
  const placeDoor = places.map((place) => place.door);

  // 还没发生的事件（文件开头第 8 条）：掷好的，去掉已经发生的。每班至多一个的三种，下面再去掉再也不会发生的。
  const fired = new Set(state.fired);
  const unfired = world.events.filter((event) => !fired.has(eventKeyOf(event)));

  const { vipLate, rushLate } = params.penalties;
  let settled = 0;
  let known = 0;
  const rooms: ModelRoom[] = [];
  world.rooms.forEach((truth, index) => {
    const progress = state.rooms[index];
    if (progress === undefined || progress.id !== truth.id) throw new Error('全知：state 和 world 的房间对不上');
    if (progress.doneAt !== null) {
      if (truth.vipDeadline !== null && progress.doneAt > truth.vipDeadline) settled += vipLate;
      if (progress.rushDeadline !== null && progress.doneAt > progress.rushDeadline) settled += rushLate;
      return;
    }
    if (truth.kind === 'dnd' && truth.dndLiftsAt === null) return;
    if (rooms.length >= MAX_ROOMS) throw new Error(`全知：搜索最多支持 ${MAX_ROOMS} 间没做完的房间`);
    const bit = 1 << rooms.length;
    const place = placeOf(truth.place);
    const comeBack = progress.knownAvailableFrom ?? Number.NEGATIVE_INFINITY;
    const linen = truth.kind === 'departure' ? params.rooms.departure.linen : params.rooms.stayover.linen;
    const total = cleanMinutes(truth.kind, truth.mess, params);
    // 和 rules.ts 的条件一样：淋浴声在第一次要开门时；客人回来在打扫到 afterWork 分钟时（还没做到、也不到做完）。
    const returns = pendingOf(unfired, 'guestReturns', truth.id);
    const pauses =
      returns !== undefined &&
      returns.outcome === 'comeBackLater' &&
      returns.afterWork > progress.workDone &&
      returns.afterWork < total;
    const lost = pendingOf(unfired, 'lostProperty', truth.id);
    rooms.push({
      index: rooms.length,
      bit,
      id: truth.id,
      kind: truth.kind,
      place,
      floor: item(placeFloor, place),
      door: item(placeDoor, place),
      minutes: total - progress.workDone,
      linen: progress.workDone > 0 ? 0 : linen,
      enterFrom: truth.kind === 'departure' ? comeBack : Math.max(truth.availableFrom, comeBack),
      infoAt: truth.kind === 'departure' ? truth.availableFrom : truth.kind === 'dnd' ? truth.dndLiftsAt : null,
      vipDeadline: truth.vipDeadline,
      rushDeadline: progress.rushDeadline,
      shower: progress.workDone === 0 && pendingOf(unfired, 'showerNoise', truth.id) !== undefined,
      pause: pauses ? returns.afterWork - progress.workDone : null,
      repair: pendingOf(unfired, 'maintenance', truth.id) === undefined ? 0 : params.events.maintenance.minutes,
      lost: lost === undefined ? null : responseTo(eventPrompt(lost, 0, truth.id, params)),
    });
    if ((truth.kind === 'departure' && progress.flaggedDeparted) || (truth.kind === 'dnd' && progress.dndLiftKnown)) {
      known |= bit;
    }
  });

  const placeCount = places.length;
  const doorRooms = places.map((_, index) => rooms.filter((room) => room.kind === 'dnd' && room.place === index));
  const walk: Minute[] = [];
  const sightings: Sighting[][] = [];
  const stops: Stop[][] = [];
  for (const from of places) {
    for (const to of places) {
      walk.push(walkMinutes(from, to, params));
      const seen: Sighting[] = [];
      const halts: Stop[] = [];
      for (const step of walkPath(from, to, params)) {
        const index = placeIds.get(placeKey(step.place));
        const sight = index !== undefined && item(doorRooms, index).length > 0 ? index : -1;
        if (sight >= 0) seen.push({ place: sight, offset: step.offset });
        if (step.place.door !== 0) halts.push({ offset: step.offset, sight });
      }
      sightings.push(seen);
      stops.push(halts);
    }
  }

  // 每班至多一个的三种事件（文件开头第 8 条），再也不会发生的不放进模型：加送毛巾只在 17:00 以前到的门位上发生，
  // 掷在 17:00 起的不会；冒充者在做完一间房时发生，做完的时刻不晚于 17:00。
  const { hardStop } = params.shift;
  const towelsEvent = pendingOf(unfired, 'extraTowels', null);
  const towels: Towels | null =
    towelsEvent === undefined || towelsEvent.at >= hardStop
      ? null
      : { at: towelsEvent.at, minutes: params.events.extraTowels.minutes, linen: params.events.extraTowels.linen };
  const impostorEvent = pendingOf(unfired, 'impostor', null);
  const someRoom = rooms[0];
  // 回应冒充者的动作和分钟数和做完的是哪间房无关；一间要做的房都没有时也就不会发生。
  const impostor: Impostor | null =
    impostorEvent === undefined || impostorEvent.at > hardStop || someRoom === undefined
      ? null
      : { at: impostorEvent.at, response: responseTo(eventPrompt(impostorEvent, 0, someRoom.id, params)) };
  const rushEvent = pendingOf(unfired, 'rushRequest', null);
  // 催的时刻不晚于开始搜索的时刻、在 17:00 以后的，再也不会催；那间房已经做完的（不在模型里）也不会。
  const rushRoom = rooms.find((room) => room.id === rushEvent?.room);
  const rush: Rush | null =
    rushEvent !== undefined && rushRoom !== undefined && rushEvent.at > state.minute && rushEvent.at < hardStop
      ? { room: rushRoom, at: rushEvent.at, deadline: rushEvent.at + params.events.rushRequest.minutesAllowed }
      : null;

  const visitRooms = rooms.filter((room) => room.shower || room.pause !== null);
  const roomStates = 2 ** rooms.length;
  const cartStates = params.cart.capacity + 1;
  const extraStates = 3 ** visitRooms.length * (towels === null ? 1 : 2) * (impostor === null ? 1 : 2);
  const keyScale =
    roomStates * roomStates * placeCount * cartStates * 2 * extraStates <= Number.MAX_SAFE_INTEGER
      ? { rooms: roomStates, cart: cartStates, extra: extraStates }
      : null;

  const model: Model = {
    params,
    rooms,
    placeCount,
    service,
    placeFloor,
    placeDoor,
    floorCount: floors.length,
    serviceFloor: item(placeFloor, service),
    walk,
    sightings,
    stops,
    doorRooms,
    visitRooms,
    towels,
    impostor,
    rush,
    settled,
    keyScale,
  };
  const root: Node = {
    t: state.minute,
    place: start,
    cart: state.cart,
    rested: state.breakTaken,
    done: 0,
    known,
    heard: 0,
    paused: 0,
    back: null,
    fired: 0,
    late: 0,
    parent: null,
    step: null,
    estimate: 0,
  };
  return { model, root };
}

/**
 * 在模型里照规则推演的游标，从一个局面出发执行一步或收尾。和 rules.ts 逐条对应：哪些动作合法，步行时逐个门位观察
 * （途中可能被叫住加送毛巾），等待和每个动作结束时在所在门位再看一眼，电话按挂断时刻标记，打扫扣布草、算超时，
 * 淋浴声和客人回来，做完时的报修和回应，前台催房；收尾按 score.ts 计分。out 不为 null 时，把对应的引擎动作依次写进去。
 */
class Cursor {
  t = 0;
  place = 0;
  cart = 0;
  rested = false;
  done = 0;
  known = 0;
  heard = 0;
  paused = 0;
  back: readonly Minute[] | null = null;
  fired = 0;
  late = 0;
  private out: Action[] | null = null;
  private readonly model: Model;

  constructor(model: Model) {
    this.model = model;
  }

  reset(node: Node, out: Action[] | null): void {
    this.t = node.t;
    this.place = node.place;
    this.cart = node.cart;
    this.rested = node.rested;
    this.done = node.done;
    this.known = node.known;
    this.heard = node.heard;
    this.paused = node.paused;
    this.back = node.back;
    this.fired = node.fired;
    this.late = node.late;
    this.out = out;
  }

  /**
   * 执行一步（文件开头第 3 条）。不合法、进不去或者做到 17:00 会被截断就返回 false，游标停在半路，调用方丢弃它。
   */
  run(restock: boolean, rest: boolean, room: ModelRoom, learn: Learn): boolean {
    const { params } = this.model;
    const { breakLatest, hardStop } = params.shift;
    if (!this.rested && this.t >= breakLatest && this.t < hardStop) {
      // 14:30 起还没休息：下一个动作只能是休息，补货放在休息以后。
      if (!rest || !this.rest() || (restock && !this.restock())) return false;
    } else if ((restock && !this.restock()) || (rest && !this.rest())) {
      return false;
    }

    // 还要问的事发生的时刻：没标记的退房房是退房时刻，不知道摘牌的请勿打扰房是摘牌时刻；不用问为 null。
    const pending = room.infoAt !== null && (this.known & room.bit) === 0 ? room.infoAt : null;
    // 出发的最早时刻：再早到门口就会被拒或者不合法。下面的等待和电话都不离开这里，它不变。
    const leave = this.enterFromOf(room) - this.walkOf(this.place, room.place);
    if (learn === 'call') {
      // 挂断时刻正好是退房或摘牌的时刻；客人还没出门的，挂断时刻推到出发的时刻，问出来的消息不会更少。
      if (pending === null) return false;
      if (!this.waitUntil(Math.max(pending, leave) - params.callMinutes) || !this.call()) return false;
    } else if (learn === 'door') {
      // 已经站在这间请勿打扰房的门位上：原地等到摘牌，等待结束时就看到了。
      if (pending === null || room.kind !== 'dnd' || this.place !== room.place) return false;
      if (!this.waitUntil(pending)) return false;
    } else if (pending !== null) {
      return false;
    }
    return this.waitUntil(leave) && this.visit(room);
  }

  /**
   * 收尾（文件开头第 3 条）：还没休息先休息；17:00 前收工不合法，就先回服务间补一次货（来得及的话），等到 17:00；
   * 然后收工还车。返回这一班的等效下班时间，算法和 score.ts 相同；做不到时返回 null。
   */
  close(): Minute | null {
    const { params, rooms, service, settled, rush } = this.model;
    const { hardStop, returnCartMinutes } = params.shift;
    if (this.t < hardStop && !this.rested && !this.rest()) return null;
    if (this.t < hardStop && !this.canFinish()) {
      const toService = this.walkOf(this.place, service);
      if (this.place !== service && this.t + toService + params.cart.restockMinutes <= hardStop && !this.restock()) {
        return null;
      }
      if (!this.waitUntil(hardStop)) return null;
    }
    // 收工时刻：自己收工是选择收工的那一刻，强制下班就是 17:00。
    const quit = this.t >= hardStop ? hardStop : this.t;
    this.out?.push({ type: 'finish' });
    this.walkTo(service);
    this.t += returnCartMinutes;
    const { vipLate, rushLate, unfinished } = params.penalties;
    let total = this.t + settled + this.late;
    for (const room of rooms) {
      if ((this.done & room.bit) !== 0) continue;
      if (room.vipDeadline !== null) total += vipLate;
      // 计划里会被催的那间：收工时还没做完，就一定已经被催过（文件开头第 8 条）。
      if (room.rushDeadline !== null || room === rush?.room) total += rushLate;
      // 请勿打扰房按真相算：摘牌时刻不晚于收工时刻才算未完成。
      if (room.kind !== 'dnd' || (room.infoAt !== null && room.infoAt <= quit)) total += unfinished;
    }
    return total;
  }

  /** 到这间房的门口不早于这个时刻才进得去：模型里的限制，和计划里听过淋浴声、做到一半以后的回来时间，取晚的。 */
  enterFromOf(room: ModelRoom): Minute {
    const back = this.back?.[room.index];
    return back === undefined ? room.enterFrom : Math.max(room.enterFrom, back);
  }

  private walkOf(from: number, to: number): Minute {
    return item(this.model.walk, from * this.model.placeCount + to);
  }

  /** 在门位 place 的 at 这一分钟看一眼：已经摘牌的请勿打扰房就此得知。 */
  private see(place: number, at: Minute): void {
    for (const room of item(this.model.doorRooms, place)) {
      if (room.infoAt !== null && room.infoAt <= at) this.known |= room.bit;
    }
  }

  /**
   * 走到 target：途中每到一个门位（含起点和终点），在到达的那一分钟看一眼。加送毛巾还会发生时（文件开头第 8 条），
   * 掷好的时刻以后、17:00 以前到的第一个门位不是 0 的门位上被叫住：看完这一眼停下，车里给布草（不够就给剩下的），
   * 之后的门位和终点的到达时刻都往后挪。
   */
  private walkTo(target: number): void {
    const { placeCount, sightings, stops, towels, params } = this.model;
    const pair = this.place * placeCount + target;
    const depart = this.t;
    let delay = 0;
    if (towels !== null && (this.fired & TOWELS) === 0) {
      for (const stop of item(stops, pair)) {
        const at = depart + stop.offset + delay;
        if (stop.sight >= 0) this.see(stop.sight, at);
        if ((this.fired & TOWELS) === 0 && at >= towels.at && at < params.shift.hardStop) {
          this.fired |= TOWELS;
          delay = towels.minutes;
          this.cart -= Math.min(towels.linen, this.cart);
        }
      }
    } else {
      for (const sighting of item(sightings, pair)) this.see(sighting.place, depart + sighting.offset);
    }
    this.t = depart + this.walkOf(this.place, target) + delay;
    this.place = target;
  }

  /** 一个动作收尾：在所在门位看一眼，再看前台催房。 */
  private endAction(): boolean {
    this.see(this.place, this.t);
    this.settleRush();
    return true;
  }

  /**
   * 前台催房（文件开头第 8 条）：催的时刻到了，那间房还没做完，它就算已标记（rules 在跨过这一刻的动作收尾时标成已退）。
   * 每个动作收尾时调用；晚于催的时刻才做完的时限在 visit 里算。
   */
  private settleRush(): void {
    const { rush } = this.model;
    if (rush !== null && this.t >= rush.at && (this.done & rush.room.bit) === 0) this.known |= rush.room.bit;
  }

  /** 这一刻能做休息以外的动作：17:00 之前，并且已经休息过或者还没到 14:30。 */
  private canAct(): boolean {
    const { hardStop, breakLatest } = this.model.params.shift;
    return this.t < hardStop && (this.rested || this.t < breakLatest);
  }

  /** 原地等到 target：每次最多等 waitStepMinutes，最后一次等剩下的；每次等待开始时都要合法。 */
  private waitUntil(target: Minute): boolean {
    if (target <= this.t) return true;
    const { params } = this.model;
    const { hardStop, breakLatest } = params.shift;
    if (target > hardStop) return false;
    const step = params.waitStepMinutes;
    const lastStart = this.t + step * Math.floor((target - this.t - 1) / step);
    if (!this.rested && lastStart >= breakLatest) return false;
    if (this.out !== null) {
      for (let at = this.t; at < target; at += step) this.out.push({ type: 'wait', minutes: Math.min(step, target - at) });
    }
    this.t = target;
    // 中间每次等待结束时也看一眼，最后一次看到的包含前面的；催房也一样。
    return this.endAction();
  }

  private restock(): boolean {
    const { params, service } = this.model;
    if (!this.canAct() || this.t + this.walkOf(this.place, service) + params.cart.restockMinutes > params.shift.hardStop) {
      return false;
    }
    this.out?.push({ type: 'restock' });
    this.walkTo(service);
    this.t += params.cart.restockMinutes;
    this.cart = params.cart.capacity;
    return this.endAction();
  }

  /** 回服务间休息。还不能休息时，先原地等到走过去正好能休息；14:30 起还没休息则马上去。 */
  private rest(): boolean {
    const { params, service } = this.model;
    const { hardStop, breakEarliest, breakLatest, breakMinutes } = params.shift;
    if (this.rested || this.t >= hardStop) return false;
    const walk = this.walkOf(this.place, service);
    if (this.t < breakLatest && this.t + walk < breakEarliest && !this.waitUntil(breakEarliest - walk)) return false;
    this.out?.push({ type: 'break' });
    this.walkTo(service);
    this.t += breakMinutes;
    this.rested = true;
    return this.endAction();
  }

  /** 打给主管：挂断时刻已经退房的退房房标记已退，已经摘牌的请勿打扰房得知摘牌。 */
  private call(): boolean {
    const { params, rooms } = this.model;
    const hangUp = this.t + params.callMinutes;
    if (!this.canAct() || hangUp > params.shift.hardStop) return false;
    this.out?.push({ type: 'call' });
    for (const room of rooms) {
      if (room.infoAt !== null && room.infoAt <= hangUp) this.known |= room.bit;
    }
    this.t = hangUp;
    return this.endAction();
  }

  /**
   * 去一间房的下一趟（文件开头第 3、8 条）：要已知能进、布草够、到门口时客人已出门；第一次要开门时会听到淋浴声的，
   * 听一声就走；会做到一半的，做到那一分钟停下；不然做完，要在 17:00 前做完，接着报修、回应。
   */
  private visit(room: ModelRoom): boolean {
    if (!this.canAct() || (this.done & room.bit) !== 0) return false;
    if (room.infoAt !== null && (this.known & room.bit) === 0) return false;
    const { params, impostor, rush } = this.model;
    const { hardStop } = params.shift;
    const { showerNoise, guestReturns } = params.events;
    const opened = (this.paused & room.bit) !== 0;
    const linen = opened ? 0 : room.linen;
    const touch = room.shower && (this.heard & room.bit) === 0;
    const pause = opened ? null : room.pause;
    // 合法性按不耽误的到达时刻判断，和 rules 一样用 walkMinutes。
    const arrival = this.t + this.walkOf(this.place, room.place);
    if (arrival + params.knockRefusedMinutes > hardStop || arrival < this.enterFromOf(room) || linen > this.cart) return false;
    // 后面几趟来不及在 17:00 前做完的，这一趟不去：听一声、做一半都不算完成。
    const after = opened ? room.minutes - (room.pause ?? 0) : room.minutes;
    if (touch && arrival + showerNoise.retryAfter + after + (pause === null ? 0 : guestReturns.comeBackAfter) > hardStop) {
      return false;
    }
    if (!touch && pause !== null && arrival + guestReturns.comeBackAfter + after > hardStop) return false;
    this.out?.push({ type: 'service', room: room.id });
    this.walkTo(room.place);
    // 到了门口按耽误以后的时刻判断：来不及敲门、布草不够第一次开门的步不打算（文件开头第 6 条）。
    if (this.t + params.knockRefusedMinutes > hardStop || linen > this.cart) return false;
    if (touch) {
      const at = this.t;
      this.t = at + showerNoise.minutes;
      this.heard |= room.bit;
      this.setBack(room, at + showerNoise.retryAfter);
      return this.endAction();
    }
    this.cart -= linen;
    if (pause !== null) {
      const at = this.t + pause;
      // 17:00 以后客人回来也碰不上，这一趟会被 17:00 截断。
      if (at >= hardStop) return false;
      this.t = at;
      this.paused |= room.bit;
      this.setBack(room, at + guestReturns.comeBackAfter);
      return this.endAction();
    }
    const end = this.t + after;
    if (end > hardStop) return false;
    this.done |= room.bit;
    const { vipLate, rushLate } = params.penalties;
    if (room.vipDeadline !== null && end > room.vipDeadline) this.late += vipLate;
    if (room.rushDeadline !== null && end > room.rushDeadline) this.late += rushLate;
    // 计划里会被催的那间：晚于催的时刻才做完就被催了，时限从催的时刻算（文件开头第 8 条）。
    if (rush !== null && room === rush.room && end > rush.deadline) this.late += rushLate;
    this.t = end + room.repair;
    if (room.lost !== null) this.respond(room.lost);
    if (impostor !== null && (this.fired & IMPOSTOR) === 0 && impostor.at <= end) {
      this.fired |= IMPOSTOR;
      this.respond(impostor.response);
    }
    return this.endAction();
  }

  /** 按规矩回应一个弹出的事件：一个动作，花选中的选项的分钟数。 */
  private respond(response: Response): void {
    this.out?.push(response.action);
    this.t += response.minutes;
  }

  /** 计划里听过淋浴声、做到一半以后，这间房几点以后能再来。局面之间共用数组，改之前先复制一份。 */
  private setBack(room: ModelRoom, at: Minute): void {
    const back =
      this.back === null ? new Array<Minute>(this.model.rooms.length).fill(Number.NEGATIVE_INFINITY) : this.back.slice();
    back[room.index] = at;
    this.back = back;
  }

  /** 17:00 前收工的条件：已休息；没做完的只剩还不知道摘牌的请勿打扰房。 */
  private canFinish(): boolean {
    return (
      this.rested &&
      this.model.rooms.every(
        (room) => (this.done & room.bit) !== 0 || (room.kind === 'dnd' && (this.known & room.bit) === 0),
      )
    );
  }
}

// ---------------------------------------------------------------------------
// 束搜索（文件开头第 4 条）
// ---------------------------------------------------------------------------

/** 搜出计划，再从开始的局面照着走一遍，把每一步展开成引擎动作。 */
function searchPlan(world: World, state: State): OraclePlan {
  const { model, root } = buildModel(world, state);
  const best = beamSearch(model, root);
  const steps: Step[] = [];
  for (let node: Node | null = best.node; node !== null && node.step !== null; node = node.parent) steps.push(node.step);
  steps.reverse();

  const actions: Action[] = [];
  const cursor = new Cursor(model);
  cursor.reset(root, actions);
  for (const step of steps) {
    if (!cursor.run(step.restock, step.rest, step.room, step.learn)) throw new Error('全知：照计划重走时有一步不成立');
  }
  const total = cursor.close();
  if (total !== best.score) throw new Error('全知：照计划重走得到的成绩和搜索时不同');
  return { actions, equivalentFinish: total, source: 'search' };
}

function beamSearch(model: Model, root: Node): Ending {
  const width = model.params.oracle.beamWidth;
  if (!(Number.isInteger(width) && width >= 1)) throw new Error(`全知：束宽 ${width} 要是正整数`);
  const cursor = new Cursor(model);
  const farthest = new Array<number>(model.floorCount).fill(-1);
  let best: Ending | null = null;
  let layer: Node[] = [root];
  while (layer.length > 0) {
    const next = new Map<number | string, Node>();
    for (const node of layer) {
      cursor.reset(node, null);
      const total = cursor.close();
      if (total !== null && (best === null || total < best.score)) best = { node, score: total };
      expand(model, cursor, farthest, node, next);
    }
    layer = [...next.values()].sort((a, b) => a.estimate - b.estimate || a.t - b.t).slice(0, width);
  }
  // 开始的局面总能收尾：先休息，等到 17:00，再还车。
  if (best === null) throw new Error('全知：找不到能收尾的计划');
  return best;
}

/** 从 node 出发试下一步的每一种做法，成立的放进 next（同一个键只留估值小的）。 */
function expand(model: Model, cursor: Cursor, farthest: number[], node: Node, next: Map<number | string, Node>): void {
  const { params, rooms, towels } = model;
  let linenNeeded = 0;
  for (const room of rooms) if ((node.done & room.bit) === 0 && (node.paused & room.bit) === 0) linenNeeded += room.linen;
  // 还会发生的加送毛巾也要从车里拿布草。
  if (towels !== null && (node.fired & TOWELS) === 0) linenNeeded += towels.linen;
  // 车里的布草够做完剩下的房间时，补货没有用。
  const canRestock = node.cart < params.cart.capacity && linenNeeded > node.cart;
  for (const room of rooms) {
    if ((node.done & room.bit) !== 0) continue;
    const needsInfo = room.infoAt !== null && (node.known & room.bit) === 0;
    for (const [restock, rest] of PRE_STEPS) {
      if ((restock && !canRestock) || (rest && node.rested)) continue;
      tryStep(model, cursor, farthest, node, next, { restock, rest, room, learn: needsInfo ? 'call' : 'none' });
      // 在门口等摘牌只在已经站在它的门位上时成立，补货、休息都会离开门位。
      if (needsInfo && room.kind === 'dnd' && !restock && !rest) {
        tryStep(model, cursor, farthest, node, next, { restock, rest, room, learn: 'door' });
      }
    }
  }
}

/** 去一间房之前可选的补货和休息：都不做、只补货、只休息、两样都做。 */
const PRE_STEPS: readonly (readonly [boolean, boolean])[] = [
  [false, false],
  [true, false],
  [false, true],
  [true, true],
];

function tryStep(
  model: Model,
  cursor: Cursor,
  farthest: number[],
  parent: Node,
  next: Map<number | string, Node>,
  step: Step,
): void {
  cursor.reset(parent, null);
  if (!cursor.run(step.restock, step.rest, step.room, step.learn)) return;
  const key = keyOf(model, cursor);
  const seen = next.get(key);
  // 同一个键、回来的时刻也一样：时刻和罚时都不比已有的少，估值也就不会更小，不用再算。
  if (seen !== undefined && cursor.t >= seen.t && cursor.late >= seen.late && sameBack(cursor.back, seen.back)) return;
  const value = estimate(model, cursor, farthest);
  if (seen !== undefined && (value > seen.estimate || (value === seen.estimate && cursor.t >= seen.t))) return;
  next.set(key, {
    t: cursor.t,
    place: cursor.place,
    cart: cursor.cart,
    rested: cursor.rested,
    done: cursor.done,
    known: cursor.known,
    heard: cursor.heard,
    paused: cursor.paused,
    back: cursor.back,
    fired: cursor.fired,
    late: cursor.late,
    parent,
    step,
    estimate: value,
  });
}

/** 两个局面里几点以后能再来是不是一样。 */
function sameBack(a: readonly Minute[] | null, b: readonly Minute[] | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return a.every((value, index) => value === b[index]);
}

/**
 * 去重的键：做完的房间、已知的标记和摘牌、位置、布草、是否休息过，再加上要去不止一趟的房间各走到第几趟、
 * 还会发生的加送毛巾和冒充者发生过没有（没有这些事件时这一项恒为 0，键和以前一样）。
 */
function keyOf(model: Model, cursor: Cursor): number | string {
  const rested = cursor.rested ? 1 : 0;
  let extra = 0;
  for (const room of model.visitRooms) {
    extra = extra * 3 + ((cursor.paused & room.bit) !== 0 ? 2 : (cursor.heard & room.bit) !== 0 ? 1 : 0);
  }
  if (model.towels !== null) extra = extra * 2 + ((cursor.fired & TOWELS) !== 0 ? 1 : 0);
  if (model.impostor !== null) extra = extra * 2 + ((cursor.fired & IMPOSTOR) !== 0 ? 1 : 0);
  const scale = model.keyScale;
  if (scale === null) return `${cursor.done}:${cursor.known}:${cursor.place}:${cursor.cart}:${rested}:${extra}`;
  const base = (((cursor.done * scale.rooms + cursor.known) * model.placeCount + cursor.place) * scale.cart + cursor.cart) * 2 + rested;
  return base * scale.extra + extra;
}

/**
 * 估值：估计的等效下班时间（文件开头第 4 条），只用来给同一层的局面排序。时刻和罚时越多，估值不会越小。
 * farthest 是按楼层记最远门位的草稿数组，每次重填。
 */
function estimate(model: Model, cursor: Cursor, farthest: number[]): number {
  const { params, rooms, placeCount, walk, towels, impostor, rush } = model;
  const { shift, penalties, events } = params;
  farthest.fill(-1);
  let work = 0;
  let linen = 0;
  let count = 0;
  let needCall = false;
  // 每间房最早能做完的时刻里最晚的那个：整班不会早于它结束。
  let lastEnd = cursor.t;
  let penalty = model.settled + cursor.late;
  const from = cursor.place * placeCount;
  for (const room of rooms) {
    if ((cursor.done & room.bit) !== 0) continue;
    count++;
    const opened = (cursor.paused & room.bit) !== 0;
    const touch = room.shower && (cursor.heard & room.bit) === 0;
    const pauses = room.pause !== null && !opened;
    // 剩下要打扫的分钟数，做完时报修、回应失物的分钟数。
    const left = opened ? room.minutes - (room.pause ?? 0) : room.minutes;
    const tail = room.repair + (room.lost?.minutes ?? 0);
    work += left + tail + (touch ? events.showerNoise.minutes : 0);
    linen += opened ? 0 : room.linen;
    if (room.door > item(farthest, room.floor)) farthest[room.floor] = room.door;
    const distance = item(walk, from + room.place);
    let arrive = cursor.t + distance;
    if (room.infoAt !== null && (cursor.known & room.bit) === 0) {
      needCall = true;
      arrive = Math.max(cursor.t + params.callMinutes, room.infoAt) + distance;
      if (room.kind === 'dnd' && cursor.place === room.place) arrive = Math.min(arrive, Math.max(cursor.t, room.infoAt));
      // 会被催的那间：到了催的时刻不用打电话也能去。
      if (room === rush?.room) arrive = Math.min(arrive, Math.max(cursor.t, rush.at) + distance);
    }
    // 几趟之间要隔开的分钟：听淋浴声以后、做到一半以后，过这么久才能再来。
    const gaps = (touch ? events.showerNoise.retryAfter : 0) + (pauses ? events.guestReturns.comeBackAfter : 0);
    const end = Math.max(arrive, cursor.enterFromOf(room)) + gaps + left;
    if (end + tail > lastEnd) lastEnd = end + tail;
    if (room.vipDeadline !== null && end > room.vipDeadline) penalty += penalties.vipLate;
    if (room.rushDeadline !== null && end > room.rushDeadline) penalty += penalties.rushLate;
    if (room === rush?.room && end > rush.deadline) penalty += penalties.rushLate;
  }
  // 还会发生的加送毛巾、冒充者花的分钟数，加送毛巾要的布草。
  if (towels !== null && (cursor.fired & TOWELS) === 0) {
    work += towels.minutes;
    linen += towels.linen;
  }
  if (impostor !== null && (cursor.fired & IMPOSTOR) === 0) work += impostor.response.minutes;
  const restocks = linen > cursor.cart ? Math.ceil((linen - cursor.cart) / params.cart.capacity) : 0;
  const busy =
    cursor.t +
    work +
    (needCall ? params.callMinutes : 0) +
    restocks * params.cart.restockMinutes +
    (cursor.rested ? 0 : shift.breakMinutes) +
    walkBound(model, cursor.place, farthest);
  const restEnd = cursor.rested ? Number.NEGATIVE_INFINITY : shift.breakEarliest + shift.breakMinutes;
  const workEnd = Math.max(busy, lastEnd, restEnd);
  if (count > 0 && workEnd > shift.hardStop) {
    // 17:00 前做不完：按每间的平均分钟数估出做不完的间数，每间算未完成。
    const missed = Math.ceil((workEnd - shift.hardStop) / (work / count));
    return shift.hardStop + shift.returnCartMinutes + penalty + missed * penalties.unfinished;
  }
  return workEnd + shift.returnCartMinutes + penalty;
}

/**
 * 从 place 出发走遍剩下的房间、最后回到服务间，至少要走多少分钟（不管时间窗，是下界）。
 * 每一层要走到最远的那个门位再回到电梯厅（出发的那一层从当前门位算），每进一次别的楼层乘一趟电梯，
 * 最后要回到服务间那一层。farthest[f] 是第 f 层剩下的房间里最远的门位，没有剩下的房间为 -1。
 */
function walkBound(model: Model, place: number, farthest: readonly number[]): Minute {
  const { walkMinutesPerDoor, liftMinutes } = model.params.layout;
  const hereFloor = item(model.placeFloor, place);
  const hereDoor = item(model.placeDoor, place);
  let doors = 0;
  let rides = 0;
  for (let floor = 0; floor < model.floorCount; floor++) {
    const far = item(farthest, floor);
    if (far < 0) continue;
    if (floor === hereFloor) {
      doors += Math.max(far, hereDoor) + Math.max(0, far - hereDoor);
    } else {
      doors += 2 * far;
      rides++;
    }
  }
  if (item(farthest, hereFloor) < 0) doors += hereDoor;
  if (hereFloor === model.serviceFloor) {
    if (rides > 0) rides++;
  } else if (item(farthest, model.serviceFloor) < 0) {
    rides++;
  }
  return doors * walkMinutesPerDoor + rides * liftMinutes;
}
