# सुनियो · Suniyo

**A flood warning only counts when someone has heard it.**

*Suniyo* means "heard". It is a flood warning, response and relief system for a municipality in Nepal and its wards. A ward sees the river rising, sounds a siren on people's phones, and then sees, home by home, who got the warning, who is safe and who needs help. The municipality sends relief goods to the ward, and the ward confirms that they arrived.

**UDAAN Provincial Hackathon, Sudurpashchim 2026** · Theme: Climate Intelligence and Disaster Resilience · Challenge **CD-04: Disaster response and relief coordination**

[**Live dashboard**](https://suniyo-mvf3.onrender.com) · [**Get the Android app**](https://suniyo-mvf3.onrender.com/get)

> The live server is on a free plan. It sleeps when nobody uses it, so the first page can take a minute.

![The ward sends a practice alert, the family's phone shows it and answers "I need help", and the ward sees the answer](images/closed-loop.jpg)

**On this page:** [Problem](#the-problem) · [Solution](#our-solution) · [New in this version](#new-in-this-version) · [Impact](#who-it-helps) · [Feasibility](#can-a-ward-really-use-it) · [How it works](#how-it-works) · [Try it](#try-it) · [Limits](#what-does-not-work-yet) · [AI tools](#built-with-ai)

## The problem

- In the floods and landslides of September 2024, **250 people died, 18 were missing and 178 were injured** across Nepal ([NDRRMA situation report 4, 16 October 2024](https://ndrrma.gov.np/mediafiles/publications/SitRep_4_-_2024_September_Floods_and_Landslides_English.pdf)).
- A warning that is sent is not always a warning that works. After the August 2014 Karnali floods, a review linked the heavier losses along the Babai river in Bardiya partly to **problems in communicating warnings and to how people saw their own risk** ([Zurich Climate Resilience Alliance](https://zcralliance.org/blogs/learnings-from-august-24-2014-karnali-river-floods-in-nepal/)).

River levels are already public. Two things are still missing when the water comes:

1. **The last step of the warning.** The ward office cannot see whether the family by the river heard it, and whether they are safe.
2. **One shared picture of the relief.** Needs, stock and deliveries sit in phone calls and on paper, so help comes late, some homes get the same thing twice, and others get nothing. This is the challenge set in CD-04.

**Who lives with this problem:** families in flood-prone toles, first of all children, older people, pregnant women, people with a disability or illness, and homes without a smartphone. Then the ward officers, the municipality, and helpers such as the Red Cross and the scouts, who have to decide without knowing.

## Our solution

One closed loop, from the river to the family and back. Every step waits for a "yes, it arrived" from the person at the other end.

```mermaid
flowchart LR
  A["River and rain<br/>are watched"] --> B["Ward officer<br/>decides to warn"]
  B --> C["Siren on<br/>the phone"]
  C --> D["Family answers:<br/>safe / need help"]
  D --> E["Ward sends a team<br/>or relief goods"]
  E --> F["Family confirms<br/>it arrived"]
  E -->|stock runs low| G["Ward asks the<br/>municipality"]
  G --> H["Municipality sends<br/>from its store"]
  H --> I["Ward confirms<br/>it received them"]
  I --> E
```

| | For the ward office | For a family |
|---|---|---|
| **Before** | River levels, rain and forecasts for the ward, with the reason for every risk level | The same risk on the phone, in Nepali or English |
| **Warning** | Choose the toles, write or record a message, send | A siren at full alarm volume, even on silent, over the lock screen |
| **Answer** | Lists that fill up live: *need help*, *no answer yet*, *safe* | One press: **I am safe** or **I need help** |
| **Asking back** | See each request, write to the family, send a team | A notification for every step the ward takes |
| **Relief** | Rescue and medical first, stock per organisation, a check for repeat deliveries | Ask for help with the place where they are right now, and confirm that it really arrived |

**The municipality** is the parent of its wards. It checks new wards, follows rivers, rain and forecasts for all of them, keeps the store of relief goods (what the Red Cross, the scouts and others gave, and where it went), and answers what the wards ask for.

![Ward dashboard: flood risk, homes registered, help requests, the last alert and live river levels](images/dashboard.png)

### New in this version

- **Collections: goods received from the municipality.** The ward sees every delivery that is on its way and presses **Confirm received**. The municipality's ledger changes from *pending* to *confirmed* with the time and the name, and the ward's request is closed.
- **SMS switch.** One click stops all SMS at once, to protect the balance of the SIM card. To switch it on again, an admin has to type YES. Alerts in the app are not affected.
- **SMS from an ordinary Android phone** ([textbee](https://textbee.dev)), so a trial needs no paid SMS service.
- **Municipality readiness:** risk and weather of all wards on one page, with a checklist to finish before the monsoon.
- **Every ward can register itself**, and the municipality approves it.

![The ward confirms the goods that the municipality sent](images/collections.jpg)

**Every place in Nepal:** a family chooses province, district, municipality, ward and tole. If their ward office has not joined yet, river and rain news still works, and the app says honestly that help has to be called by phone.

![App: login, choosing the home, first screen, and the profile at night and by day](images/app.png)

![Municipality: risk and weather by ward, river levels and the readiness list](images/municipality.png)

![One alert on the dashboard: who needs help, who has not answered, who is safe](images/alert.png)

<sub>All people and phone numbers in the pictures are made up. In the first picture and the one of the collections, the flood is simulated too: the river levels there are **not** real readings. In the other pictures the river levels are real readings from 29 and 30 December 2026. The app pictures are from phones connected to a test server.</sub>

## What makes it different

1. **It closes the loop.** Every alert is tracked per person: reached the phone, seen, answered. "Reached" is only counted when the phone itself confirms it.
2. **It does not depend on Google.** The app keeps its own connection to the ward's server, so alerts also reach phones without Google services. Firebase is an optional second way in.
3. **It expects the network to fail.** Answers and help requests are saved on the phone first and sent when the network is back. Alerts that were missed arrive on reconnect.
4. **It can explain itself.** Risk comes from [a short set of plain rules](server/src/risk.ts), not a black box, and **a person always decides** whether to alert.
5. **It is honest.** If SMS is not connected, the dashboard says so. Nothing is ever shown as sent when it was not.
6. **Only the receiver can close a delivery.** A family confirms its relief, a ward confirms the municipality's goods. "No, it did not arrive" puts a family's request back at the start.
7. **It stops double deliveries.** If a home got the same item in the last 24 hours, the officer is warned before sending it again, and stock can never go below zero.

## Who it helps

- **Women, children, older people and people with a disability or illness:** a home can say who lives there. The ward sees it next to each answer and each help request, so these homes can be reached first.
- **People who do not read well:** the officer can record a message in their own voice, in any local language, and the phone plays it after the siren. The app uses large buttons, pictures and Nepali first.
- **Homes without a smartphone:** the ward adds them by hand, sees them in every alert as *No app*, and can reach them by SMS or with a list for calling and visiting.
- **Municipality, wards and partner organisations:** one list of what came in, what went out and who confirmed it.

We have not measured the effect yet. The first thing to measure is how many homes answer in a drill, and how fast.

## Can a ward really use it?

| Question | Answer |
|---|---|
| **What does it need?** | One small server and one database for the whole municipality, a web browser in each office, and Android phones people already have. |
| **What does it cost?** | Our own estimate is about **Rs 50,000 a year for one ward**, assuming 1,000 homes, 40% of them without the app, and 12 alerts a year. Calls and training are not included. |
| **Who keeps it running?** | The municipality owns the server and the data, and approves its wards. All parts are common open tools, so a local developer can maintain it. |
| **How does it grow?** | Every province, district, municipality and ward of Nepal is already in the app. A new ward registers itself. More web servers and workers can run side by side on the same database. |
| **How does the team continue?** | See [Next steps](#next-steps): a drill with one ward comes first. |

Suniyo is a prototype. We have **no agreement with any government office yet**.

## How it works

```mermaid
flowchart LR
  BIPAD["BIPAD portal<br/>river levels, rain"] -->|every 10 min| S
  METEO["Open-Meteo<br/>rain and river forecast"] -->|every 3 hours| S
  S["Suniyo server<br/>Node.js, Fastify"] <--> DB[("PostgreSQL<br/>data, job queue, live events")]
  O["Ward officer<br/>web dashboard"] <-->|live| S
  S <-->|own live connection| P["Family<br/>Android app"]
  S -.->|optional| X["Firebase, SMS, phone calls"]
  X -.-> P
```

1. The server collects river and rain readings and works out the ward's risk.
2. An officer sees the risk and its reason, and decides to send an alert.
3. The alert is saved and passed at once to every connected phone in the chosen toles.
4. Each phone confirms that it got the alert. The family's answer shows on the dashboard live.
5. People who have not seen it can be reminded by SMS and then by phone call, once those services are connected.
6. The ward sends a team or goods from its stock. If it needs more, it asks the municipality, and confirms when the goods arrive.

**Built with:** TypeScript, Node.js, Fastify, PostgreSQL, React, Vite, Tailwind CSS, Flutter and Kotlin. PostgreSQL also runs the job queue and the live events, so a ward needs only one server and one database.

## Try it

**On the web:** open the [live dashboard](https://suniyo-mvf3.onrender.com). Judges get a login from the team.

**On your computer:** you need Node.js 22.18 or newer, and Docker for the database.

```bash
git clone https://github.com/itsaivivek/suniyo.git && cd suniyo
docker run -d --name suniyo-db -e POSTGRES_USER=suniyo -e POSTGRES_DB=suniyo -e POSTGRES_PASSWORD=local-only -p 127.0.0.1:5432:5432 postgres:17
cp server/.env.example server/.env
```

In `server/.env`, set these lines:

```
DATABASE_URL=postgres://suniyo:local-only@localhost:5432/suniyo
SUPER_ADMIN_PASSWORD=<choose one, 10 letters or more>
SAMPLE_WARD_ADMIN_EMAIL=ward@suniyo.local
SAMPLE_WARD_ADMIN_PASSWORD=<choose another one, 10 letters or more>
```

Then:

```bash
npm ci
npm run build
npm start
```

Open http://localhost:4000 and sign in with the `SAMPLE_WARD_ADMIN_EMAIL` and `SAMPLE_WARD_ADMIN_PASSWORD` from `server/.env`. A sample ward with made-up homes is ready. The municipality, which approves new wards, signs in on the same page with `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD`. Sample people are never sent an SMS or a call.

**Android app:** `npm run apk -- https://your-server` builds it. This needs the Flutter SDK.

### A two minute demo

1. Install the app on a phone and create an account in the sample ward: Sudurpashchim, Kailali, Janaki, Ward 1, *Purano Ghat*. (With `MUNICIPALITY_NAME` set to a real municipality, the sample ward is there.)
2. On the dashboard press **Send an alert**, choose *Leave now* and mark it as **practice**.
3. The phone sounds the siren. Press **I need help**.
4. Watch the home move to *Need help* on the dashboard, then ask for water in the app and send relief.

## Tests

```bash
docker exec suniyo-db createdb -U suniyo suniyo_test
TEST_DATABASE_URL=postgres://suniyo:local-only@localhost:5432/suniyo_test npm test
npm run typecheck
cd app && flutter test && flutter analyze
```

The 37 server tests run against a real PostgreSQL database. Among other things they check that an alert reaches a connected phone in under 1.5 seconds (server and phone connection on one computer), that only the chosen tole hears it, that a phone without network gets it later exactly once, and that one ward can never see another ward's people. They also check accounts, the identity check, that relief goods never go below zero, that a ward's confirmation reaches the municipality, and that nothing goes out while the SMS switch is off. 13 app tests cover the first pages, a new account, both languages and looks on a small phone, the location in a help request, and updates.

## App updates

When a newer version is published, the app shows a card and one quiet notification. It never does so during an alert, and "Later" hides it. One press downloads it inside the app, and Android asks before installing it. (Up to version 1.2.0 the browser downloads the file.)

To publish: raise `version` in `app/pubspec.yaml`, write what is new in `app/release.json`, run `npm run apk -- https://your-server`, deploy the server first, then upload **both** `data/suniyo.apk` and `data/suniyo.json` to a GitHub Release. The server offers the update only when both files are there and belong together. Version 1.0.0 does not have this check yet, so those phones need one update by hand.

## Privacy and safety

- A ward sees only its own people. Anyone can delete their details from the app.
- Residents register in the app. The ward checks the photo of the citizenship or national ID and can delete it after deciding. These photos are not encrypted in the database yet, so use only made-up IDs in a demo.
- Location is read only when someone asks for help, lets the app find their home ward, or presses "Send where I am now" on their request. It is not followed after that, and anyone can leave it out.
- Passwords and keys are never in this repository.
- Suniyo adds to official flood warnings. It does not replace them.

## What does not work yet

- **SMS goes out through one Android phone** of the office ([textbee](https://textbee.dev), free: 50 a day, 300 a month). That suits a trial. A whole ward in a flood needs a paid SMS service such as Sparrow. While that phone is off, the dashboard says *waiting*, never *sent*.
- **Automatic phone calls** need a paid service, so they are switched off and hidden.
- **Android only**, and the phone needs internet. Strong battery saving on some phones can delay an alert.
- **The SMS switch is for the whole system.** An admin of one ward switches it for all wards.
- **Limits against overload are counted per internet address.** Many families behind one mobile address share a limit, for example 30 help requests in 10 minutes. This has to be raised before real use.
- **Not yet used by a real ward.** The risk rules are our own and need review by hydrologists and local officers.

## Next steps

1. A drill with one ward, measuring how many homes answer and how fast.
2. Connect SMS and calls, for homes without a smartphone.
3. Check the risk rules against past floods.
4. More local languages, such as Tharu.

## Team

| Name | GitHub | Email |
|---|---|---|
| Vivek Bhatt | [@itsaivivek](https://github.com/itsaivivek) | er.vivek.contact@gmail.com |
| Tekendra Bhandari | [@tekendraa7](https://github.com/tekendraa7) | tekendraa67@gmail.com |
| Kishor Bhatt | [@kishor324](https://github.com/kishor324) | kishorbhatt154@gmail.com |

## Data sources

Suniyo does not measure rivers itself. The software fetches this public data automatically. We are not partners of these services, and we have not checked their readings ourselves.

| Source | What Suniyo uses it for |
|---|---|
| [BIPAD Portal](https://bipadportal.gov.np), whose station records name `hydrology.gov.np` as their source | River levels, warning and danger levels, and rain. Asked every 10 minutes. |
| [Open-Meteo](https://open-meteo.com) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), with river data from the Global Flood Awareness System (GloFAS) | Rain forecast and river flow forecast. Asked every 3 hours. |
| © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL) | The map on the dashboard. |

## Built with AI

The hackathon allows AI tools and asks teams to name them. We built Suniyo together with AI, and we are open about it.

| Tool | What we used it for |
|---|---|
| **[Claude](https://claude.com/claude-code)** (Claude Code, by Anthropic) | **Guided code generation:** much of the code of the app, the server and the dashboard was written by Claude from our instructions. **Debugging and fixing errors:** for example the municipality login, merge conflicts and the update button. **Testing:** writing and running the automatic tests, and trying the app on an emulator. **Writing:** this README, the pitch slides and the demo video. |
| **Google Antigravity** | The first version of the municipality admin, ward registration, resident verification and campaigns. |

The idea, the choice of the problem, the decisions about how it should work and the checking of the result are ours, and so is the responsibility for it.

## References

- UDAAN Provincial Hackathon Sudurpashchim, *Problem Statement Booklet* 2026, challenge CD-04
- [NDRRMA situation report 4](https://ndrrma.gov.np/mediafiles/publications/SitRep_4_-_2024_September_Floods_and_Landslides_English.pdf), floods and landslides of September 2024
- [Zurich Climate Resilience Alliance](https://zcralliance.org/blogs/learnings-from-august-24-2014-karnali-river-floods-in-nepal/), lessons from the 2014 Karnali floods
- Open source we build on: [Fastify](https://fastify.dev), [PostgreSQL](https://www.postgresql.org), [pg-boss](https://github.com/timgit/pg-boss), [React](https://react.dev), [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com), [Recharts](https://recharts.org), [Leaflet](https://leafletjs.com), [Lucide](https://lucide.dev), [Flutter](https://flutter.dev) and [textbee](https://textbee.dev)
- Rivers, rain and maps: see [Data sources](#data-sources)
