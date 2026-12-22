/**
 * 客人的留言卡（docs/DESIGN.md 的"成败"第三节）：下班打完卡，前台有时候转来一张，写的是你今天真做过的一件事。纯函数，只读
 * 班次结束以后的 View 和 params；正文和落款在语言包里（src/content/notes.ts、zh/notes.ts）。
 *
 * 1. 哪几件事（deedsOf）全从日志和任务单推，一件都不编：没真的给出毛巾（车里空了）不算；客人请你晚点再来、听到淋浴声没敲门，
 *    要后来真把那间房做完才算；贵宾房要比时限早 VIP_SPARE 分钟以上做完；前台催的房要赶上时限。
 * 2. 违规的一班只收得到没管的那件失物的卡，别的都不写：抢了那几分钟，听到的就是这一句。判负的没有。
 * 3. 不是每位客人都会写：几乎每班都有能写的事，每班都来一张就不稀罕了。每件事的那位客人写不写（sent）由这一班的种子定，
 *    各用自己的随机流，概率是 WRITES，合起来六七成的班次有能给的，让开最近给过的以后，真给出来的是五六成；同一个种子谁玩
 *    都一样。没管失物的一定写。
 * 4. 挑哪一张（notesFor 排好先后，records.ts 的 addPlay 挑）：先看事情，少见的、要你自己拿主意的在前，贵宾房提前做完最常见，
 *    放在最后；同一件事按目录的先后；最近给过的让开。这台机器上玩完的第一班，写不写都当会写，头一回总有一张。
 * 5. 不算分，也不显示集了几张、还差几张。重玩同一班是练习，没有卡。
 */

import { NOTE_IDS, noteTags, type NoteDeed, type NoteId } from '../content';
import { createRng, type Clue, type EventKey, type Minute, type Params, type RoomId, type RoomView, type View } from '../engine';

/** 你今天做过的、值得有人写张卡的一件事。 */
export type Deed =
  /** 走廊里停下来送了毛巾；没给自称客人的人开门。只知道在哪一层。花了 minutes 分钟。 */
  | { readonly kind: 'towels' | 'impostor'; readonly floor: number; readonly minutes: Minute }
  /** 登记了失物、报了修，花了 minutes 分钟；没管失物，省了 minutes 分钟。 */
  | {
      readonly kind: 'wallet' | 'item' | 'walletLeft' | 'itemLeft' | 'repair';
      readonly room: RoomId;
      readonly clue: Clue;
      readonly minutes: Minute;
    }
  /** 客人请你晚点再来、听到淋浴声没敲门：doneAt 做完的。 */
  | { readonly kind: 'askedLater' | 'shower'; readonly room: RoomId; readonly clue: Clue; readonly doneAt: Minute }
  /** 贵宾房早早做完，前台催的房赶上了：时限和做完的时刻。 */
  | {
      readonly kind: 'vip' | 'rush';
      readonly room: RoomId;
      readonly clue: Clue;
      readonly deadline: Minute;
      readonly doneAt: Minute;
    };

/** 一张卡：哪一张，为哪件事，这位客人写不写（文件开头第 3 条）。 */
export interface Note {
  readonly id: NoteId;
  readonly deed: Deed;
  readonly sent: boolean;
}

/** 贵宾房比时限早这么多分钟做完才值得写。 */
export const VIP_SPARE = 60;

/** 每件事的客人写卡的概率（文件开头第 3 条），键的先后就是挑的先后（第 4 条）。 */
const WRITES: Readonly<Record<NoteDeed, number>> = {
  walletLeft: 1,
  itemLeft: 1,
  impostor: 0.35,
  wallet: 0.35,
  rush: 0.35,
  askedLater: 0.35,
  towels: 0.35,
  shower: 0.15,
  item: 0.15,
  repair: 0.15,
  vip: 0.15,
};

/** 这一班能写的事（文件开头第 1、2 条），按发生的先后，贵宾房和前台催的房排在最后。view 是班次结束以后的。 */
export function deedsOf(view: View, params: Params): Deed[] {
  if (view.ended === null) throw new Error('留言卡：班次还没结束');
  if (view.ended === 'failed') return [];
  const deeds: Deed[] = [];
  for (const { events, outcome } of view.log) {
    if (outcome.type === 'responded') {
      const deed = answered(view, outcome.event, outcome.option, params);
      if (deed !== null) deeds.push(deed);
    }
    for (const event of events) {
      switch (event.type) {
        case 'extraTowels':
          if (event.linen > 0) deeds.push({ kind: 'towels', floor: event.place.floor, minutes: event.minutes });
          break;
        case 'maintenance':
          deeds.push({ kind: 'repair', room: event.room, clue: roomOf(view, event.room).clue, minutes: event.minutes });
          break;
        case 'showerNoise':
          deeds.push(...cameBack('shower', roomOf(view, event.room)));
          break;
        case 'guestReturns':
          if (event.outcome === 'comeBackLater') deeds.push(...cameBack('askedLater', roomOf(view, event.room)));
          break;
      }
    }
  }
  for (const { id, clue, doneAt, vipDeadline, rushDeadline } of view.rooms) {
    if (doneAt === null) continue;
    if (rushDeadline !== null && doneAt <= rushDeadline) {
      deeds.push({ kind: 'rush', room: id, clue, deadline: rushDeadline, doneAt });
    }
    if (vipDeadline !== null && doneAt <= vipDeadline - VIP_SPARE) {
      deeds.push({ kind: 'vip', room: id, clue, deadline: vipDeadline, doneAt });
    }
  }
  return deeds.filter((deed) => (deed.kind === 'walletLeft' || deed.kind === 'itemLeft') === view.violation);
}

/** 这一班能给的卡，先给的在前（文件开头第 3、4 条）。seed 是这一班的种子。 */
export function notesFor(view: View, params: Params, seed: string): Note[] {
  const deeds = deedsOf(view, params).map((deed) => {
    const who = 'room' in deed ? deed.room : `floor${deed.floor}`;
    return { deed, sent: createRng(`${seed}:note:${deed.kind}:${who}`).chance(WRITES[deed.kind]) };
  });
  const order = Object.keys(WRITES);
  return NOTE_IDS.flatMap((id): Note[] => {
    const { deed: kind, clues } = noteTags(id);
    // 同一件事有好几位客人时，先给会写的那位。
    const found = deeds
      .filter(({ deed }) => deed.kind === kind && (clues === undefined || ('clue' in deed && clues.includes(deed.clue))))
      .sort((a, b) => Number(b.sent) - Number(a.sent))[0];
    return found === undefined ? [] : [{ id, ...found }];
  }).sort((a, b) => order.indexOf(a.deed.kind) - order.indexOf(b.deed.kind));
}

/** 回应了一件事：登记了、没管失物，或者没给自称客人的人开门。判负的到不了这里。 */
function answered(view: View, key: EventKey, option: string, params: Params): Deed | null {
  for (const { events, to } of view.log) {
    for (const event of events) {
      if (event.type === 'impostor' && key === 'impostor') {
        return option === 'refuse' ? { kind: 'impostor', floor: to.floor, minutes: params.events.impostor.minutes } : null;
      }
      if (event.type !== 'lostProperty' || key !== `lostProperty:${event.room}`) continue;
      const { minutes, valuableMinutes } = params.events.lostProperty;
      const spent = event.valuable ? valuableMinutes : minutes;
      const kind = event.valuable ? (option === 'register' ? 'wallet' : 'walletLeft') : option === 'register' ? 'item' : 'itemLeft';
      return { kind, room: event.room, clue: roomOf(view, event.room).clue, minutes: spent };
    }
  }
  throw new Error(`留言卡：日志里没有回应的那件事 ${key}`);
}

/** 没进门、或者半途停下的一间，后来做完了；没做完就没有。这中间人在哪儿不管，正文里也不写。 */
function cameBack(kind: 'askedLater' | 'shower', { id, clue, doneAt }: RoomView): Deed[] {
  return doneAt === null ? [] : [{ kind, room: id, clue, doneAt }];
}

function roomOf(view: View, id: RoomId): RoomView {
  const room = view.rooms.find((each) => each.id === id);
  if (room === undefined) throw new Error(`留言卡：没有房间 ${id}`);
  return room;
}
