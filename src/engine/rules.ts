/**
 * 班次规则：初始状态、合法动作和动作的结算。规则的出处是 docs/DESIGN.md。
 *
 * 1. 纯函数。没有随机数，不读系统时间，所有数值从 world.params 读（legalActionsForView 从传入的 params 读）。
 *    apply 不修改传入的 world、state、action。返回的新 State 复制 rooms 数组，只替换有变化的房间；
 *    log 用新数组追加一条；不用深拷贝。相邻两个 State 可以共享没变的部分，但不与 params 共享对象
 *    （例如 place 从 servicePoint 复制一份）。State 里只放普通对象和数组。
 *
 * 2. 合法性只读玩家已知的信息，只写一份。knownStateOf 把 (world, state) 投影成 KnownState，
 *    里面没有 availableFrom、mess、dndLiftsAt、descriptionId、world.events、world.seed。
 *    illegalReason(known, action, params) 是唯一的判定函数：合法返回 null，非法返回带编号的原因（IllegalReason，
 *    见 types.ts），原因的数据只取自 KnownState、params 和提交的动作。
 *    legalActions 用它过滤 candidateActions 列出的候选；apply 只用它校验提交的这一个动作，不生成整张列表，
 *    非法时用 formatIllegalReason 把原因写成中文报错抛出。
 *    按 View 判定时（legalActionsForView 和 illegalReasonForView，给只看 View 的策略和界面用），knownStateOfView
 *    把 View 投影到同一个结构，复用同一份候选和同一个判定函数，所以 legalActionsForView(observe(world, state), world.params)
 *    与 legalActions(world, state) 相同，顺序也相同；illegalReasonForView(observe(world, state), world.params, action)
 *    为 null 当且仅当 apply 接受 action，不为 null 时 apply 的报错就是它写成的中文。
 *    判定函数读不到隐藏信息，所以在只差隐藏信息的两个世界里，同一个非法动作的原因（编号和数据）和报错文字完全相同。
 *
 * 3. 动作按时间线推进。Timeline 是一个动作执行中的草稿：walkTo 沿 layout.walkPath 逐个门位步行
 *    （含乘电梯），每到一个门位（包括起点和终点），在到达的那一分钟做一次门位观察；然后是动作本身
 *    （doService、doRestock 等）；closeAction 在结束的那一分钟对所在门位再观察一次，写出新的 State。
 *    门位观察只揭晓请勿打扰房已摘牌，不揭晓别的隐藏信息。17:00 截断用同一条时间线，事件也在时间线上发生（第 5 条）。
 *
 * 4. 每次 apply 恰好追加一条日志，引擎从不自动追加记录。日志里的动作是按类型重建的副本（copyAction）：
 *    只留这个类型的字段，键的顺序固定，提交时多带的键不进日志。
 *
 * 5. 事件（docs/DESIGN.md 的"事件"）。掷好的事件在 world.events 里，按标识找（eventKeyOf：绑定房间的四种是类型加房号，
 *    每班至多一个的三种只有类型）；发生过的标识记在 State.fired，所以每个事件至多发生一次。都发生在时间线上：
 *    - 步行途中每到一个有房间的门位，先做门位观察，再看加送毛巾（到达的时刻不早于掷好的时刻、早于 17:00）：花几分钟、
 *      给布草（车里不够就给剩下的），这以后的门位到达时刻都往后挪这么多。
 *    - 打扫到了门口：这一步里加送过毛巾，可能已经来不及在 17:00 前敲一次门，或者布草不够第一次开门要扣的份数，
 *      就不敲门、不进门，在门口结束（turnedBack）。然后照旧敲门。敲门这一关过了、第一次要开门时听到淋浴声，
 *      就不开门、不扣布草、不揭晓脏乱，在门口结束。
 *    - 打扫中途：客人在这间房累计做到第 afterWork 分钟时回来（17:00 以前），说请继续就接着做，说请稍后再来就停在那一刻。
 *    - 做完一间房：先报修（维修），再弹出失物、冒充者，排进 State.prompts 等回应。
 *    - 动作的收尾：前台催房掷好的时刻落在这一步里（晚于开始、不晚于结束），那间房到那一刻还没做完，就加时限、标成已退。
 *      打电话的这一步在挂断以前先看催房：到点就生效，催的那间算前台先说的，挂断时电话不再把它当新消息报。
 *    要回应的事件只在一步动作结束的那一刻弹出，所以没有哪个动作被回应打断。回应（respond）是一个动作，回应排在第一个的。
 *    这一步发生的事件按时刻先后（同一分钟按 EVENT_ORDER）记进日志的 events，和 State.fired 一一对应。
 *    17:00 以后不再发生事件；恰好 17:00 做完的照常有做完时的事件；事件花的时间不被 17:00 截断。
 *    合法性判定读不到 world.events，没发生的事件影响不到哪个动作合不合法。
 */

import { toClock } from './clock';
import { allRooms, walkMinutes, walkPath } from './layout';
import type { Params } from './params';
import type {
  Action,
  EventKey,
  EventPrompt,
  EventRecord,
  IllegalReason,
  LogEntry,
  MessLevel,
  Minute,
  Outcome,
  Place,
  RoomId,
  RoomKind,
  RoomProgress,
  RoomTruth,
  ScheduledEvent,
  ShiftEnd,
  State,
  View,
  World,
} from './types';

/** 判断打扫分钟是不是整数时容许的浮点误差。这不是玩法数值，所以不放 params。 */
const INTEGER_TOLERANCE = 1e-9;

// ---------------------------------------------------------------------------
// 对外的函数
// ---------------------------------------------------------------------------

/**
 * 开工时的状态：08:30，人和满载的布草车在服务间，所有房间都没有进度。
 * 开工前已退房的退房房也不预先标记，要打电话才知道。房间按 world.rooms 的顺序排列。
 */
export function initial(world: World): State {
  const { params } = world;
  return {
    // 开工是第 0 分钟（08:30）。
    minute: 0,
    place: copyPlace(params.layout.servicePoint),
    cart: params.cart.capacity,
    breakTaken: false,
    rooms: world.rooms.map(
      (truth): RoomProgress => ({
        id: truth.id,
        doneAt: null,
        workDone: 0,
        flaggedDeparted: false,
        knownAvailableFrom: null,
        messRevealed: false,
        dndLiftKnown: false,
        rushDeadline: null,
      }),
    ),
    prompts: [],
    fired: [],
    violation: false,
    ended: null,
    log: [],
  };
}

/**
 * 当前状态下全部合法的动作，顺序固定：service 按 world.rooms 的顺序在前，
 * 然后依次是 restock、call、break、wait、finish 中合法的那些。wait 只列一个，分钟数取上限。
 * 班次结束后返回空数组。只读玩家已知的信息。
 */
export function legalActions(world: World, state: State): Action[] {
  const { params } = world;
  const known = knownStateOf(world, state);
  return candidateActions(known, params).filter((action) => illegalReason(known, action, params) === null);
}

/**
 * 按 View 判定的合法动作，给只看 View 的策略（新手、老手）用。和 legalActions 共用同一份判定：
 * 把 View 投影成 KnownState，再用 candidateActions 列候选、illegalReason 过滤，写法和 legalActions 一样。
 * 所以对任意状态，legalActionsForView(observe(world, state), world.params) 与 legalActions(world, state) 相同，顺序也相同。
 * View 的房间和 allRooms(params) 的房号、顺序对不上时抛错。不修改 view，深度冻结的 View 也能用。
 */
export function legalActionsForView(view: View, params: Params): Action[] {
  const known = knownStateOfView(view, params);
  return candidateActions(known, params).filter((action) => illegalReason(known, action, params) === null);
}

/**
 * 按 View 判定一个动作，给界面和只看 View 的策略用：合法返回 null，非法返回原因（编号加数据，只含玩家已知的信息）。
 * 界面按编号从语言包取文案，数据填进去。和 legalActions、apply 共用同一个判定：把 View 投影成 KnownState，交给 illegalReason。
 * 所以对任意状态和动作，illegalReasonForView(observe(world, state), world.params, action) 为 null 当且仅当 apply 接受这个动作，
 * 不为 null 时 apply 的报错就是这个原因写成的中文。等待按提交的分钟数判定，1 到上限之间的整数都合法。
 * View 的房间和 allRooms(params) 的房号、顺序对不上时抛错。不修改 view 和 action，深度冻结的也能用；每次返回新建的对象。
 */
export function illegalReasonForView(view: View, params: Params, action: Action): IllegalReason | null {
  return illegalReason(knownStateOfView(view, params), action, params);
}

/**
 * 执行一个动作，返回新的状态，并在日志里追加恰好一条记录。
 * 先校验这一个动作的合法性，非法就抛 Error，消息是原因写成的中文（formatIllegalReason，只写玩家已知的信息）。
 */
export function apply(world: World, state: State, action: Action): State {
  const reason = illegalReason(knownStateOf(world, state), action, world.params);
  if (reason !== null) throw new Error(formatIllegalReason(reason));

  const timeline = startTimeline(world, state);
  const outcome = runAction(timeline, action);
  return closeAction(timeline, state, action, outcome);
}

/**
 * 打扫一间房的总分钟数：基础时间（请勿打扰房用续住房的）乘脏乱系数。结果不是整数就抛错。
 * 先用 Math.round 吸收浮点误差（例如 45 乘 1.4 在浮点里不是正好 63），离整数超过 1e-9 才算不是整数。
 */
export function cleanMinutes(kind: RoomKind, mess: MessLevel, params: Params): Minute {
  const base = roomSpec(kind, params).baseMinutes;
  const multiplier = params.messMultiplier[mess];
  const exact = base * multiplier;
  const minutes = Math.round(exact);
  // 写成"不满足 <="，这样 NaN 和 Infinity 也会报错。
  if (!(Math.abs(exact - minutes) <= INTEGER_TOLERANCE)) {
    throw new Error(`cleanMinutes: ${kind} 的基础时间 ${base} 乘 ${mess} 的系数 ${multiplier} 得 ${exact}，不是整数分钟`);
  }
  return minutes;
}

// ---------------------------------------------------------------------------
// 合法性：只读玩家已知的信息，只写一份
// ---------------------------------------------------------------------------

/** 判定合法性时能看到的一间房：任务单上的公开字段，加上进度里玩家已知的字段。 */
type KnownRoom = Pick<RoomTruth, 'id' | 'place' | 'kind' | 'clue' | 'lateCheckout' | 'vipDeadline'> &
  Pick<
    RoomProgress,
    'doneAt' | 'workDone' | 'flaggedDeparted' | 'knownAvailableFrom' | 'dndLiftKnown' | 'messRevealed' | 'rushDeadline'
  >;

/**
 * 判定合法性时能看到的全部：(world, state) 只保留玩家已知字段的投影。
 * 没有 availableFrom、mess、dndLiftsAt、descriptionId、world.events、world.seed，判定函数想读也读不到。
 * 按 View 判定时，knownStateOfView 把 View 投影成同一个结构，复用同一个判定函数。
 */
interface KnownState extends Pick<State, 'minute' | 'place' | 'cart' | 'breakTaken' | 'ended'> {
  /** 待回应事件的选项编号，按原来的顺序；没有待回应的事件时为 null。只取编号，不带事件本身。 */
  pendingOptions: string[] | null;
  /** 按 world.rooms 的顺序。从 View 投影时按 View 的顺序，也就是同一个顺序。 */
  rooms: KnownRoom[];
}

/** 把 (world, state) 投影成 KnownState。逐个字段复制，不把隐藏字段带进来。开销是 O(房间数)。 */
function knownStateOf(world: World, state: State): KnownState {
  if (state.rooms.length !== world.rooms.length) {
    throw new Error('rules: state 和 world 的房间对不上');
  }
  return {
    minute: state.minute,
    place: state.place,
    cart: state.cart,
    breakTaken: state.breakTaken,
    ended: state.ended,
    pendingOptions: pendingOptionsOf(state.prompts),
    rooms: world.rooms.map((truth, index): KnownRoom => {
      const progress = state.rooms[index];
      if (progress === undefined || progress.id !== truth.id) {
        throw new Error('rules: state 和 world 的房间对不上');
      }
      return {
        id: truth.id,
        place: truth.place,
        kind: truth.kind,
        clue: truth.clue,
        lateCheckout: truth.lateCheckout,
        vipDeadline: truth.vipDeadline,
        doneAt: progress.doneAt,
        workDone: progress.workDone,
        flaggedDeparted: progress.flaggedDeparted,
        knownAvailableFrom: progress.knownAvailableFrom,
        dndLiftKnown: progress.dndLiftKnown,
        messRevealed: progress.messRevealed,
        rushDeadline: progress.rushDeadline,
      };
    }),
  };
}

/**
 * 把 View 投影成 KnownState，按 View 判定合法性时用。逐个字段复制，不修改 view，深度冻结的 View 也能用。
 * View 的房间要和 allRooms(params) 的房号逐个相同（数量和顺序都相同），否则抛错。
 * View 里没有 messRevealed，用 mess 是否已经揭晓（不是 null）代替，不读档位。开销是 O(房间数)。
 */
function knownStateOfView(view: View, params: Params): KnownState {
  const ids = allRooms(params);
  if (view.rooms.length !== ids.length || view.rooms.some((room, index) => room.id !== ids[index])) {
    throw new Error('rules: View 的房间和 params 的楼层对不上');
  }
  return {
    minute: view.minute,
    place: view.place,
    cart: view.cart,
    breakTaken: view.breakTaken,
    ended: view.ended,
    pendingOptions: pendingOptionsOf(view.prompts),
    rooms: view.rooms.map(
      (room): KnownRoom => ({
        id: room.id,
        place: room.place,
        kind: room.kind,
        clue: room.clue,
        lateCheckout: room.lateCheckout,
        vipDeadline: room.vipDeadline,
        doneAt: room.doneAt,
        workDone: room.workDone,
        flaggedDeparted: room.flaggedDeparted,
        knownAvailableFrom: room.knownAvailableFrom,
        dndLiftKnown: room.dndLifted,
        messRevealed: room.mess !== null,
        rushDeadline: room.rushDeadline,
      }),
    ),
  };
}

/** 待回应的第一个事件的选项编号，按原来的顺序；没有待回应的事件时为 null。State 和 View 的待回应事件是同一个类型。 */
function pendingOptionsOf(prompts: readonly EventPrompt[]): string[] | null {
  const [head] = prompts;
  return head === undefined ? null : head.options.map((option) => option.id);
}

/**
 * legalActions 和 legalActionsForView 的候选，顺序就是列表的顺序：有待回应的事件时是它的各个选项；
 * 否则是按 world.rooms 顺序的 service，然后是 restock、call、break、wait、finish。
 * wait 只列一个，分钟数取这一刻的上限。候选合不合法由 illegalReason 决定。
 */
function candidateActions(known: KnownState, params: Params): Action[] {
  if (known.pendingOptions !== null) {
    return known.pendingOptions.map((option): Action => ({ type: 'respond', option }));
  }
  return [
    ...known.rooms.map((room): Action => ({ type: 'service', room: room.id })),
    { type: 'restock' },
    { type: 'call' },
    { type: 'break' },
    { type: 'wait', minutes: waitLimit(known, params) },
    { type: 'finish' },
  ];
}

/**
 * 唯一的合法性判定。合法返回 null，非法返回带编号的原因（IllegalReason），数据只取自 known、params 和提交的动作，
 * 都是玩家已知的信息。先按优先级处理特殊情况：班次结束、待回应的事件、17:00 之后、强制休息；其余按各动作自己的条件。
 * 每次返回新建的对象。
 */
function illegalReason(known: KnownState, action: Action, params: Params): IllegalReason | null {
  const { hardStop, breakEarliest, breakLatest } = params.shift;

  // 1. 班次已经结束：没有合法动作。
  if (known.ended !== null) return { code: 'ended' };

  // 2. 有待回应的事件：只能回应排在第一个的。
  if (known.pendingOptions !== null) {
    if (action.type !== 'respond') return { code: 'mustRespond' };
    return known.pendingOptions.includes(action.option) ? null : { code: 'noSuchOption', option: action.option };
  }

  // 3. 到了 17:00：只能还车，不要求房间做完，也不要求已休息。
  if (known.minute >= hardStop) {
    return action.type === 'finish' ? null : { code: 'afterHardStop', hardStop };
  }

  // 4. 还没休息且到了 14:30（整点也算）：只能休息。此时到达服务间的时刻必然不早于 breakEarliest，不再检查下界。
  if (!known.breakTaken && known.minute >= breakLatest) {
    return action.type === 'break' ? null : { code: 'mustBreak', breakLatest };
  }

  // 5. 正常情况。
  switch (action.type) {
    case 'service':
      return serviceIllegalReason(known, action.room, params);
    case 'restock': {
      const end = known.minute + walkMinutes(known.place, params.layout.servicePoint, params) + params.cart.restockMinutes;
      return end <= hardStop ? null : { code: 'restockTooLate', hardStop };
    }
    case 'call':
      return known.minute + params.callMinutes <= hardStop ? null : { code: 'callTooLate', hardStop };
    case 'break': {
      if (known.breakTaken) return { code: 'breakAlreadyTaken' };
      // 休息的开始时刻是到达服务间的时刻；没有上界条件。
      const arrival = known.minute + walkMinutes(known.place, params.layout.servicePoint, params);
      return arrival >= breakEarliest ? null : { code: 'breakTooEarly', breakEarliest, arrival };
    }
    case 'wait': {
      const limit = waitLimit(known, params);
      const { minutes } = action;
      return Number.isInteger(minutes) && minutes >= 1 && minutes <= limit ? null : { code: 'badWait', limit };
    }
    case 'finish':
      return finishIllegalReason(known);
    case 'respond':
      return { code: 'noPrompt' };
    default:
      return unknownActionReason(action);
  }
}

/** 打扫一间房的条件（正常情况）。按到达门口的时刻判断，所以可以提前出发。 */
function serviceIllegalReason(known: KnownState, roomId: RoomId, params: Params): IllegalReason | null {
  const room = known.rooms.find((candidate) => candidate.id === roomId);
  if (room === undefined) return { code: 'noSuchRoom', room: roomId };
  if (room.doneAt !== null) return { code: 'roomDone', room: roomId };
  if (room.kind === 'departure' && !room.flaggedDeparted) return { code: 'notFlagged', room: roomId };
  if (room.kind === 'dnd' && !room.dndLiftKnown) return { code: 'dndNotLifted', room: roomId };

  const { hardStop } = params.shift;
  const arrival = known.minute + walkMinutes(known.place, room.place, params);
  // 到门口时要来得及敲一次门。
  if (arrival + params.knockRefusedMinutes > hardStop) return { code: 'cannotReachInTime', room: roomId, hardStop };
  if (room.knownAvailableFrom !== null && arrival < room.knownAvailableFrom) {
    return { code: 'comeBackLater', room: roomId, comeBackAt: room.knownAvailableFrom, arrival };
  }
  // 续做（workDone 大于 0）在第一次开门时已经扣过布草，不再检查。
  const { linen } = roomSpec(room.kind, params);
  if (room.workDone === 0 && known.cart < linen) {
    return { code: 'linenShort', room: roomId, needed: linen, cart: known.cart };
  }
  return null;
}

/** 收工的条件（正常情况）：已休息；退房房和续住房全部完成；已知摘牌的请勿打扰房全部完成。 */
function finishIllegalReason(known: KnownState): IllegalReason | null {
  if (!known.breakTaken) return { code: 'breakNotTaken' };
  // 玩家不知道已经摘牌的请勿打扰房不挡收工。
  const unfinished = known.rooms.filter((room) => room.doneAt === null && (room.kind !== 'dnd' || room.dndLiftKnown));
  if (unfinished.length > 0) return { code: 'roomsLeft', rooms: unfinished.map((room) => room.id) };
  return null;
}

/** 这一刻单次等待的上限：min(waitStepMinutes, hardStop - minute)。 */
function waitLimit(known: KnownState, params: Params): Minute {
  return Math.min(params.waitStepMinutes, params.shift.hardStop - known.minute);
}

/** 动作类型的穷举检查：Action 新增类型而这里没处理时，编译报错。运行时收到未知类型就给出原因。 */
function unknownActionReason(_action: never): IllegalReason {
  return { code: 'unknownAction' };
}

/**
 * apply 报错用的中文：把原因写成一句话，时刻用 toClock 写成钟点。每个编号的句子和改成编号之前判定函数直接返回的
 * 字符串逐字相同。这是引擎自己的报错，不是界面文字：界面按编号从语言包（src/content）取文案。
 * 新增编号而这里没写时，编译报错（switch 不完整，函数会缺返回值）。
 */
function formatIllegalReason(reason: IllegalReason): string {
  switch (reason.code) {
    case 'ended':
      return '班次已经结束';
    case 'mustRespond':
      return '有事件要先回应';
    case 'noSuchOption':
      return `没有选项 ${reason.option}`;
    case 'afterHardStop':
      return `${toClock(reason.hardStop)} 已过，只能还车`;
    case 'mustBreak':
      return `${toClock(reason.breakLatest)} 起还没休息，现在只能休息`;
    case 'restockTooLate':
      return `来不及在 ${toClock(reason.hardStop)} 前补完货`;
    case 'callTooLate':
      return `来不及在 ${toClock(reason.hardStop)} 前打完电话`;
    case 'breakAlreadyTaken':
      return '已经休息过了';
    case 'breakTooEarly':
      return `${toClock(reason.breakEarliest)} 以后才能休息，现在去服务间 ${toClock(reason.arrival)} 就到了`;
    case 'badWait':
      return `每次等待的分钟数要是 1 到 ${reason.limit} 之间的整数`;
    case 'noPrompt':
      return '现在没有要回应的事件';
    case 'unknownAction':
      return '没有这种动作';
    case 'noSuchRoom':
      return `没有房间 ${reason.room}`;
    case 'roomDone':
      return `${reason.room} 已经做完了`;
    case 'notFlagged':
      return `${reason.room} 还没被主管标记为已退`;
    case 'dndNotLifted':
      return `${reason.room} 挂着请勿打扰，还没得知摘牌`;
    case 'cannotReachInTime':
      return `来不及在 ${toClock(reason.hardStop)} 前赶到 ${reason.room} 门口`;
    case 'comeBackLater':
      return `${reason.room} 的客人说 ${toClock(reason.comeBackAt)} 以后再来，现在出发 ${toClock(reason.arrival)} 就到了`;
    case 'linenShort':
      return `布草不够：${reason.room} 要 ${reason.needed} 份，车里只剩 ${reason.cart} 份`;
    case 'breakNotTaken':
      return '还没休息，不能收工';
    case 'roomsLeft':
      return `还有房间没做完：${reason.rooms.join('、')}`;
  }
}

// ---------------------------------------------------------------------------
// 执行：按时间线推进
// ---------------------------------------------------------------------------

/**
 * 一个动作执行中的草稿。apply 按时间线推进它，最后由 closeAction 写成新的 State；它本身不会被返回出去。
 * rooms 是 state.rooms 的副本，有变化的房间换成新对象，没变的房间对象继续共享。
 */
interface Timeline {
  readonly world: World;
  /** 动作开始的时刻（动作前的 state.minute）。前台催房按"晚于开始、不晚于结束"判断到点落在不落在这一步里。 */
  readonly start: Minute;
  minute: Minute;
  place: Place;
  cart: number;
  breakTaken: boolean;
  ended: ShiftEnd | null;
  rooms: RoomProgress[];
  /** 本动作中路过或停留时新得知摘牌的房间在 world.rooms 里的下标。 */
  noticed: number[];
  /** 本动作实际走过的分钟数，不含加送毛巾停下的时间。 */
  walk: Minute;
  /** 本动作里发生的事件，按发生的先后；收尾时按时刻排好，记进日志。 */
  events: EventRecord[];
  /** 已经发生的事件的标识：state.fired 加上本动作里发生的。 */
  fired: Set<EventKey>;
  /** 待回应的事件：state.prompts 的副本，回应时去掉第一个，做完一间房时可能排进新的。 */
  prompts: EventPrompt[];
  violation: boolean;
}

function startTimeline(world: World, state: State): Timeline {
  return {
    world,
    start: state.minute,
    minute: state.minute,
    place: state.place,
    cart: state.cart,
    breakTaken: state.breakTaken,
    ended: state.ended,
    rooms: state.rooms.slice(),
    noticed: [],
    walk: 0,
    events: [],
    fired: new Set(state.fired),
    prompts: state.prompts.slice(),
    violation: state.violation,
  };
}

/** 动作本身。调用前已经通过合法性检查。 */
function runAction(timeline: Timeline, action: Action): Outcome {
  switch (action.type) {
    case 'service':
      return doService(timeline, action.room);
    case 'restock':
      return doRestock(timeline);
    case 'call':
      return doCall(timeline);
    case 'break':
      return doBreak(timeline);
    case 'wait':
      return doWait(timeline, action.minutes);
    case 'finish':
      return doFinish(timeline);
    case 'respond':
      return doRespond(timeline, action.option);
  }
}

/**
 * 打扫一间房：步行（途中可能被叫住加送毛巾），到门口判定（来不及敲门、布草不够、敲门被拒、淋浴声），进门，
 * 打扫（客人可能中途回来，或者停在 17:00），做完时的事件（维修、失物、冒充者）。
 */
function doService(timeline: Timeline, roomId: RoomId): Outcome {
  const { world } = timeline;
  const { params } = world;
  const index = world.rooms.findIndex((truth) => truth.id === roomId);
  const truth = world.rooms[index];
  // 合法性检查已经保证房间存在，这里只是让类型检查知道。
  if (truth === undefined) throw new Error(`没有房间 ${roomId}`);

  // 1. 步行到房间的门位，沿途逐个门位观察，可能被叫住加送毛巾。
  walkTo(timeline, truth.place);

  // 2. 到门口。合法性是按出发时判断的；这一步里加送过毛巾，到门口时可能已经来不及在 17:00 前敲一次门，
  //    或者车里的布草不够第一次开门要扣的份数。这两种不敲门、不进门，这一步在门口结束。
  const { hardStop } = params.shift;
  const before = progressAt(timeline, index);
  const { linen } = roomSpec(truth.kind, params);
  if (timeline.minute + params.knockRefusedMinutes > hardStop) {
    return { type: 'turnedBack', room: roomId, reason: 'hardStop' };
  }
  if (before.workDone === 0 && timeline.cart < linen) return { type: 'turnedBack', room: roomId, reason: 'linenShort' };

  // 3. 敲门。已标记的退房房直接进门：标记说明退房时刻不晚于那次电话的挂断时刻（或者前台催房的时刻），也就不晚于现在。
  //    续住房和已知摘牌的请勿打扰房，客人还没出门就敲门被拒，得知回来时间；客人不在就直接进门，不另花时间。
  if (truth.kind !== 'departure' && timeline.minute < truth.availableFrom) {
    const { comeBackRounding } = params;
    const comeBackAt = Math.ceil(truth.availableFrom / comeBackRounding) * comeBackRounding;
    timeline.minute += params.knockRefusedMinutes;
    patchRoom(timeline, index, { knownAvailableFrom: comeBackAt });
    return { type: 'knockRefused', room: roomId, comeBackAt };
  }

  // 4. 淋浴声：敲门这一关过了、第一次要开门时（workDone 为 0）。不开门、不扣布草、不揭晓脏乱，
  //    听到的时刻加 retryAfter 分钟以后才能再来。
  if (before.workDone === 0) {
    const shower = pendingEvent(timeline, 'showerNoise', `showerNoise:${roomId}`);
    if (shower !== undefined) {
      const { minutes, retryAfter } = params.events.showerNoise;
      const at = timeline.minute;
      const comeBackAt = at + retryAfter;
      timeline.minute += minutes;
      patchRoom(timeline, index, { knownAvailableFrom: comeBackAt });
      fire(timeline, { type: 'showerNoise', at, room: roomId, comeBackAt });
      return { type: 'turnedBack', room: roomId, reason: 'showerNoise' };
    }
  }

  // 5. 进门。第一次开门（workDone 为 0）时扣布草，续做时不扣。开门就知道脏乱档位。
  if (before.workDone === 0) timeline.cart -= linen;
  patchRoom(timeline, index, { messRevealed: true });

  // 6. 打扫剩下的分钟数。客人中途回来：这间房累计做到第 afterWork 分钟时（17:00 以前）遇到，说请继续就接着做，
  //    说请稍后再来就停在那一刻，保留已做的分钟数，那一刻加 comeBackAfter 分钟以后才能再来。
  //    17:00 前（含 17:00 整）做完算完成，接着是做完时的事件；做不完就停在 17:00，保留已做的分钟数。
  const total = cleanMinutes(truth.kind, truth.mess, params);
  const start = timeline.minute;
  const returns = pendingEvent(timeline, 'guestReturns', `guestReturns:${roomId}`);
  // 掷好的 afterWork 在 0 和总时长之间（不含两端）；没发生过的，一定还没做到它。
  if (returns !== undefined && returns.afterWork > before.workDone && returns.afterWork < total) {
    const at = start + (returns.afterWork - before.workDone);
    if (at < hardStop && returns.outcome === 'continue') {
      fire(timeline, { type: 'guestReturns', at, room: roomId, outcome: 'continue', comeBackAt: null });
    } else if (at < hardStop) {
      const comeBackAt = at + params.events.guestReturns.comeBackAfter;
      timeline.minute = at;
      patchRoom(timeline, index, { workDone: returns.afterWork, knownAvailableFrom: comeBackAt });
      fire(timeline, { type: 'guestReturns', at, room: roomId, outcome: 'comeBackLater', comeBackAt });
      return { type: 'interrupted', room: roomId, workDone: returns.afterWork, reason: 'guestReturns' };
    }
  }
  const remaining = total - before.workDone;
  if (start + remaining <= hardStop) {
    timeline.minute = start + remaining;
    patchRoom(timeline, index, { doneAt: timeline.minute, workDone: total });
    roomDoneEvents(timeline, roomId);
    return { type: 'cleaned', room: roomId, minutes: remaining };
  }
  const workDone = before.workDone + (hardStop - start);
  timeline.minute = hardStop;
  patchRoom(timeline, index, { workDone });
  return { type: 'interrupted', room: roomId, workDone, reason: 'hardStop' };
}

/** 回服务间补货：补满到容量，与补多少份无关；车满也可以。 */
function doRestock(timeline: Timeline): Outcome {
  const { params } = timeline.world;
  walkTo(timeline, params.layout.servicePoint);
  timeline.minute += params.cart.restockMinutes;
  timeline.cart = params.cart.capacity;
  return { type: 'restocked' };
}

/**
 * 打给主管：按挂断的时刻判断，恰好在那一刻发生的也算。只报告新的变化，标记只增不减。
 * 不涉及续住房。先标记，再在挂断时刻做结束时的门位观察，所以电话得知的摘牌不会记进 noticedLifted。
 */
function doCall(timeline: Timeline): Outcome {
  const { world } = timeline;
  const hangUp = timeline.minute + world.params.callMinutes;
  // 前台催房在挂断以前（含挂断那一分钟）到点的，先生效：催的那间已经标成已退，电话不再报它（文件开头第 5 条）。
  rushRequest(timeline, hangUp);
  const newlyDeparted: RoomId[] = [];
  const newlyLifted: RoomId[] = [];
  for (const [index, truth] of world.rooms.entries()) {
    const progress = progressAt(timeline, index);
    if (truth.kind === 'departure' && !progress.flaggedDeparted && truth.availableFrom <= hangUp) {
      patchRoom(timeline, index, { flaggedDeparted: true });
      newlyDeparted.push(truth.id);
    }
    if (truth.kind === 'dnd' && !progress.dndLiftKnown && truth.dndLiftsAt !== null && truth.dndLiftsAt <= hangUp) {
      patchRoom(timeline, index, { dndLiftKnown: true });
      newlyLifted.push(truth.id);
    }
  }
  timeline.minute = hangUp;
  return { type: 'called', newlyDeparted, newlyLifted };
}

/** 回服务间休息。不被 17:00 截断；布草车不变。 */
function doBreak(timeline: Timeline): Outcome {
  const { params } = timeline.world;
  walkTo(timeline, params.layout.servicePoint);
  timeline.minute += params.shift.breakMinutes;
  timeline.breakTaken = true;
  return { type: 'breakTaken' };
}

/** 原地等待。 */
function doWait(timeline: Timeline, minutes: Minute): Outcome {
  timeline.minute += minutes;
  return { type: 'waited', minutes };
}

/** 回应待回应的第一个事件：花这个选项的分钟数；违规的选项记违规，判负的选项让班次立即结束。合法性检查已经保证选项存在。 */
function doRespond(timeline: Timeline, optionId: string): Outcome {
  const [head, ...rest] = timeline.prompts;
  const option = head?.options.find((candidate) => candidate.id === optionId);
  if (head === undefined || option === undefined) throw new Error(`rules: 没有待回应的选项 ${optionId}`);
  timeline.minute += option.minutes;
  timeline.prompts = rest;
  if (option.violation) timeline.violation = true;
  if (option.endsShift) timeline.ended = 'failed';
  return { type: 'responded', event: head.key, option: optionId };
}

/** 走回服务间还车，班次结束。17:00 起开始的还车是强制下班，之前是自己收工。不被 17:00 截断。 */
function doFinish(timeline: Timeline): Outcome {
  const { params } = timeline.world;
  const ended: ShiftEnd = timeline.minute >= params.shift.hardStop ? 'hardStop' : 'returned';
  walkTo(timeline, params.layout.servicePoint);
  timeline.minute += params.shift.returnCartMinutes;
  timeline.ended = ended;
  return { type: 'finished' };
}

/**
 * 步行段：沿 walkPath 逐个门位走到 target（跨层时含乘电梯），
 * 每到一个门位（包括起点和终点）在到达的那一分钟做一次门位观察，再看会不会被叫住加送毛巾；加送花掉的分钟数让后面
 * 门位的到达时刻都往后挪。走路的分钟数用 walkMinutes，和合法性判定算的一致；timeline.walk 只算走路，不算加送。
 */
function walkTo(timeline: Timeline, target: Place): void {
  const { params } = timeline.world;
  const departAt = timeline.minute;
  let delay = 0;
  for (const step of walkPath(timeline.place, target, params)) {
    const at = departAt + step.offset + delay;
    observeDoor(timeline, step.place, at);
    delay += extraTowels(timeline, step.place, at);
  }
  const minutes = walkMinutes(timeline.place, target, params);
  timeline.minute = departAt + minutes + delay;
  timeline.walk += minutes;
  timeline.place = copyPlace(target);
}

/**
 * 门位观察：对着 door 这个门位、到 at 时已经摘牌、玩家还不知道的请勿打扰房，就此得知，记进 noticed。
 * 只揭晓摘牌，不揭晓退房状态、客人在不在和脏乱。门位 0 没有房间，自然什么也看不到。
 */
function observeDoor(timeline: Timeline, door: Place, at: Minute): void {
  for (const [index, truth] of timeline.world.rooms.entries()) {
    if (truth.kind !== 'dnd' || truth.dndLiftsAt === null || truth.dndLiftsAt > at) continue;
    if (!samePlace(truth.place, door)) continue;
    if (progressAt(timeline, index).dndLiftKnown) continue;
    patchRoom(timeline, index, { dndLiftKnown: true });
    timeline.noticed.push(index);
  }
}

/**
 * 动作的收尾：前台催房到没到点，结束时刻对所在门位的门位观察，然后写出新的 State，并在日志里追加恰好一条。
 * 这一步的事件按时刻排好记进日志，标识按同样的顺序接在 state.fired 后面。
 */
function closeAction(timeline: Timeline, state: State, action: Action, outcome: Outcome): State {
  rushRequest(timeline, timeline.minute);
  observeDoor(timeline, timeline.place, timeline.minute);
  const events = sortEvents(timeline.events);

  const entry: LogEntry = {
    start: state.minute,
    end: timeline.minute,
    from: state.place,
    to: timeline.place,
    action: copyAction(action),
    outcome,
    walk: timeline.walk,
    // 按 world.rooms 的顺序，而不是看到的先后。
    noticedLifted: timeline.world.rooms.filter((_, index) => timeline.noticed.includes(index)).map((truth) => truth.id),
    events,
  };
  return {
    minute: timeline.minute,
    place: timeline.place,
    cart: timeline.cart,
    breakTaken: timeline.breakTaken,
    rooms: timeline.rooms,
    prompts: timeline.prompts,
    fired: [...state.fired, ...events.map(eventKeyOf)],
    violation: timeline.violation,
    ended: timeline.ended,
    log: [...state.log, entry],
  };
}

// ---------------------------------------------------------------------------
// 事件
// ---------------------------------------------------------------------------

/** 同一分钟里几个事件的先后：docs/DESIGN.md 事件表里的顺序。 */
const EVENT_ORDER = [
  'showerNoise',
  'guestReturns',
  'rushRequest',
  'extraTowels',
  'maintenance',
  'lostProperty',
  'impostor',
] as const satisfies readonly ScheduledEvent['type'][];
// 七种都列了：少列一种，这一句类型检查就报错（少列的那种 indexOf 是 -1，会悄悄排到最前面）。
true satisfies [Exclude<ScheduledEvent['type'], (typeof EVENT_ORDER)[number]>] extends [never] ? true : false;

/**
 * 按规矩回应待回应的第一个事件：选第一个既不违规也不判负的选项（docs/DESIGN.md 的"违规和判负"：幽灵永远按规矩做）。
 * State 和 View 的待回应事件是同一个类型，两边都能用。没有待回应的事件，或者没有这样的选项时抛错。
 */
export function properResponse(prompts: readonly EventPrompt[]): Action {
  const [head] = prompts;
  const option = head?.options.find((candidate) => !candidate.violation && !candidate.endsShift);
  if (option === undefined) throw new Error('properResponse: 没有待回应的事件，或者没有按规矩的选项');
  return { type: 'respond', option: option.id };
}

/** 一个事件的标识（types.ts 的 EventKey）：绑定房间的四种是类型加房号，每班至多一个的三种只写类型。掷好的事件和日志里的记录都能用。 */
export function eventKeyOf(event: ScheduledEvent | EventRecord): EventKey {
  switch (event.type) {
    case 'showerNoise':
    case 'guestReturns':
    case 'maintenance':
    case 'lostProperty':
      return `${event.type}:${event.room}`;
    case 'rushRequest':
    case 'extraTowels':
    case 'impostor':
      return event.type;
  }
}

/** 掷好的、到现在（含这一步里）还没发生的 type 类事件，标识是 key；没有就是 undefined。 */
function pendingEvent<T extends ScheduledEvent['type']>(
  timeline: Timeline,
  type: T,
  key: EventKey,
): Extract<ScheduledEvent, { type: T }> | undefined {
  if (timeline.fired.has(key)) return undefined;
  return timeline.world.events.find(
    (event): event is Extract<ScheduledEvent, { type: T }> => event.type === type && eventKeyOf(event) === key,
  );
}

/** 一个事件发生了：记进这一步的事件记录，标识算已经发生。 */
function fire(timeline: Timeline, record: EventRecord): void {
  timeline.events.push(record);
  timeline.fired.add(eventKeyOf(record));
}

/**
 * 加送毛巾：步行途中到了一个有房间的门位（门位不是 0），到达的时刻不早于掷好的时刻、早于 17:00，并且还没发生过，
 * 就在这里被客人叫住：花 minutes 分钟，车里给 linen 份（不够就给剩下的）。返回花掉的分钟数，没发生是 0。
 */
function extraTowels(timeline: Timeline, door: Place, at: Minute): Minute {
  if (door.door === 0 || at >= timeline.world.params.shift.hardStop) return 0;
  const event = pendingEvent(timeline, 'extraTowels', 'extraTowels');
  if (event === undefined || at < event.at) return 0;
  const { minutes, linen } = timeline.world.params.events.extraTowels;
  const given = Math.min(linen, timeline.cart);
  timeline.cart -= given;
  fire(timeline, { type: 'extraTowels', at, place: copyPlace(door), minutes, linen: given });
  return minutes;
}

/**
 * 做完一间房时的事件，从打扫做完的那一刻起按这个顺序：维修（报修，花 minutes 分钟）；失物（弹出）；
 * 冒充者（掷好的时刻不晚于做完的那一刻、还没发生过，弹出）。弹出的排在待回应事件的后面，at 是弹出的时刻（报修以后），
 * 弹出的样子见 eventPrompt。
 */
function roomDoneEvents(timeline: Timeline, room: RoomId): void {
  const { params } = timeline.world;
  const doneAt = timeline.minute;
  if (pendingEvent(timeline, 'maintenance', `maintenance:${room}`) !== undefined) {
    const { minutes } = params.events.maintenance;
    fire(timeline, { type: 'maintenance', at: doneAt, room, minutes });
    timeline.minute += minutes;
  }
  const lost = pendingEvent(timeline, 'lostProperty', `lostProperty:${room}`);
  if (lost !== undefined) {
    const at = timeline.minute;
    fire(timeline, { type: 'lostProperty', at, room, valuable: lost.valuable });
    timeline.prompts.push(eventPrompt(lost, at, room, params));
  }
  const impostor = pendingEvent(timeline, 'impostor', 'impostor');
  if (impostor !== undefined && impostor.at <= doneAt) {
    const at = timeline.minute;
    fire(timeline, { type: 'impostor', at, room });
    timeline.prompts.push(eventPrompt(impostor, at, room, params));
  }
}

/**
 * 弹出的事件长什么样：失物和冒充者在 at 这一刻、做完 room 时弹出，带上各自的选项（编号、分钟数、违不违规、判不判负）。
 * 选项只在这里写一份：弹出时（roomDoneEvents）用它，全知拼计划里的回应也用它（src/policies/oracle.ts）。
 * 失物的两个选项：登记（贵重物品要多打一通电话，花 valuableMinutes），不处理（0 分钟，违规）。
 * 冒充者的两个选项：拒绝，请对方用自己的房卡（花 minutes），帮忙开门（0 分钟，违规，判负）。
 * 失物的 room 要是掷好的那间房，不是就抛错（不悄悄弹出一个标识对不上的失物）。每次返回新建的对象。
 */
export function eventPrompt(
  event: Extract<ScheduledEvent, { type: 'lostProperty' | 'impostor' }>,
  at: Minute,
  room: RoomId,
  params: Params,
): EventPrompt {
  switch (event.type) {
    case 'lostProperty': {
      if (event.room !== room) throw new Error(`rules: 失物掷在 ${event.room}，不是做完的 ${room}`);
      const { minutes, valuableMinutes } = params.events.lostProperty;
      return {
        key: `lostProperty:${room}`,
        type: 'lostProperty',
        at,
        room,
        valuable: event.valuable,
        options: [
          { id: 'register', minutes: event.valuable ? valuableMinutes : minutes, violation: false, endsShift: false },
          { id: 'ignore', minutes: 0, violation: true, endsShift: false },
        ],
      };
    }
    case 'impostor':
      return {
        key: 'impostor',
        type: 'impostor',
        at,
        room,
        options: [
          { id: 'refuse', minutes: params.events.impostor.minutes, violation: false, endsShift: false },
          { id: 'open', minutes: 0, violation: true, endsShift: true },
        ],
      };
  }
}

/**
 * 前台催房：掷好的时刻落在这一步里（晚于开始、不晚于 until），那间房到那一刻还没做完，就催：加时限（那一刻加
 * minutesAllowed），顺带标成已退。到那一刻已经做完就不催，也不记（玩家不知道有过这件事），以后也不会再催。
 * 收尾时 until 是这一步的结束；打电话在挂断以前先按挂断的时刻看一次。17:00 以后（含 17:00 整）到点的不催
 * （17:00 以后不再发生事件）；开工那一刻（0）到点的也催不到（没有在那以前开始的动作），掷事件时不会掷出这两种。
 */
function rushRequest(timeline: Timeline, until: Minute): void {
  const event = pendingEvent(timeline, 'rushRequest', 'rushRequest');
  if (event === undefined || event.at <= timeline.start || event.at > until) return;
  if (event.at >= timeline.world.params.shift.hardStop) return;
  const index = timeline.world.rooms.findIndex((truth) => truth.id === event.room);
  const truth = timeline.world.rooms[index];
  if (truth === undefined || truth.kind !== 'departure') {
    throw new Error(`rules: 前台催房的 ${event.room} 不是这一班的退房房`);
  }
  const { doneAt } = progressAt(timeline, index);
  if (doneAt !== null && doneAt <= event.at) return;
  const deadline = event.at + timeline.world.params.events.rushRequest.minutesAllowed;
  patchRoom(timeline, index, { rushDeadline: deadline, flaggedDeparted: true });
  fire(timeline, { type: 'rushRequest', at: event.at, room: event.room, deadline });
}

/** 这一步的事件记录按时刻先后排好，同一分钟按 EVENT_ORDER。 */
function sortEvents(events: readonly EventRecord[]): EventRecord[] {
  return events.slice().sort((a, b) => a.at - b.at || EVENT_ORDER.indexOf(a.type) - EVENT_ORDER.indexOf(b.type));
}

function progressAt(timeline: Timeline, index: number): RoomProgress {
  const progress = timeline.rooms[index];
  if (progress === undefined) throw new Error(`rules: 没有下标为 ${index} 的房间进度`);
  return progress;
}

/** 换掉一间房的进度对象：旧对象不动，生成一个改了这些字段的新对象。 */
function patchRoom(timeline: Timeline, index: number, patch: Partial<Omit<RoomProgress, 'id'>>): void {
  timeline.rooms[index] = { ...progressAt(timeline, index), ...patch };
}

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

/** 房型的基础时间和布草份数。请勿打扰房摘牌后按续住房处理，用续住房的。 */
function roomSpec(kind: RoomKind, params: Params): { baseMinutes: Minute; linen: number } {
  return kind === 'departure' ? params.rooms.departure : params.rooms.stayover;
}

function copyPlace(place: Place): Place {
  return { floor: place.floor, door: place.door };
}

/**
 * 日志里记的动作：按类型重建的副本，只留这个类型的字段，键的顺序固定。
 * 提交时多带的键不进日志，提交时键的先后也不影响日志，所以内容相同的 View 序列化的结果相同。
 */
function copyAction(action: Action): Action {
  switch (action.type) {
    case 'service':
      return { type: 'service', room: action.room };
    case 'restock':
      return { type: 'restock' };
    case 'call':
      return { type: 'call' };
    case 'break':
      return { type: 'break' };
    case 'wait':
      return { type: 'wait', minutes: action.minutes };
    case 'respond':
      return { type: 'respond', option: action.option };
    case 'finish':
      return { type: 'finish' };
  }
}

function samePlace(a: Place, b: Place): boolean {
  return a.floor === b.floor && a.door === b.door;
}
