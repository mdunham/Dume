// Writes the six fictional prototype profiles. Edit here, run `npm run content`.
import { writeFileSync, mkdirSync } from 'node:fs';
const PARTS = ['pelvis', 'chest', 'head', 'upperArmL', 'upperArmR', 'foreArmL', 'foreArmR', 'thighL', 'thighR', 'shinL', 'shinR'];
const SEAMS = ['shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'hipL', 'hipR', 'kneeL', 'kneeR'];
const base = (id) => ({
  assets: {
    fight: `assets/fighters/${id}/fight.glb`, portrait: `assets/fighters/${id}/portrait.webp`,
    rigMapping: Object.fromEntries(PARTS.map((p) => [p, `seg_${p}`])), caps: Object.fromEntries(SEAMS.map((s) => [s, [`cap_${s}_body`, `cap_${s}_limb`]])),
    placeholder: true, referenceId: null,
  },
  dialogueBank: `dialogue/${id}.json`,
  provenance: { model: 'Built by scripts/build-fighters.mjs from Microsoft Rocketbox avatars (MIT), recoloured and dressed for Dume', portrait: 'Rendered from the same model', dialogue: 'Original, AI-drafted for this project and edited', audio: 'Spoken by Kokoro 82M stock voices, recorded in advance by scripts/build-voices.ts' },
});
const mara = {
  schemaVersion: 1, id: 'mara', displayName: 'Mara', alias: 'The Foreman', ageBand: '45-54',
  biography: 'Runs the night shift at a salvage works that officially has no night shift. Has outlasted four owners and one fire marshal. Took the arena job because it came with a clipboard.',
  visualDescription: 'Broad-shouldered woman, square jaw, dark hair in a tight bun, hi-vis vest over a grey work shirt, heavy canvas trousers, steel-toe boots.',
  motivators: ['Finishing the shift', 'Being right in writing', 'Nobody touching her setup'], tells: ['Squares both feet before she commits', 'Goes quieter as she gets angrier'],
  relationships: { vic: 'Thinks he is a workplace hazard with cologne', len: 'Trusts his hands, not his housekeeping' },
  voice: { direction: 'Level, clipped, precise. Paperwork as a weapon.', vocabulary: ['write-up', 'overtime', 'incident', 'schedule', 'compliance'], pitch: 0.92, rate: 0.95, scream: 'high' },
  shape: { height: 1.76, bulk: 1.14, mass: 82, shoulders: 1.08 },
  style: { stanceWidth: 1.0, crouch: 0.05, lean: 0.12, guard: [-0.75, 0.1, 0.42], guardElbow: 1.75, speed: 1.5, stepRate: 4.0, stepLift: 0.07, preferredRange: 0.98, cadence: [0.6, 1.3], strafe: 0.15, bob: 0.004, feint: 0, throwChance: 0.05, omega: 19, getup: 0.85, poise: 1.4, swagger: 0.05, moves: { check: 4, gutshot: 2.5, cross: 1.5, headbutt: 1, knee: 1 }, comboChance: 0.4, knife: 0.25, combos: [['The Write-Up', ['jab', 'cross', 'gutshot']], ['Final Warning', ['cross', 'hook', 'check']], ['The Audit', ['gutshot', 'hook', 'uppercut']]] },
  anger: { weights: { STABBED: 26, GRAPPLED: 12, DOG_BITE: 14, STEEL_SPLASH: 30, DOG_LOOSE: 14, COMBO: 6, FIGHT_ASSIGNED: 8, GRAB_REPEATED: 34, GRABBED: 9, PROP_HIT: 20, LEDGE_FALL: 24, ATTACK_WHIFF: 3, TAUNT_HEARD: 10, LIMB_LOST: 46, INJURED_RECOVERY: 6, KO: 20, HIT: 7, FIGHT_INTERRUPTED: 26, BODY_HIT: 14, KNOCKDOWN: 9, FIGHT_WON: -30 }, decayPerSecond: 0.9, triggers: ['Interference mid-task', 'Bad setups', 'Repeated grabs'] },
  recovery: { armLost: 'Tucks the stump, turns side-on and leads with the shoulder', legLost: 'Low, efficient forearm crawl in a straight line' },
  look: { skin: '#c68863', hair: '#2a1d18', hairStyle: 'bun', shirt: '#6f7680', vest: '#e8641b', pants: '#3b4048', boots: '#2b211a', accent: '#d9e021', facialHair: 'none' }, ...base('mara'),
};
const vic = {
  schemaVersion: 1, id: 'vic', displayName: 'Vic', alias: 'The Headliner', ageBand: '45-54',
  biography: 'Headlined a casino wrestling revue for eleven weeks in a decade he will not specify. Still travels with his own lighting notes. Considers every fight a comeback.',
  visualDescription: 'Lean, tanned, silver-black pompadour and moustache, open burgundy stage shirt, gold trim, tight black trousers, pointed boots.',
  motivators: ['Applause', 'The comeback', 'Not being seen falling'], tells: ['Bounces before a feint', 'Checks who is watching after every fall'],
  relationships: { mara: 'Calls her the critic', len: 'Suspects he sabotaged the trapdoor in 1998' },
  voice: { direction: 'Big, wounded, theatrical. Every setback is someone else upstaging him.', vocabulary: ['matinee', 'encore', 'understudy', 'spotlight', 'residency'], pitch: 1.12, rate: 1.1, scream: 'low' },
  shape: { height: 1.86, bulk: 0.92, mass: 74, shoulders: 1.0 },
  style: { stanceWidth: 0.45, crouch: 0.02, lean: 0.02, guard: [-0.95, 0.0, 0.3], guardElbow: 1.55, speed: 2.1, stepRate: 5.6, stepLift: 0.12, preferredRange: 1.12, cadence: [0.7, 1.5], strafe: 0.6, bob: 0.02, feint: 0.38, throwChance: 0.1, omega: 21, getup: 1.25, poise: 0.8, swagger: 1, moves: { jab: 3.4, cross: 1.4, haymaker: 2, kick: 1.9, backfist: 1 }, comboChance: 0.55, knife: 0.35, combos: [['The Matinee', ['jab', 'jab', 'cross', 'hook', 'uppercut']], ['The Encore', ['jab', 'cross', 'backfist']], ['Curtain Call', ['hook', 'hook', 'haymaker']]] },
  anger: { weights: { STABBED: 30, GRAPPLED: 10, DOG_BITE: 18, STEEL_SPLASH: 30, DOG_LOOSE: 8, COMBO: 10, FIGHT_ASSIGNED: 3, GRAB_REPEATED: 24, GRABBED: 6, PROP_HIT: 18, LEDGE_FALL: 32, ATTACK_WHIFF: 14, TAUNT_HEARD: 24, LIMB_LOST: 40, INJURED_RECOVERY: 2, KO: 14, HIT: 7, FIGHT_INTERRUPTED: 18, BODY_HIT: 16, KNOCKDOWN: 16, FIGHT_WON: -40 }, decayPerSecond: 1.5, triggers: ['Public embarrassment', 'Failed showboating', 'Being mocked'] },
  recovery: { armLost: 'Waves with the arm he has left as if it were planned', legLost: 'Dramatic drag-crawl with pauses for effect' },
  look: { skin: '#d39a6c', hair: '#33343a', hairStyle: 'pompadour', shirt: '#7c1230', vest: null, pants: '#16161c', boots: '#0f0d10', accent: '#d8a531', facialHair: 'moustache' }, ...base('vic'),
};
const lenP = {
  schemaVersion: 1, id: 'len', displayName: 'Len', alias: 'The Mechanic', ageBand: '55-64',
  biography: 'Fixes things that were thrown away and has started to include himself. Knows the resale value of everything in the room, including the other fighters.',
  visualDescription: 'Compact and heavy-handed, grey beard, flat cap, oil-stained navy coveralls, brown leather belt, scuffed work boots.',
  motivators: ['Quiet', 'His tools put back where they were', 'Being left alone with the crate'], tells: ['Mutters the parts list before swinging', 'Looks at the prop, not the person'],
  relationships: { mara: 'Respects the clipboard, fears the clipboard', vic: 'Never touched the trapdoor. Watched it, though' },
  voice: { direction: 'Dry, low, unhurried. Compares people to broken equipment.', vocabulary: ['gasket', 'salvage', 'warranty', 'torque', 'scrap'], pitch: 0.78, rate: 0.85, scream: 'low' },
  shape: { height: 1.7, bulk: 1.08, mass: 79, shoulders: 1.02 },
  style: { stanceWidth: 0.7, crouch: 0.09, lean: 0.2, guard: [-0.42, 0.2, 0.3], guardElbow: 1.5, speed: 1.75, stepRate: 5.0, stepLift: 0.06, preferredRange: 0.9, cadence: [0.5, 1.2], strafe: 0.35, bob: 0.006, feint: 0.05, throwChance: 0.4, omega: 18, getup: 1.0, poise: 1.05, swagger: 0.25, moves: { gutshot: 3.4, sweep: 2.2, jab: 1.6, headbutt: 1.6, hook: 1 }, comboChance: 0.4, knife: 0.5, combos: [['Scheduled Maintenance', ['gutshot', 'gutshot', 'uppercut']], ['Parts and Labour', ['jab', 'hook', 'sweep']], ['The Teardown', ['cross', 'hook', 'headbutt']]] },
  anger: { weights: { STABBED: 22, GRAPPLED: 12, DOG_BITE: 10, STEEL_SPLASH: 30, DOG_LOOSE: 8, COMBO: 5, FIGHT_ASSIGNED: 6, GRAB_REPEATED: 30, GRABBED: 10, PROP_HIT: 28, LEDGE_FALL: 16, ATTACK_WHIFF: 5, TAUNT_HEARD: 8, LIMB_LOST: 42, INJURED_RECOVERY: 4, KO: 10, HIT: 7, FIGHT_INTERRUPTED: 6, BODY_HIT: 14, KNOCKDOWN: 9, FIGHT_WON: -24 }, decayPerSecond: 0.7, triggers: ['Dropped tools', 'Prop accidents', 'Repeated grabs'] },
  recovery: { armLost: 'Keeps the low guard with one hand and shops for a prop', legLost: 'Stubborn alternating crawl, stops to assess' },
  look: { skin: '#c99c82', hair: '#8b8780', hairStyle: 'cap', shirt: '#26364f', vest: null, pants: '#26364f', boots: '#4a3322', accent: '#8a5a2b', facialHair: 'beard' }, ...base('len'),
};
const boone = {
  schemaVersion: 1, id: 'boone', displayName: 'Boone', alias: 'The Host', ageBand: '35-44',
  biography: 'Throws a cookout every weekend whether or not anyone is hungry. Was asked to leave three parks and one wedding. Treats every fight as a party that is going well.',
  visualDescription: 'Big and heavy-set, full dark beard with a little grey, black ball cap, navy T-shirt, jeans, tan work boots, enormous grin.',
  motivators: ['Company', 'Meat, properly rested', 'Being called a good host'], tells: ['Laughs before he swings', 'Opens his arms before a body check'],
  relationships: { mara: 'Keeps inviting the clipboard to dinner', vic: 'Thinks the hair is a grease fire waiting to happen', roz: 'Lent out one grill. It explodes now' },
  voice: { direction: 'Booming, delighted, always hosting. Violence as catering.', vocabulary: ['brisket', 'seconds', 'guest list', 'potluck', 'well done'], pitch: 0.84, rate: 1.05, scream: 'low' },
  shape: { height: 1.84, bulk: 1.3, mass: 104, shoulders: 1.1 },
  style: { stanceWidth: 0.95, crouch: 0.04, lean: 0.16, guard: [-0.55, 0.3, 0.38], guardElbow: 1.35, speed: 1.55, stepRate: 4.2, stepLift: 0.06, preferredRange: 0.98, cadence: [0.7, 1.5], strafe: 0.2, bob: 0.01, feint: 0.05, throwChance: 0.2, omega: 17, getup: 0.75, poise: 1.55, swagger: 0.7, moves: { check: 4.2, haymaker: 2.4, hook: 2, gutshot: 1.2, headbutt: 0.8 }, comboChance: 0.35, knife: 0.4, combos: [['The Potluck', ['gutshot', 'hook', 'haymaker']], ['Seconds', ['hook', 'hook', 'check']], ['Flip It Once', ['jab', 'cross', 'uppercut']]] },
  anger: { weights: { STABBED: 18, GRAPPLED: 9, DOG_BITE: 12, STEEL_SPLASH: 30, DOG_LOOSE: 12, COMBO: 4, FIGHT_ASSIGNED: 3, GRAB_REPEATED: 26, GRABBED: 5, PROP_HIT: 16, LEDGE_FALL: 22, ATTACK_WHIFF: 4, TAUNT_HEARD: 10, LIMB_LOST: 44, INJURED_RECOVERY: 2, KO: 18, HIT: 5, FIGHT_INTERRUPTED: 24, BODY_HIT: 10, KNOCKDOWN: 8, FIGHT_WON: -40 }, decayPerSecond: 1.6, triggers: ['Being interrupted', 'Bad manners', 'Repeated grabs'] },
  recovery: { armLost: 'Keeps swinging the other one like a pair of tongs', legLost: 'Heaves along on the forearms, still hosting' },
  look: { skin: '#d8a384', hair: '#33231a', hairStyle: 'ballcap', shirt: '#1d2b4a', vest: null, pants: '#39485e', boots: '#8a6238', accent: '#e0813c', facialHair: 'full', iris: '#7f9484', sleeves: 'short', gloves: null, belly: 1.62, jaw: 1.06, nose: 1.08 }, ...base('boone'),
};
const dusty = {
  schemaVersion: 1, id: 'dusty', displayName: 'Dusty', alias: 'The Roadie', ageBand: '35-44',
  biography: 'Twenty years of loading other people’s amplifiers. Has been hit by most instruments. Referees any fight in progress, including this one.',
  visualDescription: 'Lanky, long wavy light-brown hair, magenta patterned headband, short reddish beard, charcoal T-shirt, black jeans, high-top boots.',
  motivators: ['Catering', 'Getting home', 'Gear stowed properly'], tells: ['Sighs before kicking', 'Calls fouls on other people'],
  relationships: { vic: 'Has worked those shows. Is sorry for everyone', len: 'Is owed one socket set', boone: 'Goes for the food' },
  voice: { direction: 'Flat, unbothered, half asleep. Nothing is worth raising a voice over, including amputation.', vocabulary: ['load-in', 'soundcheck', 'the rider', 'gaffer tape', 'encore'], pitch: 0.95, rate: 0.86, scream: 'low' },
  shape: { height: 1.88, bulk: 0.95, mass: 78, shoulders: 1.0 },
  style: { stanceWidth: 0.55, crouch: 0.03, lean: -0.02, guard: [-0.3, 0.12, 0.2], guardElbow: 1.1, speed: 1.8, stepRate: 4.6, stepLift: 0.1, preferredRange: 1.2, cadence: [0.6, 1.4], strafe: 0.45, bob: 0.008, feint: 0.12, throwChance: 0.25, omega: 20, getup: 1.1, poise: 0.95, swagger: 0.35, moves: { kick: 3.6, backfist: 2.4, jab: 1.6, sweep: 1.4, knee: 0.8 }, comboChance: 0.45, knife: 0.3, combos: [['Sound Check', ['jab', 'jab', 'backfist']], ['Load Out', ['kick', 'cross', 'backfist']], ['Feedback Loop', ['backfist', 'hook', 'kick']]] },
  anger: { weights: { STABBED: 20, GRAPPLED: 10, DOG_BITE: 12, STEEL_SPLASH: 30, DOG_LOOSE: 5, COMBO: 5, FIGHT_ASSIGNED: 5, GRAB_REPEATED: 22, GRABBED: 5, PROP_HIT: 18, LEDGE_FALL: 16, ATTACK_WHIFF: 3, TAUNT_HEARD: 6, LIMB_LOST: 40, INJURED_RECOVERY: 3, KO: 8, HIT: 6, FIGHT_INTERRUPTED: 10, BODY_HIT: 12, KNOCKDOWN: 7, FIGHT_WON: -30 }, decayPerSecond: 1.1, triggers: ['Unsecured gear', 'Being lifted by amateurs', 'Unpaid work'] },
  recovery: { armLost: 'Carries on as if it were a load-out with one hand free', legLost: 'Unhurried crawl, no visible concern' },
  look: { skin: '#dba88c', hair: '#8a6238', hairStyle: 'long', shirt: '#33363c', vest: null, pants: '#1c1d22', boots: '#17171a', accent: '#c0246e', facialHair: 'scruff', iris: '#5d86a8', sleeves: 'short', gloves: null, band: '#c0246e', beard: '#9a5a34', jaw: 0.98, nose: 1.1 }, ...base('dusty'),
};
const roz = {
  schemaVersion: 1, id: 'roz', displayName: 'Roz', alias: 'The Welder', ageBand: '25-34',
  biography: 'Hired for one afternoon to fix a railing and never left. The railing is worse. Keeps a list of things that would look better on fire.',
  visualDescription: 'Compact and quick, messy red-blond hair tied high, orange headband, black-framed glasses, black ear gauges, dark hooded work jacket with a brass zip over a blue collared shirt.',
  motivators: ['Sparks', 'Seeing how it comes apart', 'More sparks'], tells: ['Tongue out before a big swing', 'Picks up whatever fell off'],
  relationships: { mara: 'Ate the form', boone: 'Repaired the grill. It explodes now', len: 'Steals his ten mil on principle' },
  voice: { direction: 'Fast, bright, thrilled by everything. Injury is just new information.', vocabulary: ['weld', 'sparks', 'bolts', 'scrap', 'torch'], pitch: 1.18, rate: 1.18, scream: 'high' },
  shape: { height: 1.7, bulk: 0.98, mass: 68, shoulders: 0.96 },
  style: { stanceWidth: 0.6, crouch: 0.07, lean: 0.16, guard: [-0.8, 0.05, 0.25], guardElbow: 1.7, speed: 2.2, stepRate: 6.0, stepLift: 0.09, preferredRange: 0.92, cadence: [0.4, 1.0], strafe: 0.55, bob: 0.018, feint: 0.15, throwChance: 0.35, omega: 22, getup: 1.35, poise: 0.85, swagger: 0.6, moves: { headbutt: 2.6, uppercut: 2.4, hook: 2, knee: 1.8, haymaker: 1.2 }, comboChance: 0.6, knife: 0.7, combos: [['Spot Weld', ['jab', 'jab', 'headbutt']], ['Arc Flash', ['hook', 'uppercut', 'knee']], ['Grinder', ['gutshot', 'hook', 'hook', 'uppercut']]] },
  anger: { weights: { STABBED: 16, GRAPPLED: 14, DOG_BITE: 10, STEEL_SPLASH: 30, DOG_LOOSE: 2, COMBO: 8, FIGHT_ASSIGNED: 2, GRAB_REPEATED: 20, GRABBED: 3, PROP_HIT: 14, LEDGE_FALL: 14, ATTACK_WHIFF: 6, TAUNT_HEARD: 16, LIMB_LOST: 38, INJURED_RECOVERY: 0, KO: 16, HIT: 8, FIGHT_INTERRUPTED: 34, BODY_HIT: 12, KNOCKDOWN: 10, FIGHT_WON: -26 }, decayPerSecond: 1.9, triggers: ['Being stopped', 'Boredom', 'Bad welds'] },
  recovery: { armLost: 'Looks for the arm so as to hit someone with it', legLost: 'Scuttles, quickly and with intent' },
  look: { skin: '#e2b096', hair: '#c0683a', hairStyle: 'topknot', shirt: '#3d6fa8', vest: null, jacket: '#2a2d33', pants: '#474036', boots: '#231c18', accent: '#b98a34', facialHair: 'none', iris: '#6b7f8c', gloves: '#a8662e', band: '#d9541e', glasses: true, soft: true, jaw: 0.97, nose: 0.88 }, ...base('roz'),
};
mkdirSync('src/content/fighters', { recursive: true });
for (const p of [mara, vic, lenP, boone, dusty, roz]) writeFileSync(`src/content/fighters/${p.id}.json`, JSON.stringify(p, null, 2) + '\n');
