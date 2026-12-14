/**
 * 中文的界面文字。形状见 ../types.ts，经 ./index.ts 的 zhPack 注册进 ../languages.ts，组件经 useText()（../context.ts）取。
 * 钟点由界面用 clock.ts 换好再传进来。文案里不用破折号（CLAUDE.md 的约定）。房间描述的正文在 ./descriptions.ts。
 */

import type { UiText } from '../types';
import { zhDescriptions } from './descriptions';

/** "几成"里的数字，一到九（二说成"两"）。 */
const TENTHS = '一两三四五六七八九';

/** 1 到 99 的整数百分数说成"几成"：正好几成的写几成，不整的写几成多，不到一成的写不到一成。 */
function tenthsOf(percent: number): string {
  const tenths = Math.floor(percent / 10);
  if (tenths === 0) return '不到一成';
  const digit = TENTHS.charAt(tenths - 1);
  return percent % 10 === 0 ? `${digit}成` : `${digit}成多`;
}

/** 游戏名：主界面顶上，也写进复制挑战的那段话。 */
const TITLE = '客房冲刺';

export const zhUi: UiText = {
  title: TITLE,
  goal: (vipLate, unfinished) =>
    `成绩是还完车的时刻加罚时，越早越好：贵宾房超时每间罚 ${vipLate} 分钟，收工时没做完的房间每间罚 ${unfinished} 分钟`,
  tier: { standard: '标准档', tight: '紧档', weekend: '周末档' },
  kind: { departure: '退房', stayover: '续住', dnd: '请勿打扰' },
  kindShort: { departure: '退', stayover: '续', dnd: '勿扰' },
  clue: {
    business: '商务',
    tourist: '游客',
    family: '家庭',
    longStay: '长住',
    oneNight: '住一晚',
    threeNightsPlus: '住三晚以上',
    partyOrFamily: '聚会或家庭',
  },
  clueShort: {
    business: '商务',
    tourist: '游客',
    family: '家庭',
    longStay: '长住',
    oneNight: '一晚',
    threeNightsPlus: '三晚+',
    partyOrFamily: '聚会',
  },
  mess: { tidy: '整洁', normal: '普通', disaster: '灾难' },

  timeline: {
    label: '时间轴',
    now: (clock) => `现在 ${clock}`,
    breakWindow: '可以休息',
    breakLatest: '没休息就只能休息',
    targetFinish: '目标下班',
    hardStop: '强制下班',
    breakTaken: '休息',
    vip: '贵宾',
    rush: '催房',
    vipTitle: (room, clock, overdue) => `${room} 贵宾时限 ${clock}${overdue ? '，超时' : ''}`,
    rushTitle: (room, clock, overdue) => `${room} 催房时限 ${clock}${overdue ? '，超时' : ''}`,
    comeBackTitle: (room, clock) => `${room} 客人说 ${clock} 后可进`,
    previewTo: (clock) => `预览到 ${clock}`,
  },

  floorPlan: {
    label: '平面图',
    floor: (floor) => `${floor} 楼`,
    lift: '电梯',
    servicePoint: '服务间',
    you: '你',
    laterTag: (clock) => `${clock} 后`,
    vipTag: (clock) => `贵宾 ${clock}`,
    rushTag: (clock) => `催房 ${clock}`,
    legend: { done: '已完成', locked: '还不能进', later: '晚点再来' },
    target: '预览中的目标',
    pick: (room) => `预览去 ${room} 打扫`,
  },

  taskSheet: {
    title: '任务单',
    lastCall: (clock) => `最近一次打电话 ${clock}`,
    noCallYet: '还没打过电话',
    vip: (clock, overdue) => `贵宾 ${clock}${overdue ? ' 超时' : ''}`,
    rush: (clock, overdue) => `催房 ${clock}${overdue ? ' 超时' : ''}`,
    lateCheckout: (clock) => `延迟退房，${clock} 退`,
    departed: '已退房',
    notDeparted: '还没报已退',
    comeBack: (clock) => `${clock} 后可进`,
    notKnocked: '还没敲过门',
    stillHung: (clock) => `${clock} 确认仍挂牌`,
    neverConfirmed: '还没确认过有没有摘牌',
    hungForGood: (clock) => `${clock} 确认仍挂牌，今天不会摘牌了`,
    liftWindow: (from, to) => `请勿打扰房摘牌只在 ${from} 到 ${to} 之间`,
    lifted: '已摘牌',
    mess: (mess, minutes) => `${mess} ${minutes} 分钟`,
    workDone: (done, total) => `已做 ${done}/${total} 分钟`,
    done: (clock) => `${clock} 完成`,
    // 开过门的在已知信息后面换一行接上房间描述（多数浏览器的提示框认换行）。
    summary: (room, kind, clue, facts, description) => {
      const head = facts.length === 0 ? `${room} ${kind} ${clue}` : `${room} ${kind} ${clue}：${facts.join('，')}`;
      return description === null ? head : `${head}\n${description}`;
    },
    pick: (room) => `预览去 ${room} 打扫`,
  },

  cart: {
    title: '布草车',
    count: (left, capacity) => `${left}/${capacity}`,
    label: (left, capacity) => `布草车剩 ${left} 份，共 ${capacity} 格`,
    use: (count) => `这一步用 ${count} 份`,
    refill: (count) => `补货补回 ${count} 份`,
  },

  actions: {
    label: '动作',
    restock: '补货',
    call: '打给主管',
    break: '休息',
    wait: '等待',
    finish: '收工还车',
  },

  preview: {
    label: '动作预览',
    hint: '点房间或下面的按钮，先看代价，确认以后才执行',
    opened: (room, description) => `${room} 开门看到：${description}`,
    refused: (room, comeBackAt) => `${room} 客人在房里，说 ${comeBackAt} 以后再来`,
    called: (departed, lifted) => {
      const news = [
        ...(departed.length > 0 ? [`${departed.join('、')} 已退`] : []),
        ...(lifted.length > 0 ? [`${lifted.join('、')} 已摘牌`] : []),
      ];
      return news.length === 0 ? '主管报：没有新的已退房间，也没有新摘牌的请勿打扰房' : `主管报：${news.join('，')}`;
    },
    restocked: (clock, cart) => `${clock} 补完货，车里 ${cart} 份`,
    rested: (clock) => `${clock} 休息完`,
    noticed: (rooms) => `在门口看到 ${rooms.join('、')} 摘牌了`,
    vipInTime: (room, deadline, early) =>
      early > 0 ? `贵宾房 ${room} 做完了，比 ${deadline} 的时限早 ${early} 分钟` : `贵宾房 ${room} 做完了，正好赶上 ${deadline} 的时限`,
    doneAll: (total, unsure, forGood, back) => {
      const parts = [unsure.length === 0 && forGood.length === 0 ? `${total} 间都做完了` : '能做的都做完了'];
      if (unsure.length > 0) parts.push(`${unsure.join('、')} 还不知道摘牌`);
      if (forGood.length > 0) parts.push(`${forGood.join('、')} 今天不会摘牌了`);
      const head = parts.join('，');
      return back === null ? head : `${head}；${back}`;
    },
    backNow: (walk, end) => `现在收工的话，走回服务间 ${walk} 分钟，${end} 还完车`,
    backForced: (walk, end) => `走回服务间 ${walk} 分钟，${end} 还完车`,
    breakFirst: '还没休息，休息过才能收工',
    ended: (clock) => `${clock} 还完车，班次结束`,
    service: (room) => `去 ${room} 打扫`,
    restock: '回服务间补货',
    call: '打给主管',
    break: '回服务间休息',
    wait: '原地等待',
    finish: '收工还车',
    walk: (minutes, clock) => (minutes === 0 ? `就在这里，${clock} 开始` : `步行 ${minutes} 分钟，${clock} 到`),
    cleaning: (from, to) => (from === to ? `打扫 ${from} 分钟` : `打扫 ${from} 到 ${to} 分钟`),
    resume: (done) => `接着做，已经做了 ${done} 分钟`,
    finishAt: (from, to) => (from === to ? `${from} 做完` : `${from} 到 ${to} 之间做完`),
    cutMaybe: (clock) => `可能在 ${clock} 前做不完，做不完就停在 ${clock}`,
    cutSure: (clock) => `${clock} 前做不完，到 ${clock} 停下`,
    mayBeRefused: (clock) => `还没敲过门，客人可能在房里：在的话 ${clock} 敲完门这一步就结束，客人会说几点以后再来`,
    breakNextSure: (clock) => `这一步 ${clock} 前结束不了，还没休息，接下来只能休息`,
    breakNextMaybe: (clock) => `这一步可能 ${clock} 前结束不了，那样接下来只能休息`,
    linen: (used, left) => `用 ${used} 份布草，车里剩 ${left} 份`,
    noLinen: '接着做不再用布草',
    vip: '贵宾',
    rush: '催房',
    onTime: (kind, clock) => `赶得上 ${clock} 的${kind}时限`,
    maybeLate: (kind, clock) => `可能赶不上 ${clock} 的${kind}时限`,
    late: (kind, clock) => `赶不上 ${clock} 的${kind}时限`,
    restockPlan: (clock, capacity) => `${clock} 补完，车里补满 ${capacity} 份`,
    callPlan: (clock) => `${clock} 挂断，主管报这一刻已退的房间和已摘牌的请勿打扰房`,
    breakPlan: (start, end) => `${start} 开始休息，${end} 休息完`,
    breakRule: '每班必须休息一次，休息过才能收工',
    waitPlan: (minutes, clock) => `等 ${minutes} 分钟，到 ${clock}`,
    waitPick: '等几分钟',
    finishPlan: (clock) => `${clock} 还完车，下班`,
    forced: (clock) => `${clock} 已过，这是强制下班`,
    finishHung: (rooms, penalty) =>
      `${rooms.join('、')} 还不知道摘牌：不挡收工；收工时已经摘牌却没做的，每间罚 ${penalty} 分钟`,
    finishForGood: (rooms) => `${rooms.join('、')} 今天不会摘牌了：不挡收工，也不算没做完`,
    cannot: '做不了：',
    cannotForGood: (room) => `${room} 挂着请勿打扰，今天不会摘牌了`,
    confirm: '确认',
    cancel: '取消',
  },

  illegal: {
    ended: '班次已经结束',
    mustRespond: '有事件要先回应',
    noSuchOption: (option) => `没有选项 ${option}`,
    afterHardStop: (hardStop) => `${hardStop} 已过，只能收工还车`,
    mustBreak: (breakLatest) => `${breakLatest} 起还没休息，现在只能休息`,
    restockTooLate: (hardStop) => `来不及在 ${hardStop} 前补完货`,
    callTooLate: (hardStop) => `来不及在 ${hardStop} 前打完电话`,
    breakAlreadyTaken: '已经休息过了',
    breakTooEarly: (breakEarliest, arrival) => `${breakEarliest} 以后才能休息，现在去服务间 ${arrival} 就到了`,
    badWait: (limit) => `每次等 1 到 ${limit} 分钟`,
    noPrompt: '现在没有要回应的事件',
    unknownAction: '没有这种动作',
    noSuchRoom: (room) => `没有房间 ${room}`,
    roomDone: (room) => `${room} 已经做完了`,
    notFlagged: (room) => `${room} 还没报已退，先打给主管问问`,
    dndNotLifted: (room) => `${room} 挂着请勿打扰，还不知道摘牌：打给主管问问，或者路过它门口能看到`,
    cannotReachInTime: (room, hardStop) => `来不及在 ${hardStop} 前赶到 ${room} 门口`,
    comeBackLater: (room, comeBackAt, arrival) => `${room} 的客人说 ${comeBackAt} 以后再来，现在出发 ${arrival} 就到了`,
    linenShort: (room, needed, cart) => `布草不够：${room} 要 ${needed} 份，车里只剩 ${cart} 份`,
    breakNotTaken: '还没休息，不能收工',
    roomsLeft: (rooms) => `还有房间没做完：${rooms.join('、')}`,
  },

  link: {
    copy: '复制链接',
    copied: '已复制，别人打开这个链接就是同一个班次',
    copyFailed: '没能自动复制，请从地址栏或浏览器的菜单里复制网址',
  },

  challenge: {
    copy: '复制挑战',
    copied: '已复制挑战，发给朋友，打开链接就是同一班',
    copyFailed: '没能自动复制，请从地址栏或浏览器的菜单里复制网址，再写上你的成绩',
    text: (tier, finish, novice, oracle, play, href) =>
      `${TITLE}，${tier}：${
        play > 1 ? `我第 ${play} 次玩这一班（练习），等效下班时间 ${finish}` : `我的等效下班时间是 ${finish}`
      }，${novice}，${oracle}。新手只挑最近的房间，全知事先知道一切。同一班，你来试试：${href}`,
  },

  shortcuts: {
    confirm: '也可以按 Enter',
    cancel: '也可以按 Esc',
  },

  settlement: {
    title: '结算',
    open: '看结算',
    back: '回到班次',
    you: '你',
    novice: '新手',
    oracle: '全知',
    ahead: (minutes) => `比新手早 ${minutes} 分钟`,
    behind: (minutes) => `比新手晚 ${minutes} 分钟`,
    even: '和新手一样',
    headline: (you, novice, oracle) => `等效下班时间：你 ${you}，新手 ${novice}，全知 ${oracle}`,
    regretBehind: (minutes) => `离全知还差 ${minutes} 分钟`,
    regretEven: '和全知一样',
    regretAhead: (minutes) => `比全知还早 ${minutes} 分钟`,
    formula: '等效下班时间是还完车的时刻加上罚时，越早越好',
    noviceAbout: '新手和你看到的一样多，每一步都去最近的、看起来能进的房间，不看线索，也不看时限',
    oracleAbout:
      '全知事先知道每间房的真相（几点退房、客人几点出门、房里多乱、几点摘牌），从开工排了一份计划照做。它是搜出来的近似最好成绩，不一定最好',
    tableLabel: '成绩',
    returned: '还完车',
    forced: (hardStop) => `${hardStop} 起强制下班`,
    penaltyKind: { vipLate: '贵宾超时', rushLate: '催房超时', unfinished: '没做完的房间' },
    penalty: (minutes) => `罚 ${minutes} 分钟`,
    penaltyRooms: (rooms) => rooms.join('、'),
    noPenalty: '没有',
    penalties: '罚时',
    unfinishedNote: '没做完的房间按真相算：收工时已经摘牌的请勿打扰房，你不知道也算',
    hungNote: (rooms) => `${rooms.join('、')} 到你收工时还挂着请勿打扰，不算没做完`,
    equivalentFinish: '等效下班时间',
    walked: '步行',
    minutes: (minutes) => `${minutes} 分钟`,
    hindsightTitle: '事后看',
    pending: '正在算……',
    hindsightFailed: '事后看没算出来。',
    hindsightIntro: '拿全知那时的打算比，这几步亏得最多。全知知道真相，所以这里面有运气。',
    moment: (clock, did, loss) => `${clock} ${did}，亏 ${loss} 分钟`,
    did: {
      cleaned: (room) => `去做 ${room}`,
      interrupted: (room, hardStop) => `去做 ${room}，到 ${hardStop} 没做完`,
      knocked: (room) => `敲 ${room} 的门被拒`,
      restock: '回去补货',
      call: '打给主管',
      break: '去休息',
      wait: (until) => `等到 ${until}`,
      finish: '收工还车',
      respond: '回应事件',
    },
    adviceNow: (plan, then) => (then === null ? `全知那时会${plan}` : `全知那时会${plan}，再去做 ${then}`),
    adviceLater: (clock, plan, then) =>
      then === null ? `全知会等到 ${clock} 再${plan}` : `全知会等到 ${clock} 再${plan}，然后去做 ${then}`,
    would: {
      service: (room) => `去做 ${room}`,
      restock: '补货',
      call: '打给主管',
      break: '去休息',
      finish: '收工还车',
      respond: '回应事件',
    },
    refusal: (clock, room, loss) => (loss > 0 ? `${clock} 去敲 ${room}（亏 ${loss} 分钟）` : `${clock} 去敲 ${room}（没亏）`),
    refusals: (items) => `敲门被拒是碰运气（全知事先知道客人在不在）：${items.join('、')}。`,
    nothingToBlame: '事后看也挑不出亏的地方。',
    messier: (minutes) => `这一班房里比按客人类型估的乱，一共多打扫 ${minutes} 分钟，谁来做都一样。`,
    tidier: (minutes) => `这一班房里比按客人类型估的整洁，一共少打扫 ${minutes} 分钟，谁来做都一样。`,
    messAsUsual: '这一班房里乱不乱，和按客人类型估的差不多。',
    routeTitle: '轨迹图',
    routeLabel: {
      both: (rival) => `轨迹图：你和${rival}这一班的路线`,
      you: '轨迹图：你这一班的路线',
      rival: (rival) => `轨迹图：${rival}这一班的路线`,
    },
    rivalLabel: '和谁比',
    shownLabel: '看哪条路线',
    shownBoth: '两条都看',
    shownYou: '只看你',
    shownRival: (who) => `只看${who}`,
    line: (who) => `${who}的路线`,
    knot: '打扫，数字是第几间',
    cut: (hardStop) => `${hardStop} 停下，没做完`,
    cross: '敲门被拒',
    wait: '等待，越大等得越久',
    knotTitle: (who, room, from, to) => `${who} ${from} 到 ${to} 打扫 ${room}`,
    cutTitle: (who, room, from, to) => `${who} ${from} 开始打扫 ${room}，${to} 停下，没做完`,
    crossTitle: (who, room, clock) => `${who} ${clock} 敲 ${room} 的门被拒`,
    waitTitle: (who, minutes) => `${who}在这里一共等了 ${minutes} 分钟`,
    replay: '再玩这一局',
    newShift: '换一局',
    home: '回首页',
  },

  records: {
    title: '你的记录',
    firstPlay: '这是你第一次玩完这一班，这次的成绩算数；再玩算练习。',
    staleFirst: '你在旧版本玩过这一班，后来规则或班次改过，那时的成绩不拿来比。这是改过以后你第一次玩完，这次的成绩算数；再玩算练习。',
    practice: (play, first) => `这是你第 ${play} 次玩完这一班，算练习；算数的是第一次，等效下班时间 ${first}。`,
    newBest: (best, bestPlay, minutes) => `你在这一班原来最好的是第 ${bestPlay} 次，${best}；这次早 ${minutes} 分钟，是新的最好。`,
    tieBest: (best, bestPlay) => `你在这一班最好的是第 ${bestPlay} 次，${best}；这次一样早。`,
    belowBest: (best, bestPlay, minutes) => `你在这一班最好的是第 ${bestPlay} 次，${best}；这次晚 ${minutes} 分钟。`,
    local: '成绩只存在这个浏览器里，换个浏览器或者清除网站数据就没了。',
    notSaved: '这个浏览器没能存下这次的成绩，下次打开不记得。',
    homeShift: (plays, first, best) =>
      plays === 1
        ? `你玩过这一班，等效下班时间 ${first}；再玩算练习。`
        : `你玩过这一班 ${plays} 次：第一次等效下班时间 ${first}，最好的一次 ${best}；再玩算练习。`,
    homeStale: '你在旧版本玩过这一班，后来规则或班次改过，那时的成绩不拿来比；这次玩完的成绩算数。',
    homeLast: (tier, finish, novice, oracle) => `上次（${tier}）：等效下班时间 ${finish}，${novice}，${oracle}。`,
  },

  home: {
    facts: {
      floors: { term: '楼层', text: (floors) => floors.join('、') },
      rooms: { term: '房间', text: (rooms) => `${rooms} 间` },
      clockIn: { term: '接班', text: (clock) => clock },
      clockOut: { term: '下班', text: () => '推车回服务间' },
    },
    intro:
      '哪间退了房、客人在不在、房里有多乱，开工时都不知道。先做哪间、什么时候打给主管、门敲不敲，都由你排。下了班，拿成绩和一个只挑最近房间的新手比。',
    pickTitle: '难度',
    tierNote: (capacity, vips, leaveDelay, moreInRoom) =>
      [
        `布草车 ${capacity} 份`,
        `${vips} 间贵宾`,
        ...(leaveDelay > 0 ? [`客人出门晚 ${leaveDelay} 分钟`] : []),
        ...(moreInRoom ? ['开工时在房里的客人更多'] : []),
      ].join('，'),
    start: '开工',
  },

  guide: {
    title: '怎么玩',
    timeTitle: '一班的时间',
    start: '接班',
    lateCheckout: '延迟退房',
    vip: '贵宾时限',
    targetFinish: '目标下班',
    hardStop: '只能收工',
    lateCheckoutLong: '延迟退房的客人走',
    restBand: (from, minutes) => `${from} 以后可以休息，每班一次，${minutes} 分钟`,
    restFrom: (minutes) => `以后可以休息，每班一次，${minutes} 分钟`,
    liftBand: (from, to) => `${from} 到 ${to} 请勿打扰可能摘牌`,
    liftFrom: '请勿打扰房开始可能摘牌',
    liftTo: '请勿打扰不会再摘牌',
    breakLatest: '还没休息，就只能先去休息',
    roomsTitle: '三种房间',
    departure: (callMinutes, lateCheckout, min, max, linen) =>
      `打给主管，说退了才能进，一通电话 ${callMinutes} 分钟。写着延迟退房的，客人 ${lateCheckout} 才走，过了点也要问。打扫 ${min} 到 ${max} 分钟，用 ${linen} 份布草。`,
    stayover: (refusedMinutes, min, max, linen) =>
      `直接去敲门。客人在就会说几点以后再来，被拒算 ${refusedMinutes} 分钟。打扫 ${min} 到 ${max} 分钟，用 ${linen} 份布草。`,
    dnd: '摘了牌才能进，打电话问，或者路过门口看。摘了牌就当续住房做；收工时还挂着牌，不算没做完。',
    stayClue: (inRoom, from, to, mess) => {
      const leave = from === null ? `${to} 前出门` : `${from} 到 ${to} 出门`;
      if (inRoom <= 0) return `开工前都已出门；房里${mess}`;
      if (inRoom >= 100) return `开工时都在房里，${leave}；房里${mess}`;
      return `开工时${tenthsOf(inRoom)}在房里，在的话 ${leave}；房里${mess}`;
    },
    departureClue: (mess) => `房里${mess}`,
    messLean: { tidier: '偏整洁', usual: '不太乱', messier: '偏乱', messy: '常常很乱' },
    sameClues: '客人类型同续住房',
    notesTitle: '须知',
    cleaning: { term: '打扫', text: () => '多久看房里多乱，开了门才知道；任务单上的客人类型能看出个大概，见三种房间。' },
    linen: {
      term: '布草',
      text: (capacity, restockMinutes) => `车上最多 ${capacity} 份，不够了回服务间补，一次 ${restockMinutes} 分钟。`,
    },
    walking: { term: '走路', text: (liftMinutes) => `换楼层坐电梯，一趟 ${liftMinutes} 分钟。点了房间，预览会写走几分钟。` },
    servicePoint: { term: '服务间', text: (floor) => `在 ${floor} 楼电梯旁，补货、休息、还车都在这里。没休息过不能收工。` },
    score: {
      term: '成绩',
      text: (vipLate, unfinished) =>
        `还完车的时刻加罚时，越早越好：贵宾房超时每间罚 ${vipLate} 分钟，收工时没做完的每间罚 ${unfinished} 分钟。`,
    },
    controls: {
      term: '操作',
      text: () => '先看预览，按“确认”才算数，键盘上 Enter 确认、Esc 取消；确认了不能撤销，刷新页面就从头再来。',
    },
  },

  descriptions: zhDescriptions,
};
