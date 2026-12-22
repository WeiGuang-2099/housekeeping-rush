/**
 * 客人的留言卡（src/ui/notes.ts）的性质测试：随机的种子、档（和 ODD_PARAMS）、事件（照真实的概率掷的，或者撒密的），先随机走几步，
 * 再一直随机或者交给手写规则做到班次结束。
 *
 * 1. deedsOf 和从世界的真相出发数出来的一样（掷好的事件里哪几件真碰上了、怎么回应的、那间房后来做完没有，贵宾房和催的房几点做完）：
 *    每一件都真有，一件不漏；先后和日志一致，贵宾房和催的房排在最后。违规的一班只剩没管的失物，判负的一件没有。
 * 2. notesFor：每一张卡的事都是这一班做过的，线索、落款对得上那间房；每件事都有卡能给；同一张卡只列一次，先后按事情再按目录，
 *    贵宾房提前做完的在最后。
 * 3. 写不写只由种子和那件事定：同一个世界换一种走法，两边都有的事，写不写一样；种子只换留言卡用的那一份，做过的事不变。
 * 4. 五六成的班次有客人写，不是每班都来（新手照真实的概率做，三档各一批固定的种子）。
 * 5. 自检：随机的班次确实碰到了每一件事、违规、判负和一张卡都没有。
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { NOTE_IDS, noteTags, type NoteDeed } from '../src/content';
import { eventKeyOf, generate, observe, PARAMS, runShift, type Clue, type Params, type RoomId, type State, type World } from '../src/engine';
import { novice } from '../src/policies/novice';
import { rulebook } from '../src/policies/rulebook';
import { deedsOf, notesFor, type Deed, type Note } from '../src/ui/notes';
import { eventSourceArb, eventWorld } from './helpers/events';
import { ODD_PARAMS } from './helpers/params';
import { choose, deepFreeze, lastOf, picksArb, playShift, policyChooser, RUNS, seedArb, TIERS, TIMEOUT } from './helpers/play';

const paramsArb: fc.Arbitrary<Params> = fc.constantFrom(...TIERS.map((tier) => PARAMS[tier]), ODD_PARAMS);
const worldArb: fc.Arbitrary<World> = fc
  .tuple(seedArb, paramsArb, eventSourceArb)
  .map(([seed, params, source]) => eventWorld(seed, params, source));
/** 随机走几步以后交给手写规则；一直随机写成走到底。 */
const takeOverArb = fc.oneof(fc.constant(Number.POSITIVE_INFINITY), fc.integer({ min: 0, max: 40 }));

/** 做到结束时的状态。 */
function endOf(world: World, picks: readonly number[], takeOverAt: number): State {
  const chooser = Number.isFinite(takeOverAt) ? policyChooser(rulebook, takeOverAt) : choose;
  return lastOf(playShift(world, picks, Number.POSITIVE_INFINITY, chooser).states);
}

function roomIn(world: World, id: RoomId): World['rooms'][number] {
  const room = world.rooms.find((each) => each.id === id);
  if (room === undefined) throw new Error(`没有房间 ${id}`);
  return room;
}

/**
 * 照世界的真相数出来的：从掷好的事件一件一件看，真碰上了没有（state.fired）、怎么回应的、那间房后来做完没有。
 * 不管先后。毛巾给没给出去、有人请开门时在哪间房，真相里没有，看日志。
 */
function expectedDeeds(world: World, state: State): Deed[] {
  if (state.ended === 'failed') return [];
  const { params } = world;
  const doneAt = (id: RoomId): number | null => state.rooms.find((room) => room.id === id)?.doneAt ?? null;
  const answers = new Map(state.log.flatMap(({ outcome }) => (outcome.type === 'responded' ? [[outcome.event, outcome.option] as const] : [])));
  const records = state.log.flatMap(({ events }) => events);
  const deeds: Deed[] = [];
  for (const event of world.events) {
    const key = eventKeyOf(event);
    if (!state.fired.includes(key)) continue;
    switch (event.type) {
      case 'extraTowels': {
        const record = records.find((each) => each.type === 'extraTowels');
        if (record?.type === 'extraTowels' && record.linen > 0) {
          deeds.push({ kind: 'towels', floor: record.place.floor, minutes: params.events.extraTowels.minutes });
        }
        break;
      }
      case 'impostor': {
        const record = records.find((each) => each.type === 'impostor');
        if (record?.type === 'impostor') {
          deeds.push({ kind: 'impostor', floor: roomIn(world, record.room).place.floor, minutes: params.events.impostor.minutes });
        }
        break;
      }
      case 'lostProperty': {
        const { minutes, valuableMinutes } = params.events.lostProperty;
        const kept = answers.get(key) === 'register';
        const { clue } = roomIn(world, event.room);
        if (event.valuable) deeds.push({ kind: kept ? 'wallet' : 'walletLeft', room: event.room, clue, minutes: valuableMinutes });
        else deeds.push({ kind: kept ? 'item' : 'itemLeft', room: event.room, clue, minutes });
        break;
      }
      case 'maintenance':
        deeds.push({ kind: 'repair', room: event.room, clue: roomIn(world, event.room).clue, minutes: params.events.maintenance.minutes });
        break;
      case 'showerNoise':
      case 'guestReturns': {
        const done = doneAt(event.room);
        if (done === null || (event.type === 'guestReturns' && event.outcome === 'continue')) break;
        const kind = event.type === 'showerNoise' ? 'shower' : 'askedLater';
        deeds.push({ kind, room: event.room, clue: roomIn(world, event.room).clue, doneAt: done });
        break;
      }
      case 'rushRequest': {
        // 催的时刻加上给的分钟数就是时限。
        const done = doneAt(event.room);
        const deadline = event.at + params.events.rushRequest.minutesAllowed;
        if (done !== null && done <= deadline) {
          deeds.push({ kind: 'rush', room: event.room, clue: roomIn(world, event.room).clue, deadline, doneAt: done });
        }
        break;
      }
    }
  }
  for (const { id, clue, vipDeadline } of world.rooms) {
    const done = doneAt(id);
    if (vipDeadline !== null && done !== null && vipDeadline - done >= 60) {
      deeds.push({ kind: 'vip', room: id, clue, deadline: vipDeadline, doneAt: done });
    }
  }
  const left: readonly NoteDeed[] = ['walletLeft', 'itemLeft'];
  return deeds.filter(({ kind }) => left.includes(kind) === state.violation);
}

/** 不管先后的比较用：每件写成一段字，排好。 */
function sorted(deeds: readonly Deed[]): string[] {
  return deeds.map((deed) => JSON.stringify(Object.entries(deed).sort(([a], [b]) => a.localeCompare(b)))).sort();
}

/** 这件事写在日志的第几条；贵宾房、催的房算在日志后面，按任务单上的先后。 */
function stepOf(deed: Deed, state: State): number {
  const { log } = state;
  switch (deed.kind) {
    case 'rush':
    case 'vip':
      return log.length + state.rooms.findIndex(({ id }) => id === deed.room);
    case 'wallet':
    case 'item':
    case 'walletLeft':
    case 'itemLeft':
      return log.findIndex(({ outcome }) => outcome.type === 'responded' && outcome.event === `lostProperty:${deed.room}`);
    case 'impostor':
      return log.findIndex(({ outcome }) => outcome.type === 'responded' && outcome.event === 'impostor');
    case 'towels':
      return log.findIndex(({ events }) => events.some(({ type }) => type === 'extraTowels'));
    case 'repair':
    case 'askedLater':
    case 'shower': {
      const type = { repair: 'maintenance', askedLater: 'guestReturns', shower: 'showerNoise' }[deed.kind];
      return log.findIndex(({ events }) => events.some((event) => event.type === type && 'room' in event && event.room === deed.room));
    }
  }
}

/** 这件事是谁的：哪间房，或者哪一层。 */
function whoOf(deed: Deed): string {
  return 'room' in deed ? String(deed.room) : `${deed.floor} 楼`;
}

describe('deedsOf', () => {
  it(
    '和从世界的真相数出来的一样：每一件都真有，一件不漏；先后和日志一致，贵宾房和催的房排在最后',
    () => {
      fc.assert(
        fc.property(worldArb, picksArb, takeOverArb, (world, picks, takeOverAt) => {
          const state = endOf(world, picks, takeOverAt);
          const deeds = deedsOf(deepFreeze(observe(world, state)), world.params);
          expect(sorted(deeds)).toEqual(sorted(expectedDeeds(world, state)));
          const steps = deeds.map((deed) => stepOf(deed, state));
          expect(steps).not.toContain(-1);
          expect(steps).toEqual([...steps].sort((a, b) => a - b));
        }),
        { numRuns: RUNS * 3 },
      );
    },
    TIMEOUT,
  );
});

describe('notesFor', () => {
  /** 卡列了线索，就要是这间房的。 */
  const fits = ({ id, deed }: Note): boolean => {
    const { deed: kind, clues } = noteTags(id);
    return kind === deed.kind && (clues === undefined || ('clue' in deed && (clues as readonly Clue[]).includes(deed.clue)));
  };

  it(
    '每一张卡的事都是这一班做过的，对得上那间房的线索和落款；每件事都有卡能给；同一张只列一次，先按事情、再按目录排，贵宾房在最后',
    () => {
      fc.assert(
        fc.property(worldArb, picksArb, takeOverArb, fc.string({ maxLength: 8 }), (world, picks, takeOverAt, seed) => {
          const state = endOf(world, picks, takeOverAt);
          const view = deepFreeze(observe(world, state));
          const deeds = deedsOf(view, world.params);
          const notes = notesFor(view, world.params, seed);
          for (const note of notes) {
            expect(deeds, note.id).toContainEqual(note.deed);
            expect(fits(note), note.id).toBe(true);
            const { from } = noteTags(note.id);
            if (from === 'room') expect('room' in note.deed, note.id).toBe(true);
            if (from === 'floor') expect('floor' in note.deed, note.id).toBe(true);
          }
          const ids = notes.map(({ id }) => id);
          expect(new Set(ids).size).toBe(ids.length);
          expect(new Set(notes.map(({ deed }) => deed.kind))).toEqual(new Set(deeds.map(({ kind }) => kind)));
          // 同一件事的几张挨在一起，照目录的先后。
          const places = ids.map((id) => NOTE_IDS.indexOf(id));
          notes.forEach(({ deed }, index) => {
            const next = notes[index + 1];
            if (next === undefined) return;
            if (next.deed.kind === deed.kind) expect(places[index + 1]).toBeGreaterThan(places[index] ?? -1);
            else expect(notes.slice(index + 1).some((later) => later.deed.kind === deed.kind)).toBe(false);
          });
          // 贵宾房提前做完最常见，放在最后（notes.ts 开头第 4 条）：别的事都在它前面。
          const kinds = notes.map(({ deed }) => deed.kind);
          const others = kinds.filter((kind) => kind !== 'vip');
          expect(kinds.slice(0, others.length)).toEqual(others);
          if (state.violation) for (const { sent } of notes) expect(sent).toBe(true);
        }),
        { numRuns: RUNS * 3 },
      );
    },
    TIMEOUT,
  );

  it(
    '写不写只由种子和那件事定：同一个世界换一种走法，两边都有的，写不写一样',
    () => {
      let shared = 0;
      fc.assert(
        fc.property(worldArb, picksArb, picksArb, takeOverArb, takeOverArb, (world, picksA, picksB, a, b) => {
          const sentIn = (picks: readonly number[], takeOverAt: number): Map<string, boolean> => {
            const view = observe(world, endOf(world, picks, takeOverAt));
            return new Map(notesFor(view, world.params, world.seed).map(({ deed, sent }) => [`${deed.kind} ${whoOf(deed)}`, sent]));
          };
          const first = sentIn(picksA, a);
          const second = sentIn(picksB, b);
          for (const [who, sent] of first) {
            if (!second.has(who)) continue;
            shared += 1;
            expect(second.get(who), who).toBe(sent);
          }
        }),
        { numRuns: RUNS * 2 },
      );
      expect(shared).toBeGreaterThan(50);
    },
    TIMEOUT,
  );
});

describe('多久来一张', () => {
  it(
    '五六成的班次有客人写：新手照真实的概率做，三档各 300 个固定的种子',
    () => {
      for (const tier of TIERS) {
        let written = 0;
        for (let index = 0; index < 300; index += 1) {
          const world = generate(`cards-${index}`, PARAMS[tier]);
          const { final } = runShift(world, { kind: 'view', policy: novice });
          if (notesFor(observe(world, final), world.params, world.seed).some(({ sent }) => sent)) written += 1;
        }
        // 量过一千个种子，新手约六成一到六成四；三百班的标准差不到 0.03。种子固定，改了概率或者事件才会变。
        expect(written / 300, tier).toBeGreaterThan(0.5);
        expect(written / 300, tier).toBeLessThan(0.7);
      }
    },
    TIMEOUT,
  );
});

describe('自检', () => {
  it(
    '随机的班次碰到了每一件事、违规、判负和一张卡都没有',
    () => {
      const seen = new Map<string, number>();
      const count = (name: string): void => {
        seen.set(name, (seen.get(name) ?? 0) + 1);
      };
      fc.assert(
        fc.property(worldArb, picksArb, takeOverArb, (world, picks, takeOverAt) => {
          const state = endOf(world, picks, takeOverAt);
          const deeds = deedsOf(observe(world, state), world.params);
          for (const { kind } of deeds) count(kind);
          if (state.violation) count('违规');
          if (state.ended === 'failed') count('判负');
          if (state.ended !== 'failed' && deeds.length === 0) count('什么都没有');
        }),
        { numRuns: RUNS * 3, seed: 20261222 },
      );
      for (const kind of [...new Set(NOTE_IDS.map((id) => noteTags(id).deed)), '违规', '判负']) {
        expect(seen.get(kind) ?? 0, kind).toBeGreaterThan(10);
      }
      // 事件撒得密，一件都没有的少。
      expect(seen.get('什么都没有') ?? 0).toBeGreaterThan(2);
    },
    TIMEOUT,
  );
});
