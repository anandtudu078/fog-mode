# Fog Mode

Fog Mode helps travelers plan multi-leg Indian Railways journeys during winter fog. Delays on an arriving train can make a short interchange difficult and lead to a missed connection; Fog Mode estimates the transfer margin using reported delay, feed freshness, station walking time, traveler needs, and fog conditions.

Fog Mode is a planning aid, not an official railway service. Confirm train status, platforms, and ticket rules with official sources before making travel decisions.

## AWS architecture

The application is designed to run in `ap-south-1`:

- **AWS Amplify Hosting** serves the Next.js frontend.
- **API Gateway HTTP API** exposes trip creation, status, delay simulation, monitoring stop, and feedback routes to the frontend.
- **AWS Lambda `fog-mode-engine`**, using Python 3.12, handles those API requests and the scheduled monitor.
- **Amazon DynamoDB `fog_trips`** stores journey-transfer records. Trip items use `expires_at` as the 24-hour TTL timestamp; `hist#...` and `crowd#...` feedback aggregates have no TTL.
- **Amazon SNS `fog-alerts`** delivers zero-spam alerts only when a trip's status changes into `AMBER` or `RED`.
- **Amazon EventBridge** invokes the Lambda on `rate(5 minutes)` to age each stored feed and recompute transfer risk. The scheduled monitor uses stored data only; it does not call RailRadar.

The Lambda execution role should follow least privilege: allow only the DynamoDB `GetItem`, `PutItem`, `UpdateItem`, and `Scan` actions on the `fog_trips` table, and `sns:Publish` on the `fog-alerts` topic. The example policy is in [`backend/iam_policy.template.json`](./backend/iam_policy.template.json). Restrict the role to these resources and actions; do not grant broad account or table access.

## Live train status

Fog Mode can optionally request live and historical train delay data from **RailRadar**, an unofficial third-party train status API. RailRadar is not affiliated with Indian Railways, IRCTC, or CRIS. A lookup occurs only when a traveler explicitly selects **Check live status**; unavailable live data falls back to stored and learned history. The scheduled monitor never calls RailRadar.

Configure `RAIL_API_KEY` as a Lambda environment variable using your deployment's secure configuration process. Do not put this key in frontend code or commit it to source control. The frontend only needs the public API Gateway base URL in `NEXT_PUBLIC_API_BASE_URL`.

## Frontend catalog

The autocomplete suggestions use a clearly labeled sample station and train catalog. The station field also accepts manually typed values, so the sample list is not a restriction. Live delay lookup falls back automatically to stored trip data when the key is missing or RailRadar cannot return a usable response.

## Local frontend

Set `NEXT_PUBLIC_API_BASE_URL` in `frontend/.env.local` to the deployed API Gateway URL, then run:

```bash
cd frontend
npm install
npm run dev
```

The frontend uses the API Gateway routes `/trip`, `/status`, `/simulate-delay`, `/stop-trip`, and `/feedback`. Journey outcomes update historical delay and station crowd aggregates in the existing `fog_trips` table.

## AI coding tools

GitHub Copilot was used as an AI coding assistant during development.
