# मुखिया जी · Mukhiya Ji

A small browser game about being the village headman of **Bhimpura No. 1, Barwan Ratti Patti, Ballia, Uttar Pradesh**.

**Play:** https://alex0775edu.github.io/mukhiya-ji/

## What it is

The village comes to your chabutara with demands: a road full of potholes, a dried handpump, loose electric wires, a school roof that leaks, a canal that was never built — and disputes between people who expect you to decide. You start with ₹6,000 and 2½ minutes. Every job costs money, ignoring one costs izzat, and the village grumbles in Bhojpuri when you fail it.

One round is about 2–3 minutes. The map fills in as you build (the road gets paved, wires appear, the pond gets a stone ghat), and the round ends with your izzat, the work you finished, and the work you ducked.

## Controls

- Tap or click an answer button. Keyboard `1`, `2`, `3` also work.
- **चंदा मांगीं** raises ₹1,500 from the village at the cost of 5 izzat — three times a round.
- The speaker button in the header mutes or unmutes the Bhojpuri voice. Every spoken line is also printed on screen, so the game is fully playable with the voice off or unavailable.

## How you win or lose

Keep izzat above zero until the clock runs out. Finished work raises izzat; ignoring a demand, or letting its timer run out, drops it. At zero the village revolts and the round ends.

## Stack

One static `index.html`. No build step, no framework, no libraries, no network calls, no images, no fonts, no cookies. The village plan, houses, fields, pond, poles and the demand marker are drawn with the canvas 2D API; the voice uses the browser's own speech synthesis (Hindi voice as the base for Bhojpuri). Best izzat and the mute setting are kept in `localStorage`.

## About the map

The plan is hand-drawn in code. The village is at 26.0334°N, 83.7711°E (Belthara Road tehsil, Ballia, PIN 221716). The surrounding village names and their approximate directions come from OpenStreetMap (Nominatim and Overpass, checked 29 December 2026); the positions on the plan are an approximation, not survey data. The optional **OSM नक्शा** button opens a live OpenStreetMap view; the game plays fine if it never loads.

## Credit

Code, map drawing and Bhojpuri lines: Aditya Kumar. Map data © OpenStreetMap contributors (ODbL).
