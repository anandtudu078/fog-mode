# Fog Mode

**Winter-fog connection rescue for Indian Railways.** Fog Mode is a pan-India, two-leg journey planner that compares current train delays with historical December–February performance and recovery rates to estimate whether a passenger can make a connection: **GREEN**, **AMBER**, or **RED**.

### Live architecture

The frontend is hosted on AWS Amplify, with the API and scheduled monitoring running in `ap-south-1`.

```mermaid
flowchart LR
    Web[Next.js frontend<br/>AWS Amplify] --> API[API Gateway HTTP API<br/>POST /trip · GET /status<br/>POST /simulate-delay · POST /stop-trip]
    API --> Engine[AWS Lambda<br/>fog-mode-engine · Python 3.12<br/>ap-south-1]
    Engine <--> DB[(DynamoDB<br/>fog_trips · 24h trip TTL)]
    Engine --> Alerts[Amazon SNS<br/>fog-alerts · trip_id FilterPolicy]
    Schedule[Amazon EventBridge<br/>rate(5 minutes)] --> Engine
```

The API also accepts `POST /feedback` for journey outcomes. SNS alerts are sent on qualifying `AMBER`/`RED` state changes; duplicate states and stopped trips do not generate repeat alerts. Fog Mode is a planning aid, not an official railway service—confirm live status, platforms, and ticket rules with official sources.

### Key engineering highlights

- **Offline winter-fog ETL:** [`scripts/build_winter_profiles.py`](./scripts/build_winter_profiles.py) streams the Kaggle Indian Railways Delay Dataset (about 969 MB for `combined_delay.csv`), retaining December, January, and February observations. Python standard-library code produces the compact [`backend/historical_profiles.json`](./backend/historical_profiles.json) (1.23 MB); no runtime ML framework or external prediction service is needed.
- **Three-tier prediction fallback:** exact train profile → inferred corridor profile (seven North/East fog corridors plus `JHARKHAND_BELT`) → `DEFAULT_NON_FOG` for remaining routes across Indian Railways. The Jharkhand corridor includes `DHN`, `RNC`, `HTE`, `TATA`, `BKSC`, `JSME`, `KQR`, and `GMO`.
- **Historical metrics:** profiles include `median_delay_min`, `p90_delay_min`, `recovery_rate_min_per_100km`, and winter sample counts. Junction profiles add baseline platform-crossing minutes for major hubs.
- **Zero-spam alerts:** SNS subscriptions filter on the `trip_id` message attribute, and transition gating limits notifications to `AMBER`/`RED` changes.
- **Automatic trip cleanup:** DynamoDB `fog_trips` trip records carry an `expires_at` timestamp for the 24-hour TTL. Feedback history and crowd aggregates are retained separately from expiring trip records.

### Tech stack

| Layer | Technologies |
| --- | --- |
| Frontend | Next.js, React, TypeScript, Tailwind CSS, AWS Amplify, `sessionStorage` journey-draft persistence |
| API & compute | API Gateway HTTP API (`fog-mode-api`), AWS Lambda (`fog-mode-engine`), Python 3.12, `ap-south-1` |
| Database & scheduling | Amazon DynamoDB (`fog_trips`, 24-hour trip TTL), Amazon EventBridge (`rate(5 minutes)`) |
| Alerting | Amazon SNS (`fog-alerts` email topic, `MessageAttributes` FilterPolicy on `trip_id`) |
| Data & ETL | Python standard library: `csv`, `json`, `math`, `statistics`, `collections`, `pathlib`; Kaggle Indian Railways Delay Dataset by RXYDENXD (MIT License) |
| Testing & development | Python `unittest`/`pytest` (`test_decision.py`, `test_winter_profile_builder.py`), Windows PowerShell, isolated `.venv`, Git and GitHub |

### Repository structure & quick start

```text
.
├── backend/       Lambda handlers, decision engine, historical profiles, and tests
├── frontend/      Next.js App Router application
└── scripts/       Offline winter-profile ETL builder
```

**Run backend tests** from the repository root:

```powershell
.\.venv\Scripts\python.exe -m pytest .\backend
```

**Rebuild winter profiles** (raw Kaggle CSVs stay outside Git; the script defaults to `D:\archive (1)`, or pass `--data-dir` for another location):

```powershell
.\.venv\Scripts\python.exe .\scripts\build_winter_profiles.py
```

**Run the frontend:** set `NEXT_PUBLIC_API_BASE_URL` in `frontend/.env.local` to the deployed API Gateway base URL, then run:

```powershell
Set-Location .\frontend
npm ci
npm run dev
```

**Package and deploy the Lambda** from the repository root. This packages backend Python and JSON files at the archive root, excluding tests and raw CSVs, then updates the function in `ap-south-1`:

```powershell
python -c "import pathlib,zipfile; files=[p for p in pathlib.Path('backend').iterdir() if p.is_file() and p.suffix in ('.py','.json') and not (p.suffix=='.py' and p.name.startswith('test_'))]; z=zipfile.ZipFile('fog-mode-engine.zip','w',zipfile.ZIP_DEFLATED); [z.write(p,p.name) for p in files]; z.close()"
aws lambda update-function-code --function-name fog-mode-engine --zip-file fileb://fog-mode-engine.zip --region ap-south-1
```

Configure `SNS_TOPIC_ARN` and any third-party credentials as secure Lambda environment variables; never commit secrets or place them in frontend code. SMS is disabled unless explicitly enabled and configured for applicable TRAI DLT requirements.

### Data source & attribution

Winter delay observations are derived offline from **Indian Railways - Delay Dataset**, published on Kaggle by **RXYDENXD** under the **MIT License**. The resulting historical profiles and junction crossing baselines are planning estimates, not live railway data or official platform-routing guidance.
