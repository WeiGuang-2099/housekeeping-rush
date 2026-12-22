# Housekeeping Rush

A short decision game about one hotel housekeeping shift. You plan the shift with incomplete information, then compare your route with three algorithmic "ghosts" that worked the same floor.

| Ghost | What it knows | How it decides |
| --- | --- | --- |
| Novice | The same as you | Greedy: walks to the nearest room that looks available |
| Veteran | The same as you | Samples possible worlds and rolls each option forward |
| Oracle | Every hidden fact | Searches with full information; the gap to it is your regret |

No reflexes are involved. You and the ghosts choose from the same set of actions: which room to service next, when to restock the linen cart, when to take the break, and when to phone the supervisor for an update.

## Status

The engine is in place: the types, the tuning parameters, seeded world generation, the shift rules, the player's view and scoring. So are the three ghosts: the greedy novice; the veteran, which sees only what you see, samples worlds that fit it and plays each option forward in all of them; and an approximate oracle, a beam search with full information that an exact solver will replace later. A batch simulator plays the ghosts on the same fixed seeds and prints an evaluation table.

Every shift has a bus to catch, picked from the task sheet before you start. The main screen keeps telling you how many minutes you can still lose and how many times out of ten a shift like this one makes that bus, and the door that decides it opens slowly. When you clock out, the day is replayed in about twelve seconds: you against your previous run on the same seed, or against the veteran. Then your card is punched. Catch three buses out of five to pass it, and the next one gets tighter. Some guests leave a card about something you actually did.

The main screen (timeline, floor plan, task sheet and linen cart) shows a shift as the player sees it: pick a room or an action to preview its cost (walking time, cleaning time range, finish time, deadlines), then confirm to play it. Once you open a room's door you see a short description of what is inside (a first batch of drafts). All interface text lives in a language pack; only Chinese exists so far. Each shift has its own link (`?seed=…&tier=…`): opening the page without a seed picks a random shift and writes it into the address bar, and Copy link gives someone else the same shift. After the shift, a results screen compares your equivalent finish time, penalties (room by room) and walking with the three ghosts' on the same seed, draws the routes on the floor plan, and lists the steps that cost you the most. Replay a shift and it breaks down where the difference from last time came from. Events now happen during a shift: most just cost time (a shower behind the door, a guest coming back, extra towels, a rush from the front desk, a maintenance report), and two ask you to choose a response (lost property, a stranger asking you to open a door). Tuning, the first week's story and daily shifts are still to come.

## Getting started

```
npm install
npm run dev
npm test
npm run build
npm run sim
```

`npm run sim` plays 1000 seeds on each difficulty tier (about a minute); `npm run sim -- --seeds 100 --tier tight` runs a smaller batch, and `--ghost all` adds the veteran and the evaluation-only policies.

Requires Node 22.12 or newer.

## Prototype

`prototype/` holds a rough Python prototype used to sanity check the numbers.

The hotel, its guests and its floor plan are fictional.
