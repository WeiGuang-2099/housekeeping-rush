/**
 * 手写规则：老手推演用的基础策略（docs/DESIGN.md 的"老手：确定化采样加推演"：优先快到时限的房、避开客人大概率还在的房、
 * 没房可做时顺势休息和补货）。它自己也是一个只看 View 的策略，在 npm run sim 里可以单独跑；阶段 2 的评测工具
 * "千里眼老手"（src/sim/clairvoyant.ts）拿它和新手作基础策略，量算力的价格，再定老手用哪一个（docs/TASKS.md）。
 *
 * 1. 契约和新手一样（docs/DESIGN.md 的"策略的契约"，src/policies/novice.ts 文件开头第 1 条）。类型是 Policy，只拿到
 *    View 和 params，拿不到 World。无记忆的纯函数：要用的历史从 view.log 推（上一个动作是不是打电话，以及 recall 推出的
 *    最近一次打电话的时刻和请勿打扰房最近一次确认仍挂牌的时刻）；同一个 View 给出同一个动作；不修改 View，深度冻结的
 *    View 也能用；只返回合法动作（legalActionsForView 列出的动作，等待就取列出的那一档）。只从引擎的对外入口
 *    src/engine/index.ts 导入，不导入 generate，不读种子（tests/engine-purity.test.ts 检查）。数值都从 params 读：
 *    自己的两个数在 params.rulebook，客人在不在、退房和摘牌的概率按 params 里公开的分布算（第 4 条）；17:00、14:30、
 *    电话的分钟数、布草车的容量、两种房间的布草和服务间的位置直接读，别的经由 legalActionsForView、walkMinutes 和
 *    recall 读。
 *
 * 2. 每一步按下面的顺序决定，前面的成立就不再往下看：
 *    (0) 有待回应的事件：按规矩回应排在第一个的（properResponse，选第一个既不违规也不判负的选项）。这时只能回应。
 *    (1) 17:00 起：收工还车。这时只能还车。
 *    (2) 14:30 起还没休息：休息。这时只能休息。
 *    (3) 上一个动作不是打电话，打电话合法，并且这通电话期望能问出的新消息（第 4 条）大于 0、不少于
 *        params.rulebook.callNews 间：打给主管。
 *    (4) 有能做的房间（第 3 条）：
 *        a. 其中有还没到（晚于现在）的时限的（贵宾时限或者催房时限；已经到了的不算，两个都还没到时取早的）：
 *           挑这个时限最早的一间。
 *        b. 不然，到门口时客人还在的概率（第 4 条）不高于 params.rulebook.maxRisk 的房间里挑最近的一间；
 *           一间都没有，就在全部能做的房间里挑最近的一间。
 *        挑好了：人在服务间，补货能少补一次（第 5 条），先补货；不然车里的布草够这一间，去打扫；不够，先回服务间补货。
 *    (5) 没房可做：
 *        a. 上一个动作不是打电话，打电话合法，并且期望能问出的新消息大于 0：打给主管。
 *        b. 不然，能休息就休息。
 *        c. 不然，补货合法并且能少补一次：补货。
 *        d. 不然，能收工就收工。
 *        e. 再不然，原地等待，等列出的那一档。
 *
 * 3. 能做的房间和新手相同（novice.ts 文件开头第 3 条）：把 View 里的布草换成容量，按 View 判定打扫它是合法动作；
 *    布草不够这一间、又来不及补货的不算。一样近、一样早时取 view.rooms 里排在前面的那间（任务单的顺序）。
 *
 * 4. 概率。只用任务单、View 里已知的进度和 params 里公开的分布（docs/DESIGN.md 的"隐藏信息与线索"，src/engine/generate.ts），
 *    不看真相。
 *    - 到门口时客人还在：退房房为 0（能做就是已被标记已退，客人已经走了）。被拒过的续住房和请勿打扰房有回来时间，能做就是
 *      到达不早于它，为 0。别的续住房和已知摘牌的请勿打扰房：开工时客人在房里的概率是 min(1, inRoomAtStart + inRoomBoost)，
 *      出门时刻在 [leaveFrom + leaveDelay, leaveTo + leaveDelay) 里等概率取整数分钟，到达时刻早于出门时刻就会被拒，
 *      两者相乘。路过门口看不出客人在不在，所以没有别的消息可用。
 *    - 一通电话期望能问出的新消息：到挂断时刻 h（现在加 callMinutes，h 这一分钟也算）为止，按公开的分布新退房的、
 *      没被标记的退房房，和新摘牌的、还不知道摘牌的请勿打扰房，各自的条件概率加起来（按间数算）。
 *      没被标记的退房房：延迟退房的，h 不早于 checkout.lateCheckout.at 为 1，不然为 0；别的按退房分布去掉延迟退房那一段
 *      （开工前已退、早、晚三段按 share 的比例），在"最近一次打电话的挂断时刻还没退"的条件下，到 h 已经退了的概率；
 *      本班还没打过电话就不加条件。
 *      还不知道摘牌的请勿打扰房：以 liftChance 的概率在 [liftFrom, liftTo) 里等概率的一分钟摘牌，不然整班不摘；
 *      在"最近一次确认仍挂牌的时刻（recall 的 confirmedAt）还没摘"的条件下，到 h 已经摘了的概率；还没确认过就不加条件。
 *      确认仍挂牌的时刻不早于 liftTo - 1 的，今天不会摘了，为 0。
 *
 * 5. 补货能少补一次：车里现在的布草，和补满以后的布草，做完剩下的房间各要再补几次货，前者多。剩下的房间是没做完、
 *    还没开过门（续做不扣布草）的房间，不算还不知道摘牌的请勿打扰房；每次补满到容量。车已经满了就不会少补。
 *
 * 6. 规则没说的细节：
 *    - 打电话可能问出新消息就打，不连着打两次；期望问不出新消息的电话不打（今天不会摘牌了的请勿打扰房、12:00 以前的
 *      延迟退房房都问不出），没房可做时就休息、补货或者等。
 *    - 收工之前还有不知道摘牌的请勿打扰房，只要还可能摘牌（期望大于 0），就按 (5)a 先打一次电话。
 *    - 期望能问出的新消息是浮点数加起来的，和 callNews 正好相等时（例如五间各 0.2）可能因为舍入落在任一边，不另加容差；
 *      同一个 View 照样给出同一个动作。
 *    - 班次结束以后没有合法动作，调用会抛错。
 */

import {
  legalActionsForView,
  properResponse,
  recall,
  walkMinutes,
  type Action,
  type Clue,
  type Minute,
  type Params,
  type Policy,
  type Recall,
  type RoomId,
  type RoomView,
  type StayClue,
  type View,
} from '../engine';

/** 手写规则。每一步怎么决定见文件开头。 */
export const rulebook: Policy = (view, params) => {
  if (view.ended !== null) throw new Error('手写规则：班次已经结束，没有合法动作');
  // (0) 有待回应的事件：只能回应，按规矩选（第一个既不违规也不判负的选项）。
  if (view.prompts.length > 0) return properResponse(view.prompts);
  const legal = legalActionsForView(view, params);

  // (1) 17:00 起只能还车。(2) 14:30 起还没休息，只能休息。
  if (view.minute >= params.shift.hardStop) return pick(legal, 'finish');
  if (!view.breakTaken && view.minute >= params.shift.breakLatest) return pick(legal, 'break');

  // (3) 期望能问出的新消息够多，就先打电话。刚打过电话、或者现在不能打，就当问不出。
  const call = legal.find((action) => action.type === 'call');
  const news = call !== undefined && !justCalled(view) ? expectedNews(view, params) : 0;
  if (call !== undefined && news > 0 && news >= params.rulebook.callNews) return call;

  // (4) 有能做的房间：挑一间；人在服务间、补货能少补一次就先补。
  const restock = legal.find((action) => action.type === 'restock');
  const target = chooseRoom(view, params, legal);
  if (target !== null) {
    if (restock !== undefined && atServicePoint(view, params) && restockSaves(view, params)) return restock;
    return target.linenEnough ? { type: 'service', room: target.id } : pick(legal, 'restock');
  }

  // (5) 没房可做：问得出就打电话，不然休息、补货（能少补一次）、收工，再不然原地等待。
  if (call !== undefined && news > 0) return call;
  const rest = legal.find((action) => action.type === 'break');
  if (rest !== undefined) return rest;
  if (restock !== undefined && restockSaves(view, params)) return restock;
  return legal.find((action) => action.type === 'finish') ?? pick(legal, 'wait');
};

/** 能做的房间里挑出来的那一间。 */
interface Target {
  id: RoomId;
  /** 车里的布草够这一间要用的份数，可以直接去打扫。 */
  linenEnough: boolean;
}

/** 一间能做的房间，挑的时候要比的几样。 */
interface Option {
  id: RoomId;
  linenEnough: boolean;
  /** 从现在的位置走过去的分钟数。 */
  walk: Minute;
  /** 到门口时客人还在的概率。 */
  risk: number;
  /** 还没到的时限（贵宾、催房里早的那个）；没有为 null。 */
  deadline: Minute | null;
}

/**
 * 文件开头第 2 条的 (4)：时限最早的，不然风险不高的里最近的，再不然全部里最近的；一样时取 view.rooms 里排在前面的。
 * 没有能做的房间时返回 null。legal 是 legalActionsForView(view, params) 的结果。
 */
function chooseRoom(view: View, params: Params, legal: readonly Action[]): Target | null {
  const options = doableRooms(view, params, legal);
  let urgent: { option: Option; deadline: Minute } | null = null;
  for (const option of options) {
    const { deadline } = option;
    if (deadline !== null && (urgent === null || deadline < urgent.deadline)) urgent = { option, deadline };
  }
  if (urgent !== null) return urgent.option;
  const safe = options.filter((option) => option.risk <= params.rulebook.maxRisk);
  return nearest(safe.length > 0 ? safe : options);
}

/** 一组房间里最近的一间，一样近时取排在前面的；空的返回 null。 */
function nearest(options: readonly Option[]): Option | null {
  let best: Option | null = null;
  for (const option of options) if (best === null || option.walk < best.walk) best = option;
  return best;
}

/** 能做的房间（文件开头第 3 条），按 view.rooms 的顺序。 */
function doableRooms(view: View, params: Params, legal: readonly Action[]): Option[] {
  // 只把布草换成满车再判定一次：判定出的打扫目标，就是除了布草以外条件都满足的房间。展开出一个新对象，不改 view。
  const enterable = serviceTargets(legalActionsForView({ ...view, cart: params.cart.capacity }, params));
  const linenEnough = serviceTargets(legal);
  const canRestock = legal.some((action) => action.type === 'restock');
  const options: Option[] = [];
  for (const room of view.rooms) {
    if (!enterable.has(room.id)) continue;
    const enough = linenEnough.has(room.id);
    if (!enough && !canRestock) continue;
    const walk = walkMinutes(view.place, room.place, params);
    options.push({
      id: room.id,
      linenEnough: enough,
      walk,
      risk: guestStillIn(room, view.minute + walk, params),
      deadline: openDeadline(room, view.minute),
    });
  }
  return options;
}

/** 动作列表里打扫的房号。 */
function serviceTargets(actions: readonly Action[]): Set<RoomId> {
  return new Set(actions.flatMap((action) => (action.type === 'service' ? [action.room] : [])));
}

/** 贵宾时限和催房时限里早的那个，已经到了（不晚于现在）的不算；都没有为 null。 */
function openDeadline(room: RoomView, now: Minute): Minute | null {
  let deadline: Minute | null = null;
  for (const value of [room.vipDeadline, room.rushDeadline]) {
    if (value !== null && value > now && (deadline === null || value < deadline)) deadline = value;
  }
  return deadline;
}

/** 能做的房间到门口（arrival）时客人还在的概率（文件开头第 4 条）。 */
function guestStillIn(room: RoomView, arrival: Minute, params: Params): number {
  if (room.kind === 'departure' || room.knownAvailableFrom !== null) return 0;
  // 续住房和请勿打扰房带的是续住线索；放宽成按任何线索查，查不到就是数据错了。
  const stayClues: Partial<Record<Clue, Params['stayClues'][StayClue]>> = params.stayClues;
  const clue = stayClues[room.clue];
  if (clue === undefined) throw new Error(`手写规则：${room.id} 的线索 ${room.clue} 不是续住线索`);
  const { inRoomBoost, leaveDelay } = params.guests;
  const from = clue.leaveFrom + leaveDelay;
  const to = clue.leaveTo + leaveDelay;
  // 出门时刻 L 在 [from, to) 里等概率取整数分钟，到达早于 L 才被拒：L 取 arrival + 1 到 to - 1。
  const later = Math.min(to - from, Math.max(0, to - 1 - arrival));
  return (Math.min(1, clue.inRoomAtStart + inRoomBoost) * later) / (to - from);
}

/** 上一个动作是打电话。 */
function justCalled(view: View): boolean {
  return view.log.at(-1)?.action.type === 'call';
}

/** 一通现在打的电话期望能问出的新消息，按间数算（文件开头第 4 条）。 */
function expectedNews(view: View, params: Params): number {
  const hangUp = view.minute + params.callMinutes;
  const known: Recall = recall(view, params);
  let total = 0;
  for (const room of view.rooms) {
    if (room.doneAt !== null) continue;
    if (room.kind === 'departure' && !room.flaggedDeparted) {
      total += room.lateCheckout
        ? hangUp >= params.checkout.lateCheckout.at
          ? 1
          : 0
        : newlyBy(known.lastCallAt, hangUp, (minute) => checkedOutBy(minute, params));
    } else if (room.kind === 'dnd' && !room.dndLifted) {
      const confirmedAt = known.stillHung.find((hung) => hung.room === room.id)?.confirmedAt ?? null;
      total += newlyBy(confirmedAt, hangUp, (minute) => liftedBy(minute, params));
    }
  }
  return total;
}

/**
 * 按累积分布 cdf，在 since 那一刻还没发生的条件下，到 until 已经发生的概率；since 为 null 就不加条件。
 * since 那一刻已经一定发生了（cdf 为 1），条件不成立，返回 0。
 */
function newlyBy(since: Minute | null, until: Minute, cdf: (minute: Minute) => number): number {
  const before = since === null ? 0 : cdf(since);
  if (before >= 1) return 0;
  return Math.max(0, (cdf(until) - before) / (1 - before));
}

/** 不是延迟退房的退房房，退房时刻不晚于 minute 的概率：开工前已退、早、晚三段，按 share 的比例。minute 不早于开工。 */
function checkedOutBy(minute: Minute, params: Params): number {
  const { beforeStart, early, late } = params.checkout;
  const onTime = beforeStart.share + early.share + late.share;
  if (!(onTime > 0)) return 0;
  return (beforeStart.share + early.share * reached(minute, early.from, early.to) + late.share * reached(minute, late.from, late.to)) / onTime;
}

/** 请勿打扰房的摘牌时刻不晚于 minute 的概率：以 liftChance 的概率在 [liftFrom, liftTo) 里等概率，不然整班不摘。 */
function liftedBy(minute: Minute, params: Params): number {
  const { liftChance, liftFrom, liftTo } = params.dnd;
  return liftChance * reached(minute, liftFrom, liftTo);
}

/** 在 [from, to) 里等概率取的整数分钟，不晚于 minute 的概率。 */
function reached(minute: Minute, from: Minute, to: Minute): number {
  return Math.min(1, Math.max(0, (minute - from + 1) / (to - from)));
}

/** 人在服务间。 */
function atServicePoint(view: View, params: Params): boolean {
  const { servicePoint } = params.layout;
  return view.place.floor === servicePoint.floor && view.place.door === servicePoint.door;
}

/** 补货能少补一次（文件开头第 5 条）。 */
function restockSaves(view: View, params: Params): boolean {
  let need = 0;
  for (const room of view.rooms) {
    if (room.doneAt !== null || room.workDone > 0 || (room.kind === 'dnd' && !room.dndLifted)) continue;
    need += room.kind === 'departure' ? params.rooms.departure.linen : params.rooms.stayover.linen;
  }
  const { capacity } = params.cart;
  const trips = (cart: number): number => Math.max(0, Math.ceil((need - cart) / capacity));
  return trips(view.cart) > trips(capacity);
}

/**
 * 合法动作里这种类型的那一个。按文件开头的规则，用到它的地方一定有；没有就说明规则或参数出了错，
 * 直接抛错，不返回非法动作。
 */
function pick(legal: readonly Action[], type: Action['type']): Action {
  const action = legal.find((candidate) => candidate.type === type);
  if (action === undefined) throw new Error(`手写规则：现在没有合法的 ${type} 动作`);
  return action;
}
