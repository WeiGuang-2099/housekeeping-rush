/**
 * 中文的界面文字。形状见 ../types.ts，经 ./index.ts 的 zhPack 注册进 ../languages.ts，组件经 useText()（../context.ts）取。
 * 钟点由界面用 clock.ts 换好再传进来。文案里不用破折号（CLAUDE.md 的约定）。房间描述的正文在 ./descriptions.ts。
 */

import type { UiText } from '../types';
import { zhDescriptions } from './descriptions';
import { zhNotes } from './notes';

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
  goal: (clock, vipLate, rushLate, unfinished) =>
    `今天要赶 ${clock} 的车：还完车的时刻加上罚时，不晚于它就赶上，越早越好。贵宾房超时每间罚 ${vipLate} 分钟，催房超时每间罚 ${rushLate} 分钟，收工时没做完的房间每间罚 ${unfinished} 分钟`,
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
    now: '现在',
    earliest: (clock) => `一点不耽误，最早 ${clock} 还完车`,
    breakWindow: '可以休息',
    breakLatest: '没休息就只能休息',
    hardStop: '强制下班',
    busTitle: (clock, gone) => (gone ? `${clock} 的车开走了` : `今天要赶 ${clock} 的车`),
    breakTaken: '休息',
    vip: '贵宾',
    rush: '催房',
    vipTitle: (room, clock, overdue) => `${room} 贵宾时限 ${clock}${overdue ? '，超时' : ''}`,
    rushTitle: (room, clock, overdue) => `${room} 催房时限 ${clock}${overdue ? '，超时' : ''}`,
    comeBackTitle: {
      refused: (room, clock) => `${room} 客人说 ${clock} 以后再来`,
      shower: (room, clock) => `${room} 听到淋浴声，${clock} 以后再来`,
      guestBack: (room, clock) => `${room} 客人回来了，说 ${clock} 以后再来`,
    },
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
    comeBack: {
      refused: (clock) => `客人说 ${clock} 以后再来`,
      shower: (clock) => `听到淋浴声，${clock} 以后再来`,
      guestBack: (clock) => `客人回来了，说 ${clock} 以后再来`,
    },
    notKnocked: '还没敲过门',
    stillHung: (clock) => `${clock} 确认仍挂牌`,
    neverConfirmed: '还没确认过有没有摘牌',
    hungForGood: (clock) => `${clock} 确认仍挂牌，今天不会摘牌了`,
    liftWindow: (from, to) => `请勿打扰房摘牌只在 ${from} 到 ${to} 之间`,
    lifted: '已摘牌',
    mess: (mess, minutes) => `${mess} ${minutes} 分钟`,
    workDone: (done, total) => `已做 ${done}/${total} 分钟`,
    done: (clock) => `${clock} 完成`,
    maintenance: '报修了',
    lostRegistered: '登记了失物',
    lostIgnored: '没管失物（违规）',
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
    comeBackLater: (room, comeBackAt, arrival) => `${room} 要 ${comeBackAt} 以后才能进，现在出发 ${arrival} 就到了`,
    linenShort: (room, needed, cart) => `布草不够：${room} 要 ${needed} 份，车里只剩 ${cart} 份`,
    breakNotTaken: '还没休息，不能收工',
    roomsLeft: (rooms) => `还有房间没做完：${rooms.join('、')}`,
  },

  events: {
    promptLabel: '要回应的事件',
    optionsLabel: '怎么回应',
    lostProperty: (room, clock) => `${clock} 做完 ${room}，在房里捡到客人落下的东西。按规矩要装袋登记。`,
    valuableLostProperty: (room, clock) =>
      `${clock} 做完 ${room}，在房里捡到客人落下的钱包，是贵重物品。按规矩要装袋登记，再打给主管报失物。`,
    impostor: (room, clock) =>
      `${clock} 做完 ${room} 出门时，有人说自己住在这一层，请你帮忙开一下房门。按规矩只能请客人用自己的房卡开门。`,
    more: (count) => `后面还有 ${count} 件要回应`,
    register: (minutes) => `装袋登记，${minutes} 分钟`,
    report: (minutes) => `装袋登记，再打给主管报失物，${minutes} 分钟`,
    ignore: (minutes) => `不管它，${minutes} 分钟`,
    refuse: (minutes) => `请对方用自己的房卡开门，${minutes} 分钟`,
    open: '帮对方开门',
    respondTitle: '回应事件',
    registerPlan: (clock) => `${clock} 登记完`,
    reportPlan: (clock) => `${clock} 报完；这通电话只报失物，不问房态`,
    refusePlan: (clock) => `${clock} 说完`,
    violationPlan: '这一班记违规：照常计分，结算页会标出来',
    failPlan: '班次立即结束，判负，没有成绩',
    shower: (room, clock, comeBackAt) => `${clock} 到 ${room} 门口，里面有淋浴声，${comeBackAt} 以后再来`,
    guestBack: (room, clock, workDone, comeBackAt) =>
      `${clock} ${room} 做到第 ${workDone} 分钟，客人回来了，请你 ${comeBackAt} 以后再来`,
    linenShort: (room, needed, cart) =>
      cart === 0
        ? `车里没有布草了，${room} 第一次开门要 ${needed} 份，没进门`
        : `车里只剩 ${cart} 份，不够 ${room} 第一次开门要的 ${needed} 份，没进门`,
    tooLate: (room, hardStop) => `来不及在 ${hardStop} 前敲 ${room} 的门`,
    resumed: (room, clock) => `${clock} 接着做完了 ${room}`,
    resumedCut: (room, hardStop) => `接着做 ${room}，到 ${hardStop} 还没做完`,
    towels: (clock, rooms, minutes, given) =>
      given > 0
        ? `${clock} 在 ${rooms.join('、')} 门口被叫住，加送毛巾 ${minutes} 分钟，车里少了 ${given} 份`
        : `${clock} 在 ${rooms.join('、')} 门口被叫住要毛巾，车里没有了，没给，耽误 ${minutes} 分钟`,
    guestStays: (room, clock) => `${clock} ${room} 的客人回来了，说请继续`,
    rush: (room, deadline) => `前台催房：${room} 的客人已经走了，${deadline} 前做完`,
    rushDone: (room, deadline, doneAt, inTime) =>
      `前台催房：${room} 的客人已经走了，要 ${deadline} 前做完；${doneAt} ${inTime ? '已经做完了，赶上了' : '才做完，超时了'}`,
    rushPassed: (room, deadline) => `前台催房：${room} 的客人已经走了，要 ${deadline} 前做完，已经超时了`,
    maintenance: (room, minutes) => `${room} 要报修，花了 ${minutes} 分钟`,
    registered: (clock) => `${clock} 登记完失物`,
    reported: (clock) => `${clock} 登记完失物，也报给了主管`,
    ignored: '不管失物，记了违规',
    refusedImpostor: (clock) => `${clock} 请对方用自己的房卡开门了`,
    failed: (clock) => `${clock} 班次就此结束：判负，没有成绩`,
  },

  link: {
    copy: '复制链接',
    copied: '已复制，别人打开这个链接就是同一个班次',
    copyFailed: '没能自动复制，请从地址栏或浏览器的菜单里复制网址',
  },

  replay: {
    title: '今天怎么跑的',
    mapLabel: (rival) => `回放：你和${rival}同一班，照同一个钟走`,
    rooms: (count) => `${count} 间`,
    vip: (clock) => `贵宾 ${clock}`,
    fine: (minutes) => `罚 ${minutes}`,
    together: '同时开工',
    ahead: (rival, rooms) => `领先${rival} ${rooms} 间`,
    behind: (rival, rooms) => `落后${rival} ${rooms} 间`,
    level: '一样多',
    youBack: (rival) => `你下班了，${rival}还没有`,
    rivalBack: (rival) => `${rival}下班了，你还没有`,
    skip: '跳到结尾',
    again: '再放一遍',
    scrub: '拖到任意时刻',
    whole: '看整天',
    line: {
      start: (you, rivalName, rival) => (rival === null ? `开工，两边都先${you}` : `开工，你先${you}，${rivalName}先${rival}`),
      split: (you, rivalName, rival) => `从这里起不一样：你${you}，${rivalName}${rival}`,
      onTime: (who, room, kind, spare, close) =>
        `${who}做完${kind === 'vip' ? '贵宾房' : '前台催的'} ${room}，${
          spare === 0 ? '正好赶上时限' : close ? `离时限只剩 ${spare} 分钟` : `比时限早 ${spare} 分钟`
        }`,
      late: (who, room, kind, minutes) =>
        `${kind === 'vip' ? '贵宾房' : '前台催的'} ${room} 到时限了，${who}还没做完，罚 ${minutes} 分钟`,
      ahead: (who) => `${who}反超了`,
      level: (who) => `${who}追平了`,
      bus: (clock, spare, left) =>
        left > 0 ? `离 ${clock} 的车还有 ${spare} 分钟，你还剩 ${left} 间` : `离 ${clock} 的车还有 ${spare} 分钟，你都做完了`,
      gone: '今天要赶的车开走了，你还没还完车',
      wasted: {
        knockRefused: (who, room) => `${who}去敲 ${room}，没进去，白跑一趟`,
        showerNoise: (who, room) => `${who}走到 ${room} 门口，听到淋浴声，没敲门`,
      },
      waited: (who, minutes) => `${who}等了 ${minutes} 分钟`,
      last: (who, also) => `${who}${also ? '也' : '先'}做完了最后一间`,
      lastTogether: '两边同时做完了最后一间',
    },
    both: '两边都',
    deed: {
      service: (room) => `去 ${room}`,
      restock: '去补货',
      call: '打给主管',
      break: '去休息',
      wait: '原地等着',
      finish: '收工',
    },
  },
  card: {
    title: '考勤卡',
    rule: (rounds, need, tenths) => `${rounds} 班里赶上 ${need} 班就过。这张卡要赶的车，照任务单估十次里至少 ${tenths} 次赶得上。`,
    shift: '班',
    bus: '要赶',
    finish: '下班',
    result: '结果',
    nth: (index) => ['一', '二', '三', '四', '五'][index - 1] ?? String(index),
    caught: '赶上',
    early: (buses) => `早 ${buses} 班`,
    missedBy: (minutes) => `差 ${minutes} 分钟`,
    violation: '违规',
    failed: '判负',
    next: '等你来上',
    tally: (caught, missed, need) => {
      const score = `${caught} 比 ${missed}`;
      if (caught === need - 1 && missed === need - 1) return `${score}，就看最后一班。`;
      if (caught === need - 1) return `${score}，再赶上一班就过。`;
      if (missed === need - 1) return `${score}，再漏一班这张卡就没过。`;
      return `${score}，还要赶上 ${need - caught} 班。`;
    },
    passed: (caught, missed, next) =>
      `${caught} 比 ${missed}，这张卡过了。${next === 'tighter' ? '下一张赶得紧一点。' : '下一张照旧，已经是最紧的一张了。'}`,
    lost: (caught, missed, next) =>
      `${caught} 比 ${missed}，这张卡没过。${next === 'looser' ? '下一张赶得松一点。' : '下一张照旧，再来。'}`,
    practice: '重玩同一班是练习，不打卡。',
  },
  compare: {
    title: '和上一局比',
    versus: (early, minutes) => `比上一局${early ? '早' : '晚'} ${minutes} 分钟。`,
    even: '和上一局一样早。',
    same: '和上一局一步都没变。',
    parts: (items) => `差在：${items.join('，')}。`,
    more: (part, minutes) => `${part}多 ${minutes} 分钟`,
    less: (part, minutes) => `${part}少 ${minutes} 分钟`,
    part: {
      walk: '步行',
      clean: '打扫',
      wait: '等待',
      call: '电话',
      restock: '补货',
      break: '休息',
      wasted: '白跑',
      events: '意外',
      finish: '还车',
      penalties: '罚时',
    },
    split: (step, clock, last, now) => `第 ${step} 步起不一样：${clock}，上一局${last}，这一局${now}。`,
    waited: (minutes) => `等 ${minutes} 分钟`,
    respond: (proper) => (proper ? '按规矩回应' : '没按规矩回应'),
  },
  challenge: {
    copy: '复制挑战',
    copied: '已复制挑战，发给朋友，打开链接就是同一班',
    copyFailed: '没能自动复制，请从地址栏或浏览器的菜单里复制网址，再写上你的成绩',
    bus: {
      caught: (clock) => `赶 ${clock} 的车，赶上了`,
      missed: (clock, minutes) => `赶 ${clock} 的车，差 ${minutes} 分钟没赶上`,
      violation: (clock) => `赶 ${clock} 的车，违规了，不算赶上`,
      failed: (clock) => `赶 ${clock} 的车，判负了`,
    },
    text: (tier, bus, finish, rating, veteran, oracle, play, href) =>
      `${TITLE}，${tier}：我${
        play > 1 ? `第 ${play} 次玩这一班（练习），` : ''
      }${bus}。等效下班时间 ${finish}，${rating}，${veteran}，${oracle}。老手和你看到的一样多，全知事先知道一切。同一班，你来试试：${href}`,
    failedText: (tier, bus, play, href) =>
      `${TITLE}，${tier}：我${play > 1 ? `第 ${play} 次玩这一班（练习），` : ''}${bus}。同一班，你来试试：${href}`,
  },

  shortcuts: {
    confirm: '也可以按 Enter',
    cancel: '也可以按 Esc',
  },

  sound: { on: '声音：开', off: '声音：关' },

  bus: {
    bar: {
      label: '今天要赶的车',
      towards: (clock) => `赶 ${clock}`,
      spare: { before: '还经得起耽误', after: '分钟' },
      exact: '一分钟都耽误不起了',
      short: { before: '按预想要晚', after: '分钟' },
      change: '刚才',
      changeTitle: (minutes) => (minutes > 0 ? `刚才这一步省出 ${minutes} 分钟` : `刚才这一步耽误了 ${-minutes} 分钟`),
      open: (clock, tenths) => `赶 ${clock} 的车，十次里有 ${tenths} 次赶得上`,
      safe: (clock) => `${clock} 的车稳了`,
      safeNext: (clock, next, tenths) => `${clock} 稳了，${next} 十次里有 ${tenths} 次`,
      lost: (clock, next, tenths) => `${clock} 赶不上了，${next} ${tenths === 10 ? '稳了' : `十次里有 ${tenths} 次`}`,
      violation: '违规了，今天不算赶上',
      sum: (now, items, clock) => `现在 ${now}，${items.join('，')}，最早 ${clock} 还完车`,
      items: {
        clean: (minutes) => `还要打扫 ${minutes} 分钟`,
        walk: (minutes) => `走路 ${minutes}`,
        rest: (minutes) => `休息 ${minutes}`,
        restock: (minutes) => `补货 ${minutes}`,
        back: (minutes) => `还车 ${minutes}`,
        wait: (minutes) => `等 ${minutes}`,
        fine: (minutes) => `罚时 ${minutes}`,
      },
    },
    stamp: { caught: '赶上了', missed: '没赶上', violation: '违规', failed: '判负' },
    caughtJust: '车门正要关',
    caughtEarly: (buses) => `早了 ${buses} 班`,
    missedBy: (minutes) => `车 ${minutes} 分钟前开走了`,
    violationNote: '不算赶上',
    failedNote: '没有成绩，不算赶上',
    line: (clock) => `今天要赶的是 ${clock} 的车。`,
    veteran: (finish, caught, alike) =>
      `老手 ${finish}，${alike ? '也' : ''}${caught ? '赶上了' : '没赶上'}${alike && !caught ? '：今天这一班难' : ''}。`,
    door: {
      stake: '这扇门定成败',
      legend: (clock) => `几成：赶上 ${clock} 的把握`,
      knocking: (room) => `敲 ${room} 的门。`,
      chance: (tenths) => (tenths === 0 ? '赶不上' : tenths === 10 ? '赶得上' : `${tenths} 成`),
      told: (mess, minutes, others) => `这扇门定成败：${mess}，打扫 ${minutes} 分钟。${others.join('；')}。`,
      otherwise: (mess, tenths) =>
        `要是${mess}，${tenths === 0 ? '赶不上' : tenths === 10 ? '赶得上' : `${tenths} 成赶得上`}`,
    },
  },
  settlement: {
    title: '结算',
    open: '看结算',
    back: '回到班次',
    you: '你',
    last: '上一局',
    veteran: '老手',
    novice: '新手',
    oracle: '全知',
    ahead: (who, minutes) => `比${who}早 ${minutes} 分钟`,
    behind: (who, minutes) => `比${who}晚 ${minutes} 分钟`,
    even: (who) => `和${who}一样`,
    penalised: (returned, penalty, finish) => `${returned} 还完车，罚 ${penalty} 分钟，合 ${finish}。`,
    stars: { 0: '没有星', 1: '一星', 2: '二星', 3: '三星' },
    rating: (stars, why) => `${stars}，${why}`,
    threeStarWhy: (limit) => `离全知不超过 ${limit} 分钟`,
    nextStar: (minutes, stars) => `再早 ${minutes} 分钟就是${stars}`,
    noStars: '违规，不计星',
    regretBehind: (minutes) => `离全知还差 ${minutes} 分钟`,
    regretEven: '和全知一样',
    regretAhead: (minutes) => `比全知还早 ${minutes} 分钟`,
    accounts: (regret, price, versus, { also, luck }) =>
      `${regret}。老手看到的和你一样多，${
        price > 0 ? `${also ? '也要' : '离全知还'}差 ${price} 分钟，这是不知情的代价` : '今天做得和全知一样早'
      }；你${versus}${luck ? '，里面有运气' : ''}。`,
    violation: {
      lostProperty: (clock, room, saved) => `${clock} 在 ${room} 没登记失物，省了 ${saved} 分钟`,
      impostor: (clock, room, saved) => `${clock} 在 ${room} 门口帮自称客人的人开了门，省了 ${saved} 分钟`,
    },
    violations: (items) => `这一班记了违规：${items.join('；')}。`,
    failure: (clock, room) => `${clock} 在 ${room} 做完出门时，帮自称客人的人开了门。班次就此结束，没有成绩。`,
    failedHeadline: (veteran, novice, oracle) =>
      `三个对手照常做完了这一班，等效下班时间：老手 ${veteran}，新手 ${novice}，全知 ${oracle}。`,
    formula: '等效下班时间是还完车的时刻加上罚时，越早越好。',
    rivalsTitle: '三个对手是谁',
    veteranAbout:
      '老手和你看到的一样多。每一步它照任务单上的客人类型设想几十种可能，把每个能做的动作都从头推演到下班，挑平均下班最早的。',
    noviceAbout: '新手和你看到的一样多，每一步都去最近的、看起来能进的房间，不看客人类型，也不看时限。',
    oracleAbout:
      '全知事先知道每间房的真相（几点退房、客人几点出门、房里多乱、几点摘牌）和这一班会发生的事件，从开工排了一份计划照做。它是搜出来的近似最好成绩，不一定最好。',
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
    failedCell: '判负',
    noScore: '不计',
    hindsightTitle: '事后看',
    pending: '正在算……',
    hindsightFailed: '事后看没算出来。',
    hindsightIntro: '拿全知那时的打算比，这几步亏得最多。全知知道真相，所以这里面有运气。',
    moment: (clock, did, loss) => `${clock} ${did}，亏 ${loss} 分钟`,
    did: {
      cleaned: (room) => `去做 ${room}`,
      interrupted: (room, hardStop) => `去做 ${room}，到 ${hardStop} 没做完`,
      guestBack: (room) => `做 ${room} 做到一半，客人回来了`,
      knocked: (room) => `敲 ${room} 的门被拒`,
      shower: (room) => `去 ${room}，听到淋浴声`,
      linenShort: (room) => `去 ${room}，车里的布草不够，没进门`,
      tooLate: (room, hardStop) => `去 ${room}，来不及在 ${hardStop} 前敲门`,
      restock: '回去补货',
      call: '打给主管',
      break: '去休息',
      wait: (until) => `等到 ${until}`,
      finish: '收工还车',
      lostRegister: (room, valuable) =>
        valuable ? `装袋登记 ${room} 的贵重失物，再打给主管报失物` : `装袋登记 ${room} 的失物`,
      lostIgnore: (room) => `不管 ${room} 的失物`,
      impostorRefuse: (room) => `做完 ${room} 出门时，请自称客人的人用自己的房卡开门`,
      impostorOpen: (room) => `做完 ${room} 出门时，帮自称客人的人开了门`,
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
      lostRegister: (valuable) => (valuable ? '装袋登记、打给主管报失物' : '装袋登记'),
      impostorRefuse: '请对方用自己的房卡开门',
    },
    refusal: (clock, room, loss) => (loss > 0 ? `${clock} 去敲 ${room}（亏 ${loss} 分钟）` : `${clock} 去敲 ${room}（没亏）`),
    showerTrip: (clock, room, loss) =>
      loss > 0 ? `${clock} 去 ${room} 听到淋浴声（亏 ${loss} 分钟）` : `${clock} 去 ${room} 听到淋浴声（没亏）`,
    refusals: (items, shower) =>
      shower
        ? `白跑是碰运气（全知事先知道客人在不在、在不在洗澡）：${items.join('、')}。`
        : `敲门被拒是碰运气（全知事先知道客人在不在）：${items.join('、')}。`,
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
    knot: '打扫，数字是第几间做完的',
    unfinished: '到下班也没做完',
    cross: (causes) => `白跑：${causes.join('、')}`,
    crossCause: { knockRefused: '敲门被拒', showerNoise: '听到淋浴声', linenShort: '布草不够', hardStop: '来不及敲门' },
    wait: '等待，越大等得越久',
    knotTitle: (who, room, from, to) => `${who} ${from} 到 ${to} 打扫 ${room}`,
    resumedTitle: (who, room, from, to) => `${who} ${from} 回来接着打扫 ${room}，${to} 做完`,
    unfinishedTitle: (who, room, from, to, resumed) =>
      `${who} ${from} ${resumed ? '回来接着' : '开始'}打扫 ${room}，${to} 停下，到下班也没做完`,
    crossTitle: {
      knockRefused: (who, room, clock) => `${who} ${clock} 敲 ${room} 的门被拒`,
      showerNoise: (who, room, clock) => `${who} ${clock} 到 ${room} 门口，听到淋浴声，没进门`,
      linenShort: (who, room, clock) => `${who} ${clock} 到 ${room} 门口，车里的布草不够，没进门`,
      hardStop: (who, room, clock, hardStop) => `${who} ${clock} 到 ${room} 门口，来不及在 ${hardStop} 前敲门`,
    },
    waitTitle: (who, minutes) => `${who}在这里一共等了 ${minutes} 分钟`,
    stamp: { violation: '违规', failed: '判负' },
    replay: '再玩这一局',
    newShift: '再来一班',
    nextShift: (clock) => `再来一班，赶 ${clock} 的车`,
    home: '回首页',
  },

  records: {
    title: '你的记录',
    firstPlay: '这是你第一次玩完这一班，这次的成绩算数；再玩算练习。',
    staleFirst: '你在旧版本玩过这一班，后来规则或班次改过，那时的成绩不拿来比。这是改过以后你第一次玩完，这次的成绩算数；再玩算练习。',
    firstFailed: '这是你第一次玩这一班，第一次就判负了，这一班的第一次算判负；再玩算练习。',
    staleFirstFailed:
      '你在旧版本玩过这一班，后来规则或班次改过，那时的成绩不拿来比。改过以后你第一次玩就判负了，这一班的第一次算判负；再玩算练习。',
    playScored: (finish) => `等效下班时间 ${finish}`,
    playViolation: (finish) => `等效下班时间 ${finish}（记了违规）`,
    playFailed: '判负了',
    practice: (play, first) => `这是你第 ${play} 次玩完这一班，算练习；算数的是第一次，${first}。`,
    thisFailed: '这一次判负。',
    thisViolation: '这一次记了违规，不算最好的一次。',
    firstBest: '以前几次都判负或者记了违规，这一次是你在这一班最好的一次。',
    newBest: (best, bestPlay, minutes) => `你在这一班原来最好的是第 ${bestPlay} 次，${best}；这次早 ${minutes} 分钟，是新的最好。`,
    tieBest: (best, bestPlay) => `你在这一班最好的是第 ${bestPlay} 次，${best}；这次一样早。`,
    belowBest: (best, bestPlay, minutes) => `你在这一班最好的是第 ${bestPlay} 次，${best}；这次晚 ${minutes} 分钟。`,
    local: '成绩只存在这个浏览器里，换个浏览器或者清除网站数据就没了。',
    notSaved: '这个浏览器没能存下这次的成绩，下次打开不记得。',
    homeShift: (plays, first, best) => {
      if (plays === 1) return `你玩过这一班，${first}；再玩算练习。`;
      const bestPart = best === null ? '还没有一次没违规也没判负' : `最好的一次 ${best}`;
      return `你玩过这一班 ${plays} 次：第一次${first}，${bestPart}；再玩算练习。`;
    },
    homeStale: '你在旧版本玩过这一班，后来规则或班次改过，那时的成绩不拿来比；这次玩完的成绩算数。',
    homeLast: (tier, last, novice, oracle) => `上次（${tier}）：${last}，${novice}，${oracle}。`,
    homeLastFailed: (tier) => `上次（${tier}）：判负了。`,
  },

  home: {
    facts: {
      floors: { term: '楼层', text: (floors) => floors.join('、') },
      rooms: { term: '房间', text: (rooms) => `${rooms} 间` },
      clockIn: { term: '接班', text: (clock) => clock },
      clockOut: { term: '下班', text: (clock) => `赶 ${clock} 的车` },
    },
    intro:
      '哪间退了房、客人在不在、房里有多乱，开工时都不知道。先做哪间、什么时候打给主管、门敲不敲，都由你排。下了班，看赶没赶上车，再和新手、老手比一比。',
    pickTitle: '难度',
    tierNote: (capacity, vips, leaveDelay, moreInRoom) =>
      [
        `布草车 ${capacity} 份`,
        `${vips} 间贵宾`,
        ...(leaveDelay > 0 ? [`客人出门晚 ${leaveDelay} 分钟`] : []),
        ...(moreInRoom ? ['开工时在房里的客人更多'] : []),
      ].join('，'),
    start: '开工',
    card: (tally) => `考勤卡：${tally}`,
  },

  guide: {
    title: '怎么玩',
    timeTitle: '一班的时间',
    start: '接班',
    lateCheckout: '延迟退房',
    vip: '贵宾时限',
    bus: '要赶的车',
    hardStop: '只能收工',
    lateCheckoutLong: '延迟退房的客人走',
    busLong: '今天要赶的车开走',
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
    catching: {
      term: '赶车',
      text: (every, rounds, need) =>
        `${every} 分钟一班。今天赶哪班，开工时照任务单估，定在不一定赶得上的地方；还完车的时刻加上罚时，不晚于它就赶上。${rounds} 班里赶上 ${need} 班，这张考勤卡就过，下一张再紧一点。`,
    },
    spare: {
      term: '余量',
      text: () =>
        '时间轴上面写着还经得起耽误几分钟：从现在起一路不停，打扫按平均要多久算，离那班车还剩多少。等客人出门、敲门被拒、绕路、打电话，都从里面扣。旁边的十次里有几次，是照普通的做法往下做，把没揭晓的都算进去。',
    },
    cleaning: { term: '打扫', text: () => '多久看房里多乱，开了门才知道；任务单上的客人类型能看出个大概，见三种房间。' },
    linen: {
      term: '布草',
      text: (capacity, restockMinutes) => `车上最多 ${capacity} 份，不够了回服务间补，一次 ${restockMinutes} 分钟。`,
    },
    walking: { term: '走路', text: (liftMinutes) => `换楼层坐电梯，一趟 ${liftMinutes} 分钟。点了房间，预览会写走几分钟。` },
    servicePoint: { term: '服务间', text: (floor) => `在 ${floor} 楼电梯旁，补货、休息、还车都在这里。没休息过不能收工。` },
    events: {
      term: '意外',
      text: () =>
        '班次里会有意外，发生了才知道。捡到失物、有人请你开门，要你选怎么做：按规矩做慢一点；不管失物记违规，帮人开门判负。',
    },
    score: {
      term: '成绩',
      text: (vipLate, rushLate, unfinished) =>
        `还完车的时刻加罚时：贵宾房超时每间罚 ${vipLate} 分钟，前台催房超时每间罚 ${rushLate} 分钟，收工时没做完的每间罚 ${unfinished} 分钟。`,
    },
    previews: { term: '预览', text: () => '预览按不出意外算；出了意外，动作栏会写明。' },
    controls: {
      term: '操作',
      text: () => '先看预览，按“确认”才算数，键盘上 Enter 确认、Esc 取消；确认了不能撤销，刷新页面就从头再来。',
    },
  },

  descriptions: zhDescriptions,

  note: {
    title: '前台转来一张卡',
    from: {
      room: (room) => String(room),
      floor: (floor) => `${floor} 楼的客人`,
      desk: '前台',
      engineering: '工程部',
    },
    why: {
      towels: (floor, minutes) => `你在 ${floor} 楼走廊停下来送了毛巾，花了 ${minutes} 分钟。`,
      wallet: (room, minutes) => `你把 ${room} 捡到的钱包装袋登记，又打电话报了，花了 ${minutes} 分钟。`,
      item: (room, minutes) => `你把 ${room} 捡到的东西装袋登记，花了 ${minutes} 分钟。`,
      walletLeft: (room, minutes) => `你没管 ${room} 捡到的钱包，省了 ${minutes} 分钟。`,
      itemLeft: (room, minutes) => `你没管 ${room} 捡到的东西，省了 ${minutes} 分钟。`,
      impostor: (minutes) => `有人请你开门，你请对方用自己的房卡，花了 ${minutes} 分钟。`,
      askedLater: (room, doneAt) => `${room} 的客人回来请你晚点再来，你 ${doneAt} 回去做完了。`,
      shower: (room, doneAt) => `${room} 里有淋浴声，你没敲门，${doneAt} 才做完。`,
      repair: (room, minutes) => `你给 ${room} 报了修，花了 ${minutes} 分钟。`,
      vip: (room, deadline, doneAt) => `贵宾房 ${room} 的时限是 ${deadline}，你 ${doneAt} 就做完了。`,
      rush: (room, deadline, doneAt) => `前台催 ${room}，要 ${deadline} 前做完，你 ${doneAt} 做完了。`,
    },
  },

  notes: zhNotes,
};
