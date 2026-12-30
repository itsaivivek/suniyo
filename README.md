# सुनियो · Suniyo

**A flood warning only counts when someone has heard it.**

*Suniyo* means "heard". It is a flood warning and help system for one ward in Nepal. The ward sees the river rising, sounds a siren on people's phones, and then sees, home by home, who got the warning, who is safe and who needs help.

[**Live dashboard**](https://suniyo-mvf3.onrender.com) · [**Get the Android app**](https://suniyo-mvf3.onrender.com/get) · Demo video: <!-- TODO: add the link -->_to be added_

> The live server is on a free plan. It sleeps when nobody uses it, so the first page can take a minute.

![Ward dashboard: flood risk, homes registered, help requests, the last alert and live river levels](images/dashboard.png)

## The problem

- In the floods and landslides of September 2024, **250 people died, 18 were missing and 178 were injured** across Nepal ([NDRRMA situation report 4, 16 October 2024](https://ndrrma.gov.np/mediafiles/publications/SitRep_4_-_2024_September_Floods_and_Landslides_English.pdf)).
- A warning that is sent is not always a warning that works. After the August 2014 Karnali floods, a review linked the heavier losses along the Babai river in Bardiya partly to **problems in communicating warnings and to how people saw their own risk** ([Zurich Climate Resilience Alliance](https://zcralliance.org/blogs/learnings-from-august-24-2014-karnali-river-floods-in-nepal/)).

River levels are already public. What a ward office cannot see is the last step: *did the family by the river hear it, and are they safe?*

## What Suniyo does

| | For the ward office | For a family |
|---|---|---|
| **Before** | River levels, rain and forecasts for the ward, with the reason for every risk level | The same risk on the phone, in Nepali or English |
| **Warning** | Choose the toles, write or record a message, send | A siren at full alarm volume, even on silent, over the lock screen |
| **Answer** | Lists that fill up live: *need help*, *no answer yet*, *safe* | One press: **I am safe** or **I need help** |
| **Asking back** | See each request, write to the family, send a team | A notification for every step the ward takes |
| **Relief** | Rescue and medical first, stock per organisation, a check for repeat deliveries | Ask for help with the place where they are right now, and confirm that it really arrived |

**The municipality** is the parent of its wards. It checks new wards, follows rivers, rain and forecasts for all of them, keeps the store of relief goods (what the Red Cross, the scouts and others gave, and where it went), and answers what the wards ask for.

**Every place in Nepal:** a family chooses province, district, municipality, ward and tole. If their ward office has not joined yet, river and rain news still works, and the app says honestly that help has to be called by phone.

![App: login, choosing the home, first screen, and the profile at night and by day](images/app.png)

![Municipality: risk and weather by ward, river levels and the readiness list](images/municipality.png)

![One alert on the dashboard: who needs help, who has not answered, who is safe](images/alert.png)

<sub>All people, phone numbers and places in the pictures are made up. The river levels are real readings from 29 and 30 December 2026. The app pictures are from a phone connected to a test server.</sub>

## What makes it different

1. **It closes the loop.** Every alert is tracked per person: reached the phone, seen, answered. "Reached" is only counted when the phone itself confirms it.
2. **It does not depend on Google.** The app keeps its own connection to the ward's server, so alerts also reach phones without Google services. Firebase is an optional second way in.
3. **It expects the network to fail.** Answers and help requests are saved on the phone first and sent when the network is back. Alerts that were missed arrive on reconnect.
4. **It can explain itself.** Risk comes from [a short set of plain rules](server/src/risk.ts), not a black box, and **a person always decides** whether to alert.
5. **It is honest.** If SMS is not connected, the dashboard says so. Nothing is ever shown as sent when it was not.
6. **Only the family can close a relief request.** "Delivered" is not the end. "No, it did not arrive" puts the request back at the start.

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

The 33 server tests run against a real PostgreSQL database. Among other things they check that an alert reaches a connected phone in under 1.5 seconds (server and phone connection on one computer), that only the chosen tole hears it, that a phone without network gets it later exactly once, and that one ward can never see another ward's people. They also check accounts, the identity check, and that relief goods never go below zero. 13 app tests cover the first pages, a new account, both languages and looks on a small phone, the location in a help request, and updates.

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

We built Suniyo together with AI, and we are open about it. We used Claude (Claude Code) and **[other AI tools: add the names, or delete this]** to write code for the app, the server and the dashboard, to test and debug it, to fix errors and to write this README. The idea and the decisions are ours, and so is the responsibility for the result.
