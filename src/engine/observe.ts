/**
 * observe：把 (world, state) 投影成 View，也就是玩家和只看 View 的策略（新手、老手）能看到的全部。
 *
 * 1. View 是什么。任务单上的公开信息（房号、位置、房型、线索、延迟退房、贵宾时限），玩家自己的状态
 *    （时刻、位置、布草、是否休息过、违规、班次怎么结束的），每间房已经得知的进度（催房时限、完成时刻、
 *    已做的分钟数、已退标记、回来时间、是否得知摘牌，开过门的还有脏乱档位和房间描述），以及完整的日志。
 *    隐藏的退房时刻、出门时刻和摘牌时刻（availableFrom、dndLiftsAt）不以任何形式出现。
 *
 * 2. 白名单。按 types.ts 里 View 和 RoomView 的字段顺序逐个字段构造，不展开 world、state 或其中的对象，
 *    没列出的字段就不会漏进来：没有 seed、params、events、tier。字段顺序就是 JSON 的键顺序，不要调换
 *    （测试连键的顺序一起比）。日志条目由 rules 构造，键的顺序同样固定
 *    （动作按类型重建），所以内容相同的 View 序列化的结果相同。View 里只放普通对象和数组。
 *
 * 3. 揭晓口径。开过门（messRevealed）的房间显示脏乱档位和房间描述的编号，包括被 17:00 截断的房间；
 *    没开过门的房间（包括敲门被拒的）两者都是 null。摘牌只显示玩家是否已经得知（dndLiftKnown）。
 *
 * 4. 不共用对象。每次调用都新建 View、rooms 数组和每个 RoomView；View 的 place 和每个 RoomView 的 place
 *    各复制一份，不引用 world.rooms 和 params 里的任何对象。日志数组、待回应事件的数组和已发生事件的标识数组
 *    各复制一份（view.log !== state.log），日志条目和待回应的事件和 State 共用同一批对象。日志条目和待回应的事件
 *    本身也不引用 world 和 params 的对象（rules 写它们时位置是复制的，动作按类型重建，选项每次新建），
 *    所以从 View 走不到 World 里的任何对象。
 *
 * 5. 事件。State 里关于事件的两项都是玩家已经知道的：待回应的事件只含弹出时已经揭晓的内容，已发生事件的标识是
 *    类型加房号（types.ts 的 EventKey），不是事件表的下标。所以两项原样进 View（各复制一份数组），掷好的事件表
 *    （world.events）不进。
 *
 * 6. 班次结束后照样隐藏。没开过门的房间，班次结束后也看不到脏乱和描述。结算页、回放和分享卡片读 World、
 *    score 和各参与者的 State；回放里"当时知道什么"，就是对那一步的状态再调一次 observe。
 *
 * 7. 纯函数。不修改 world、state，没有随机数，不读系统时间；同样的输入给出相同的输出。
 *    不导入 rules.ts（按 View 判定合法动作的 legalActionsForView 和非法动作原因的 illegalReasonForView 在 rules.ts 里）。
 *
 * 8. stateOfView 是 observe 的反面。State 的字段都是玩家知道的，View 里都有：开过门（messRevealed）就是脏乱档位不为
 *    null，得知摘牌（dndLiftKnown）就是 dndLifted，其余同名。所以对任意可达的状态，
 *    stateOfView(observe(world, state), world.params) 等于 state，键的顺序也相同。老手推演的数字模型（rollout.ts）
 *    不用它，核对那个模型的测试用：从 View 还原 State，再用 apply 一步步走完来比。
 */

import { allRooms } from './layout';
import type { RoomProgress, RoomTruth, RoomView, State, View, World } from './types';

/**
 * 玩家在 state 这一刻能看到的全部，构造规则见文件开头。
 * state 和 world 的房间对不上（数量不同，或同一下标上的房号不同）时抛错。
 */
export function observe(world: World, state: State): View {
  const pairs = pairRooms(world, state);
  // 键的顺序就是 types.ts 里 View 的字段顺序。
  return {
    minute: state.minute,
    place: { floor: state.place.floor, door: state.place.door },
    cart: state.cart,
    breakTaken: state.breakTaken,
    rooms: pairs.map(
      // 键的顺序就是 types.ts 里 RoomView 的字段顺序。
      ({ truth, progress }): RoomView => ({
        id: truth.id,
        place: { floor: truth.place.floor, door: truth.place.door },
        kind: truth.kind,
        clue: truth.clue,
        lateCheckout: truth.lateCheckout,
        vipDeadline: truth.vipDeadline,
        rushDeadline: progress.rushDeadline,
        doneAt: progress.doneAt,
        workDone: progress.workDone,
        flaggedDeparted: progress.flaggedDeparted,
        knownAvailableFrom: progress.knownAvailableFrom,
        mess: progress.messRevealed ? truth.mess : null,
        dndLifted: progress.dndLiftKnown,
        descriptionId: progress.messRevealed ? truth.descriptionId : null,
      }),
    ),
    prompts: state.prompts.slice(),
    fired: state.fired.slice(),
    violation: state.violation,
    ended: state.ended,
    log: state.log.slice(),
  };
}

/**
 * observe 的反面：从 View 还原 State（见文件开头第 8 条）。View 的房间和 params 的楼层（allRooms 的房号和顺序）对不上时抛错，
 * 和 legalActionsForView 一样。不修改 view，深度冻结的 View 也能用；新建 State、rooms 数组、每个 RoomProgress 和 place，
 * 日志、待回应事件和已发生事件的数组各复制一份，日志条目和待回应的事件和 View 共用同一批对象。
 */
export function stateOfView(view: View, params: World['params']): State {
  const ids = allRooms(params);
  if (view.rooms.length !== ids.length || view.rooms.some((room, index) => room.id !== ids[index])) {
    throw new Error('stateOfView: View 的房间和 params 的楼层对不上');
  }
  // 键的顺序就是 types.ts 里 State 和 RoomProgress 的字段顺序，也就是 rules.ts 的 initial 写的顺序。
  return {
    minute: view.minute,
    place: { floor: view.place.floor, door: view.place.door },
    cart: view.cart,
    breakTaken: view.breakTaken,
    rooms: view.rooms.map(
      (room): RoomProgress => ({
        id: room.id,
        doneAt: room.doneAt,
        workDone: room.workDone,
        flaggedDeparted: room.flaggedDeparted,
        knownAvailableFrom: room.knownAvailableFrom,
        messRevealed: room.mess !== null,
        dndLiftKnown: room.dndLifted,
        rushDeadline: room.rushDeadline,
      }),
    ),
    prompts: view.prompts.slice(),
    fired: view.fired.slice(),
    violation: view.violation,
    ended: view.ended,
    log: view.log.slice(),
  };
}

/** 一间房的真相和进度，同一下标上的两项。 */
interface RoomPair {
  truth: RoomTruth;
  progress: RoomProgress;
}

/** 按 world.rooms 的顺序把真相和进度配成对。数量不同，或同一下标上的房号不同，就抛错。 */
function pairRooms(world: World, state: State): RoomPair[] {
  const mismatch = 'observe: state 和 world 的房间对不上';
  if (state.rooms.length !== world.rooms.length) throw new Error(mismatch);
  return world.rooms.map((truth, index): RoomPair => {
    const progress = state.rooms[index];
    if (progress === undefined || progress.id !== truth.id) throw new Error(mismatch);
    return { truth, progress };
  });
}
