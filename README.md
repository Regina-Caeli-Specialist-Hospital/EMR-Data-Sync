# Regina Caeli EMR DataSync API

This service is the bridge between the Regina Caeli EMR MySQL database and the Call-Center platform.

Its production hostname is intended to be:

`https://datasync-api.bookingafrica.org/`

The service reads live patient and appointment data from the EMR database, exposes a secure read API, and can optionally push data into the call-center backend. It is intentionally small so it can be deployed alongside the existing EMR system without changing the EMR application itself.

## 1. What This Service Does

The EMR DataSync API does five things:

1. Connects directly to the EMR MySQL database.
2. Reads patient records from the `patient` table.
3. Reads appointment-safe records from the `doctors_diagnosis` table.
4. Exposes token-protected HTTP endpoints that external systems can consume.
5. Optionally pushes batched records into `Call-Center-API`.

The service does not write back into the EMR database.

The service does not modify the existing EMR PHP/application code.

The service is designed to sit beside the existing EMR and safely expose only the data needed for contact sync and appointment reminders.

## 2. Security Model

The API is open in CORS terms, but not open in authorization terms.

That means:

- Any browser or server origin is allowed to send requests.
- Every protected endpoint still requires a valid API token.
- If the token is missing or invalid, the request is rejected with `401 Unauthorized`.

This was done deliberately so you do not need to keep editing CORS allowlists whenever a new frontend, admin console, test host, Postman workspace, or automation server needs access.

### Authentication Headers

Use either of these:

- `Authorization: Bearer <token>`
- `X-API-Key: <token>`

Tokens come from `EMR_API_TOKENS` in the `.env` file.

## 3. Data Exposed by This API

### Patients

Source table:

- `patient`

Fields exposed by the API:

- `id`
- `patient_id`
- `department`
- `title`
- `firstName`
- `middleName`
- `lastName`
- `dateOfBirth`
- `gender`
- `marital_status`
- `nationality`
- `state_of_origin`
- `lga`
- `phone_no`
- `email`
- `profession`
- `state_of_residence`
- `address`
- `date`
- `status`
- `town`
- `permanent_address`
- `status_date`
- `syncTimestamp`

### Appointments

Source table:

- `doctors_diagnosis`

Fields exposed by the API:

- `id`
- `patient_id`
- `name`
- `physician`
- `date_reported`
- `date`
- `appointment`
- `appointment_status`
- `appointmentAt`
- `syncTimestamp`

### Important Privacy Note

The appointment endpoint intentionally does not expose:

- complaint text
- clinical findings
- diagnosis notes
- prescriptions
- surgeries
- treatment details
- recommendations

This was done to reduce unnecessary exposure of sensitive clinical information. The call-center system only needs enough data to identify the patient, doctor, and appointment time for reminders and outreach.

## 4. Why Future Appointments Are the Default

The downstream call-center scheduler creates reminder jobs from imported appointments.

If historical appointments are exported by default, the call-center could immediately queue stale reminders for old visits. To prevent that, the appointment endpoint returns only future appointments by default.

If historical data is required for backfill or audit, the caller can explicitly set:

- `includePast=true`

## 5. Folder Structure

The EMR API project contains:

```text
EMR-API/
├─ server.js
├─ package.json
├─ .env.example
├─ README.md
├─ scripts/
│  └─ run-manual-sync.js
└─ src/
   ├─ app.js
   ├─ config.js
   ├─ database.js
   ├─ routes.js
   ├─ middleware/
   │  ├─ auth.js
   │  └─ error.js
   └─ services/
      ├─ emr.service.js
      ├─ push-sync.service.js
      └─ state.service.js
```

## 6. Prerequisites on the EMR Server

Before installation, make sure the EMR server has:

1. Node.js 18 or newer.
2. npm.
3. Network access from the EMR server to the EMR MySQL database host.
4. Network access from the EMR server to the call-center API host if push mode will be used.
5. A reverse proxy or web server route for `https://datasync-api.bookingafrica.org/`.

### Check Installed Versions

```bash
node -v
npm -v
```

If Node.js is not installed, install Node.js 20 LTS.

## 7. Environment Variables

Copy `.env.example` to `.env` and fill in the values.

### Full Example

```env
NODE_ENV=production
PORT=4100
TRUST_PROXY=true

EMR_DB_HOST=www.bookingafrica.org
EMR_DB_PORT=3306
EMR_DB_USER=regina
EMR_DB_PASSWORD=your-real-password
EMR_DB_NAME=bamed_Regina
EMR_DB_CONNECT_TIMEOUT=10000
EMR_DB_SSL=false

EMR_API_TOKENS=replace-with-a-long-random-token
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX=300
DEFAULT_PAGE_LIMIT=500
MAX_PAGE_LIMIT=1000

SYNC_PUSH_ENABLED=false
SYNC_PUSH_CRON=0 6,18 * * *
SYNC_BATCH_SIZE=500
SYNC_LOOKBACK_MINUTES=1440
SYNC_STATE_FILE=.data/sync-state.json

CALL_CENTER_API_BASE_URL=https://your-call-center-api-host
CALL_CENTER_PUSH_PATH=/api/integrations/hospital-sync/push
CALL_CENTER_PUSH_TOKEN=your-call-center-integration-token
CALL_CENTER_TIMEOUT_MS=30000
```

### Variable Explanation

- `NODE_ENV`: `development` or `production`.
- `PORT`: the local port Node listens on before the reverse proxy forwards traffic.
- `TRUST_PROXY`: set `true` when the app is behind Apache, Nginx, Cloudflare, or any reverse proxy.
- `EMR_DB_HOST`: MySQL host of the EMR database.
- `EMR_DB_PORT`: MySQL port.
- `EMR_DB_USER`: MySQL username.
- `EMR_DB_PASSWORD`: MySQL password.
- `EMR_DB_NAME`: MySQL database name.
- `EMR_DB_CONNECT_TIMEOUT`: MySQL connection timeout in milliseconds.
- `EMR_DB_SSL`: enable only if the MySQL server requires SSL.
- `EMR_API_TOKENS`: one or more API tokens separated by commas.
- `RATE_LIMIT_WINDOW_MS`: rate limit window for `/api/*`.
- `RATE_LIMIT_MAX`: maximum number of requests per window.
- `DEFAULT_PAGE_LIMIT`: default page size for list endpoints.
- `MAX_PAGE_LIMIT`: hard maximum page size.
- `SYNC_PUSH_ENABLED`: enables optional push mode from EMR API to call-center API.
- `SYNC_PUSH_CRON`: cron schedule for optional push mode.
- `SYNC_BATCH_SIZE`: number of records sent per push batch.
- `SYNC_LOOKBACK_MINUTES`: overlap window for incremental push sync.
- `SYNC_STATE_FILE`: local file that stores the last successful push sync watermark.
- `CALL_CENTER_API_BASE_URL`: target base URL for push mode.
- `CALL_CENTER_PUSH_PATH`: target endpoint path in call-center API.
- `CALL_CENTER_PUSH_TOKEN`: call-center integration bearer token.
- `CALL_CENTER_TIMEOUT_MS`: HTTP timeout when calling the call-center API.

## 8. Generating a Strong API Token

Use any of these:

```bash
openssl rand -hex 32
```

or

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Use the generated value in:

- `EMR_API_TOKENS`

If you want multiple consumers with separate tokens, use comma-separated values.

Example:

```env
EMR_API_TOKENS=token-for-console,token-for-postman,token-for-internal-job
```

## 9. Installation Steps on the EMR Server

### Step 1: Place the Project on the Server

Put the project on the server, for example:

```bash
mkdir -p /var/www/bookingafrica/datasync-api
cd /var/www/bookingafrica/datasync-api
```

Copy the project files into that directory.

### Step 2: Install Dependencies

```bash
npm install
```

### Step 3: Create the Environment File

```bash
cp .env.example .env
nano .env
```

Fill in the real values.

### Step 4: Run It Locally First

```bash
npm start
```

Expected log:

```text
[emr-api] listening on port 4100
```

### Step 5: Test Health Before Reverse Proxy

```bash
curl http://127.0.0.1:4100/health
```

Expected response:

```json
{
  "ok": true,
  "service": "emr-api",
  "timestamp": "2026-03-03T12:35:52.076Z"
}
```

## 10. Running the EMR API as a Background Service

Recommended approach: `systemd`.

### Example systemd Service File

Create:

`/etc/systemd/system/regina-emr-datasync.service`

```ini
[Unit]
Description=Regina Caeli EMR DataSync API
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/bookingafrica/datasync-api
ExecStart=/usr/bin/node /var/www/bookingafrica/datasync-api/server.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

Then run:

```bash
sudo systemctl daemon-reload
sudo systemctl enable regina-emr-datasync
sudo systemctl start regina-emr-datasync
sudo systemctl status regina-emr-datasync
```

To view logs:

```bash
journalctl -u regina-emr-datasync -f
```

## 11. Reverse Proxy Setup

The Node app should normally listen internally on port `4100`.

The public hostname `https://datasync-api.bookingafrica.org/` should be terminated by Apache or Nginx and proxied to that port.

### Example Apache VirtualHost

```apache
<VirtualHost *:443>
    ServerName datasync-api.bookingafrica.org

    SSLEngine on
    SSLCertificateFile /path/to/fullchain.pem
    SSLCertificateKeyFile /path/to/privkey.pem

    ProxyPreserveHost On
    ProxyRequests Off
    RequestHeader set X-Forwarded-Proto "https"

    ProxyPass / http://127.0.0.1:4100/
    ProxyPassReverse / http://127.0.0.1:4100/
</VirtualHost>
```

Required Apache modules:

```bash
a2enmod proxy proxy_http headers ssl
systemctl restart apache2
```

### Example Nginx Server Block

```nginx
server {
    listen 443 ssl;
    server_name datasync-api.bookingafrica.org;

    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:4100;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## 12. Endpoint Reference

### `GET /health`

Purpose:

- confirms the service is running
- confirms the service can still talk to MySQL

Authentication:

- no token required

Example:

```bash
curl https://datasync-api.bookingafrica.org/health
```

### `GET /api/v1/patients`

Purpose:

- returns paginated patient records

Authentication:

- required

Query parameters:

- `limit`
- `cursor`
- `updatedSince`
- `onlyContactable`

Example:

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
  "https://datasync-api.bookingafrica.org/api/v1/patients?limit=2&onlyContactable=true"
```

Example response:

```json
{
  "ok": true,
  "data": [
    {
      "id": 48559,
      "patient_id": "83293/03/26",
      "firstName": "ENWEDO",
      "lastName": "OGBONNE",
      "phone_no": "080",
      "email": "",
      "dateOfBirth": "1941-03-03",
      "syncTimestamp": "2026-03-03 05:14:50"
    }
  ],
  "page": {
    "limit": 2,
    "count": 1,
    "hasMore": false,
    "nextCursor": null
  }
}
```

### `GET /api/v1/appointments`

Purpose:

- returns paginated appointment-safe data from `doctors_diagnosis`

Authentication:

- required

Query parameters:

- `limit`
- `cursor`
- `updatedSince`
- `appointmentFrom`
- `appointmentTo`
- `includePast`
- `onlyContactable`

Example:

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
  "https://datasync-api.bookingafrica.org/api/v1/appointments?limit=5"
```

### `GET /api/v1/sync/state`

Purpose:

- returns the stored state of optional push-mode sync

Authentication:

- required

Example:

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
  "https://datasync-api.bookingafrica.org/api/v1/sync/state"
```

### `POST /api/v1/sync/push`

Purpose:

- manually triggers EMR API push mode into `Call-Center-API`

Authentication:

- required

Example:

```bash
curl -X POST \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"fullSync":true}' \
  "https://datasync-api.bookingafrica.org/api/v1/sync/push"
```

Request body:

- `fullSync`: if `true`, ignore the stored watermark
- `patientsOnly`: push only patients
- `appointmentsOnly`: push only appointments
- `onlyContactable`: optional filter

## 13. Pagination

The list endpoints are cursor-based.

If `page.hasMore` is `true`, send the `nextCursor` value back in the next request.

Example:

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
  "https://datasync-api.bookingafrica.org/api/v1/patients?limit=500&cursor=PASTE_NEXT_CURSOR_HERE"
```

This avoids page-number drift while records continue to be created in the EMR.

## 14. Incremental Sync

You can ask only for records updated since a certain timestamp.

Example:

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
  "https://datasync-api.bookingafrica.org/api/v1/patients?updatedSince=2026-03-03%2000:00:00"
```

Accepted forms:

- `YYYY-MM-DD`
- `YYYY-MM-DD HH:mm:ss`
- ISO datetime

## 15. Testing Checklist

Run these after deployment.

### Test 1: Health

```bash
curl https://datasync-api.bookingafrica.org/health
```

Expected:

- HTTP `200`
- `ok: true`

### Test 2: Unauthorized Request

```bash
curl -i https://datasync-api.bookingafrica.org/api/v1/patients
```

Expected:

- HTTP `401`

### Test 3: Authorized Patients Request

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
  "https://datasync-api.bookingafrica.org/api/v1/patients?limit=3&onlyContactable=true"
```

Expected:

- HTTP `200`
- patient array
- page object

### Test 4: Authorized Appointments Request

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
  "https://datasync-api.bookingafrica.org/api/v1/appointments?limit=3"
```

Expected:

- HTTP `200`
- appointment array

### Test 5: Push State

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" \
  "https://datasync-api.bookingafrica.org/api/v1/sync/state"
```

Expected:

- HTTP `200`
- sync state payload

### Test 6: Optional Push Trigger

```bash
curl -X POST \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"fullSync":false}' \
  "https://datasync-api.bookingafrica.org/api/v1/sync/push"
```

Expected:

- HTTP `202`
- accepted sync response

## 16. How the Call-Center Main API Consumes This Service

The main API can now pull from this service directly.

It uses:

- `GET /api/v1/patients`
- `GET /api/v1/appointments`

The main API then:

1. updates hospital patient mirror tables
2. updates hospital diagnosis mirror tables
3. updates call-center contacts
4. creates appointment reminder stages downstream

The main API also runs an automated pull every 3 hours.

That behavior is documented in:

- `Call-Center-API/EMR_DATASYNC.md`

## 17. Optional Push Mode

Push mode still exists, but it is now optional.

There are now two supported models:

### Pull model

Recommended for current setup.

The main API calls:

- `https://datasync-api.bookingafrica.org/api/v1/patients`
- `https://datasync-api.bookingafrica.org/api/v1/appointments`

### Push model

Optional.

The EMR API calls the main API at scheduled intervals using:

- `CALL_CENTER_API_BASE_URL`
- `CALL_CENTER_PUSH_TOKEN`

If pull mode is being used from the main API every 3 hours, push mode can remain disabled.

## 18. Troubleshooting

### Problem: `/health` fails

Check:

- Node service is running
- port is correct
- MySQL credentials are correct
- server can reach MySQL host

### Problem: `401 Unauthorized`

Check:

- token exists in `EMR_API_TOKENS`
- bearer header is correctly formatted
- no extra spaces or missing characters

### Problem: no data returned

Check:

- `onlyContactable=true` may filter out bad phone/email rows
- `updatedSince` may be too recent
- appointment endpoint hides past appointments by default

### Problem: public domain does not respond

Check:

- systemd service is running
- reverse proxy points to the correct local port
- SSL certificates are valid
- firewall allows `443`

## 19. Operational Notes

- CORS is intentionally open to all origins.
- Authorization is mandatory for protected routes.
- Rate limiting still applies to `/api/*`.
- The service is read-only with respect to the EMR database.
- The service stores local sync state only for optional push mode.
- The service is safe to restart; no schema migrations are performed on the EMR database.

## 20. Recommended Production Mode

For your current architecture, the recommended production setup is:

1. Deploy this EMR API on the EMR server.
2. Publish it as `https://datasync-api.bookingafrica.org/`.
3. Set a strong token in `EMR_API_TOKENS`.
4. Configure `Call-Center-API` with:
   - `EMR_SYNC_API_BASE_URL=https://datasync-api.bookingafrica.org`
   - `EMR_SYNC_API_TOKEN=<same token>`
5. Let the main API pull every 3 hours.
6. Leave EMR push mode disabled unless you specifically want bidirectional scheduling ownership to remain on the EMR side.
# EMR-Data-Sync
