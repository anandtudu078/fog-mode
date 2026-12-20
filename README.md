# Fog Mode

**Pan-India two-leg train connection rescue for winter fog, built on serverless AWS in `ap-south-1`.** Compare a planned transfer with live conditions and historical performance before a delay turns a safe connection into a missed one.

<p align="center">
  <a href="https://fog-mode-5uqpty.amplify.app"><img alt="Live Demo" src="https://img.shields.io/badge/Live_Demo-Open_App-16a34a?style=for-the-badge"></a>
  <a href="https://github.com/anandtudu078/fog-mode"><img alt="AWS Serverless ap-south-1" src="https://img.shields.io/badge/AWS-Serverless%20%7C%20ap--south--1-ff9900?style=for-the-badge&logo=amazonaws&logoColor=white"></a>
  <a href="https://github.com/anandtudu078/fog-mode"><img alt="Next.js and React" src="https://img.shields.io/badge/Next.js-React-111827?style=for-the-badge&logo=nextdotjs&logoColor=white"></a>
  <a href="https://github.com/anandtudu078/fog-mode"><img alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-3776ab?style=for-the-badge&logo=python&logoColor=white"></a>
  <a href="https://github.com/anandtudu078/fog-mode"><img alt="Winter Hacks by WeMakeDevs and AWS Builder Center" src="https://img.shields.io/badge/Winter_Hacks-WeMakeDevs%20%2B%20AWS_Builder_Center-6d4aff?style=for-the-badge"></a>
</p>

**Live demo:** [fog-mode-5uqpty.amplify.app](https://fog-mode-5uqpty.amplify.app) · **Repository:** [github.com/anandtudu078/fog-mode](https://github.com/anandtudu078/fog-mode)

## The problem—and the rescue plan

North Indian winter fog can delay an inbound train enough to turn a workable connection into a missed one. Fog Mode evaluates the transfer against current conditions and historical delay and recovery patterns, then gives the traveler a clear **GREEN**, **AMBER**, or **RED** outlook.

- **Route-specific train discovery:** `GET /trains/between` searches the exact From → Destination station-code pair entered by the traveler; stale requests are cancelled instead of replacing newer results.
- **Conditions plus history:** Open-Meteo visibility and weather at supported junctions are cached in memory for 30 minutes. Evaluation combines dataset-derived winter train profiles in `historical_profiles.json` with scenario-matching priors in `history_priors.json`.
- **A buffer that fits the traveler:** Solo, Heavy Luggage, and Family profiles affect estimated transfer time. The monitoring card pairs an animated catch-chance ring with readable `Xh Ym` / `X min` duration formatting.
- **Email alerts without alert spam:** A valid email is required to create a trip. SNS uses a `trip_id` message-attribute filter and dispatches only on transitions into **AMBER** or **RED**; repeated states and stopped trips do not trigger another alert. Confirm the AWS Notifications subscription email to receive messages.

## Serverless architecture

```mermaid
flowchart LR
    Web[AWS Amplify<br/>Next.js + React] --> API[API Gateway HTTP API<br/>fog-mode-api]
    API --> Lambda[AWS Lambda<br/>fog-mode-engine · Python 3.12<br/>ap-south-1]
    Schedule[Amazon EventBridge<br/>rate(5 minutes)] --> Lambda
    Lambda <--> DB[(Amazon DynamoDB<br/>fog_trips · 24h TTL)]
    Lambda --> SNS[Amazon SNS<br/>fog-alerts · trip_id filter]
    Lambda --> Rail[RailRadar API<br/>route trains + live status]
    Lambda --> Weather[Open-Meteo API<br/>junction visibility + weather]
    Lambda -. logs .-> CW[Amazon CloudWatch]
```

| AWS service | Resource | Engineering role |
| --- | --- | --- |
| AWS Amplify | Fog Mode frontend | Hosts the Next.js App Router experience and its public API-base configuration. |
| API Gateway HTTP API | `fog-mode-api` | Routes browser requests to the Lambda handler and supports the frontend’s cross-origin calls. |
| AWS Lambda | `fog-mode-engine` · Python 3.12 · `ap-south-1` | Validates trips, resolves rail and weather data, evaluates connection risk, and handles scheduled monitoring. |
| Amazon DynamoDB | `fog_trips` | Stores monitored trips with a 24-hour `expires_at` TTL and durable `hist#` / `crowd#` feedback aggregates. |
| Amazon SNS | `fog-alerts` | Sends email notifications filtered by the `trip_id` message attribute, with transition-based dispatch. |
| Amazon EventBridge | `rate(5 minutes)` | Invokes the scheduled monitor to re-evaluate active trips. |
| Amazon CloudWatch | Lambda logs | Captures runtime and scheduled-monitor logs for operational diagnosis. |
| External APIs | RailRadar and Open-Meteo | Supplies route-specific train schedules / available live checks and junction weather / visibility, respectively. |

## Engineering highlights

- **Offline winter ETL:** [`scripts/build_winter_profiles.py`](./scripts/build_winter_profiles.py) streams winter (December–February) rows from the Kaggle delay dataset using only the Python standard library and writes compact train, corridor, and junction profiles. No model framework or training workload runs in Lambda.
- **Layered prediction fallback:** exact train profile → station-inferred corridor profile → `DEFAULT_NON_FOG`; the catalog includes North/East fog corridors and `JHARKHAND_BELT`. Metrics include median and p90 delay, recovery per 100 km, and junction crossing baselines.
- **Honest comparison priors:** `history_priors.json` provides curated winter-fog scenario buckets and platform-crossing percentiles. Its sample counts are prior weights—not independently measured or official railway statistics.
- **Server-side credentials:** `RAIL_API_KEY` is read by the Lambda backend and is never shipped in frontend code. Open-Meteo requires no API key.
- **Reliable persistence:** recursive float-to-`Decimal` conversion protects DynamoDB writes; trip records carry `expires_at` for automatic 24-hour TTL cleanup, while feedback aggregates are retained without that trip TTL.
- **Race-safe autocomplete:** `AbortController` cancels obsolete station-pair train requests, and frontend validation rejects results for a different route.
- **Browser and deployment hygiene:** the Lambda centralizes JSON/CORS response headers for `GET`, `POST`, and `OPTIONS`. The deployment ZIP places runtime Python/JSON modules at its root and excludes test modules and `__pycache__` directories.

## API reference

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/trains/between?from=CODE&to=CODE&date=YYYY-MM-DD` | Find trains for the exact station pair and travel date. |
| `POST` | `/trip` | Validate and create a monitored transfer, evaluate risk, and request the email subscription. |
| `GET` | `/status?trip_id=ID` | Retrieve the stored trip and latest evaluation; append `&live=1` to request available live checks. |
| `POST` | `/simulate-delay` | Apply a delay / feed-age scenario and return the updated evaluation. |
| `POST` | `/stop-trip` | Stop monitoring a trip and mark it `STOPPED`. |

The Lambda also exposes `POST /feedback` to record a journey outcome and update durable train-delay and station-crowd aggregates.

## Repository & quick start

```text
.
├── frontend/
│   ├── src/app/                         # App Router and shared-trip route
│   ├── src/components/                  # JourneyComposer, TrainAutocomplete, monitoring/share UI
│   └── src/lib/api.ts                   # Typed API client
├── backend/
│   ├── lambda_function.py               # HTTP API and EventBridge entrypoint
│   ├── handler.py                       # Compatibility Lambda entrypoint
│   ├── alerts.py                        # SNS email subscriptions and transition alerts
│   ├── decision.py                      # Historical profile/prior matching
│   ├── decision_engine.py               # Transfer buffers and GREEN/AMBER/RED evaluation
│   ├── rail_client.py                   # Server-side RailRadar client
│   ├── repository.py                    # DynamoDB persistence
│   ├── route_validation.py              # Route and train validation
│   ├── weather.py                       # Open-Meteo lookup and cache
│   ├── historical_profiles.json         # Dataset-derived winter profiles
│   └── history_priors.json              # Curated comparison priors
└── scripts/
    └── build_winter_profiles.py          # Offline winter-data ETL
```

### Run the frontend locally

Set `NEXT_PUBLIC_API_BASE_URL` in `frontend/.env.local` to the deployed API Gateway base URL, then:

```sh
cd frontend
npm install
npm run dev
```

### Lambda environment variable names

- `TABLE_NAME` — DynamoDB table used by the repository.
- `SNS_TOPIC_ARN` — SNS topic for trip-filtered email subscriptions and alerts.
- `RAIL_API_KEY` — server-side RailRadar access for live train data.

Keep credential values in the Lambda environment or another secure AWS configuration; never commit them or expose them through `NEXT_PUBLIC_*` variables. Open-Meteo has no key requirement.

### Tests and winter-profile rebuild

From the repository root on Windows:

```powershell
.\.venv\Scripts\python.exe -m pytest .\backend
.\.venv\Scripts\python.exe .\scripts\build_winter_profiles.py
```

The ETL reads the Kaggle CSV files from outside Git (default: `D:\archive (1)`; override with `--data-dir`).

## Author

**Anand Tudu** — 3rd Year B.Tech CSE, BIT Sindri<br>
GitHub: [@anandtudu078](https://github.com/anandtudu078) · Portfolio: [my-portfolio-tracker03.vercel.app](https://my-portfolio-tracker03.vercel.app)

## Data attribution

Winter delay observations are derived from **Indian Railways - Delay Dataset** by **RXYDENXD** on Kaggle, licensed under the **MIT License**. Dataset-derived profiles and curated priors are planning aids—not official Indian Railways, NTES, or IRCTC predictions. Always confirm live train status, platforms, and ticket rules with official sources.
