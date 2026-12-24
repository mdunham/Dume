# Code review: the polish pass

You are Astra. Review only: write no files, change nothing. Dume is a browser ragdoll sandbox (Three.js + Rapier, 60 Hz, PWA). This release replaced the models, reworked balance, falls and get-ups, added a fight camera, recycled fighter views, prewarmed the GPU, and put a live fight behind the title.

Read these, in order of risk: src/render/stage.ts, src/render/camera.ts, src/render/fighter.ts (reuse, dispose, pose, syncSeams), src/render/dog.ts (wash), src/app/game.ts (attract, bout, host, begin, reset, frame, film), src/main.ts, src/ui/hud.ts (warm, tag, card), src/sim/npc.ts (knock, legs_, getUp, rollOver, crawl), vite.config.ts (noEval, realWasm), scripts/cast/pack.mjs, index.html, src/app/sw.js.

Look for real bugs a player could hit: state left behind when a fighter view is reused after losing limbs or being stained; the camera pushing through walls, losing the action, or slowing time for too long; anything the title fight leaks into the real game (memory, grudges, events, sounds, hints, settings); loading failures, offline and update problems; frame-rate dependence; anything that can throw or grow without limit; touch or small-screen problems on the title; accessibility of the title. Simulation behaviour must not depend on graphics quality.

Answer with at most twelve findings, worst first. For each: file and line, what goes wrong and how to trigger it, how sure you are, and the smallest fix. Leave out style and anything you could not trace in the code. Finish with one line saying whether you would ship it.
