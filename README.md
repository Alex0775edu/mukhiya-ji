# मुखिया जी · Mukhiya Ji

A browser game about being the village headman of **Bhimpura No. 1, Barwan Ratti Patti, Ballia, Uttar Pradesh**.

- **Play (2D, the current build):** https://alex0775edu.github.io/mukhiya-ji/
- **3D build (in progress, realism pass):** https://alex0775edu.github.io/mukhiya-ji/v3d/

## What it is

The village comes to your chabutara with demands: a road full of potholes, a dried handpump, loose electric wires, a school roof that leaks, a canal that was never dug — and disputes between people who expect you to decide. You start with ₹6,000 and 2½ minutes. Every job costs money, ignoring one costs izzat, and the village grumbles in Bhojpuri when you fail it.

## The cast

Every demand now comes from a named person, with a painted portrait, a voice and a relationship score with the mukhiya.

| | |
|---|---|
| **मुखिया जी** | you — the player |
| **सचिव बाबू** | the new clerk; files, registers, and paperwork that decides whether money is released |
| **प्रधान जी** | wants the credit for every scheme; withhold it and he stops cooperating |
| **जंगली बाबू** | the local fixer holding the contracts; pay him, bypass him, or stall |
| **चपरासी** | carries the orders and every rumour |
| **मास्टर साहेब** | the school |
| **भोला (लाइनमैन)** | electricity |
| **सुनीता देवी, फुलवा देवी, रामलाल यादव, रामदीन, बाबूजी, लइका, बूढ़ी माई** | the village itself |

Helping someone raises their standing with you; refusing them or siding against them drops it. Once a character falls below 25 their own work carries a 30% surcharge — they stall it. At the end of a round the screen names who stood with you and who turned.

## Controls

- Tap or click an answer button. Keyboard `1`, `2`, `3` also work.
- **चंदा मांगीं** raises ₹1,500 from the village at the cost of 5 izzat — three times a round.
- The speaker button mutes the Bhojpuri voice. Every spoken line is also printed on screen.

## 3D build (`/v3d/`)

Phase 1: a walkable village in three.js — one kaccha lane with houses either side, courtyards and huts between them, the chaupal closing the far end, a well, handpumps, charpais, bullock carts, haystacks, poles and sagging wires, goats, hens and dogs, fields, the pond, and the mukhiya in third person.

- **Controls:** `W A S D` or arrow keys to walk, `Shift` to hurry, drag the mouse to swing the camera. On a phone, the on-screen joystick walks and a drag turns the camera.
- **Collision:** the mukhiya is stopped by every house and plinth, wall, chaupal platform and post, well, handpump, tree, haystack, cart, hut, cycle and pole — 25 box solids and 33 round ones. He slides along a wall rather than sticking, and pops out if he ever ends up inside geometry.
- **Camera:** pulls in and rises over a wall rather than passing through it.
- **Performance:** the static village is baked into one mesh per material, so the whole scene draws in about 80 calls (down from 338). 84 fps was measured on a mid-range phone; a headless software-rendered browser manages about 22 fps, which is the floor, not the target.
- Not yet in 3D: the demand loop, the cast, the izzat system. Those live in the 2D build for now.

## Stack

- 2D build: one static `index.html`. No build step, no framework, no network calls, no images. The map, houses and the character portraits are drawn with the canvas 2D API; the voice uses the browser's own speech synthesis (Hindi voice as the base for Bhojpuri).
- 3D build: `v3d/index.html` plus [three.js](https://threejs.org) r160, vendored in `v3d/vendor/three.module.min.js` (MIT licence, © three.js authors). No CDN, no paid services.

## About the map

The plan is hand-drawn in code. The village is at 26.0334°N, 83.7711°E (Belthara Road tehsil, Ballia, PIN 221716). The surrounding village names and their approximate directions come from OpenStreetMap (Nominatim and Overpass, checked 29 December 2026); the positions on the plan are an approximation, not survey data. The optional **OSM नक्शा** button opens a live OpenStreetMap view; the game plays fine if it never loads.

## References and originality

The look and pacing were studied from popular Indian delivery/driving browser games (Delivery Kalesh: Delhi NCR, Driving GTA: Kanpur) for feel only — camera framing, warm lighting, the humour of a run. **No assets, textures, names, code or layout were taken from them.** Everything here — map, houses, characters, portraits, Bhojpuri lines — is original and drawn or written in this repository. Map data © OpenStreetMap contributors (ODbL).

## Credit

Code, art and Bhojpuri lines: Aditya Kumar.
