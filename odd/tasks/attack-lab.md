# Attack lab

A one-page UI in the demo API that makes the guard's behaviour visible. Branch `feat/attack-lab`, one PR, runner: vitest. Outside the global PRD's scope (requested 2026-12-07).

## Specs

- S1: "un **laboratorio de ataques**, de una sola pantalla": sign in as a normal user.
- S2: buttons "Robar el token", "Repetir la petición", "Enumerar pedidos" (UI copy in English).
- S3: "Ves en vivo cada respuesta (`401 replay`, `403`) y por qué se rechazó."
- S4: the console is opened beside it to see the incident.
- S5: "debe quedar solo para uso local": not served when `NODE_ENV=production`.

Assumptions: served by demo-api at `/lab` (same origin, no CORS); signs with WebCrypto because the SDK client needs `node:crypto`; tamper and transfer buttons are extras.

## Tasks

- T1 (S1-S5, inline): lab module, page, signing code, e2e test, README.

## Log

- L1: "si, vamos con el laboratorio de ataques"

- L2: "si, rediseñalo dentro del :3000" (2026-12-08): guided story, live trust gauge (GET /lab/state/:sid, read-only), EN/ES sharing the console cookie, one-click full attack. 74/74 e2e, lint and tsc clean, full run checked in headless Chromium. Uncommitted.
