# Android Tasker Trigger Setup Guide

Trigger monthly bank statement consolidation directly from inside the **Tasker** app on Android using pure built-in Tasker actions—no external plugins, no importable XML files, no Home Screen widgets, and no background polling.

When you run the **`Consolidate Statement`** task inside Tasker, it asks you to pick one of two options:

1. **Latest (Previous Month)** — submits `{}` so the server automatically resolves the previous calendar month (for example, triggering in December consolidates November; triggering in January rolls back to December of the prior year).
2. **Pick Year & Month** — shows an automatic rolling 5-year list (newest first, e.g., `2026` down to `2022`) followed by all 12 zero-padded calendar months (`01 - January` through `12 - December`), then submits `{"yearMonth":"YYYY-MM"}`.

Dismissing any dialog by pressing **Back** or tapping outside stops immediately without sending a request. A single direct HTTP request sends the consolidation job, Tasker reports any network or non-2xx error natively, and a successful run displays an immediate persistent Android notification.

---

## Prerequisites

- **Android phone with Tasker 5.12+ / 6.x** installed (uses native `List Dialog`, `Parse/Format DateTime`, and `HTTP Request` Structured Output).
- **Notifications enabled** for Tasker in Android Settings (**Apps → Tasker → Notifications → Allow**).
- **Private homelab network access**: phone connected to your local Wi-Fi or private VPN.
- **Quick reachability check**: open `https://finance.home.handy-david.dev/api/docs` in your phone's browser and confirm the Swagger UI page loads before starting.
  - *Optional local development override*: if testing against a dev server on your LAN instead of Traefik HTTPS, replace the URL in **A1** with `http://<your-dev-host>:8084/api/consolidations`.

---

## Step-by-Step Tasker Setup (`Consolidate Statement`)

Open **Tasker**, switch to the **TASKS** tab, tap the **`+`** button, name the new task **`Consolidate Statement`**, and tap the checkmark. Then add actions **A1–A19** in order.

### Part 1 — Endpoint URL & Mode Prompt (`A1`–`A4`)

| # | Tasker Action | Exact Settings |
|---|---|---|
| **A1** | **Variables → Variable Set** | **Name**: `%api_url`<br>**To**: `https://finance.home.handy-david.dev/api/consolidations` |
| **A2** | **Input → List Dialog** | **Title**: `Consolidate Statement`<br>**Items**: `Latest (Previous Month),Pick Year & Month`<br>**Continue Task After Error**: **Unchecked (OFF)** *(canceling/Back halts immediately with zero requests)* |
| **A3** | **Task → If** | **Condition**: `%ld_selected_index` `eq` `1` |
| **A4** | **Variables → Variable Set** | **Name**: `%request_body`<br>**To**: `{}` |

> **Tip**: Leaving **Continue Task After Error** **Unchecked (OFF)** on every `List Dialog` (**A2**, **A11**, **A13**) guarantees that pressing **Back** or tapping outside any dialog stops the task cleanly instead of sending a default or partial request.

---

### Part 2 — Rolling 5-Year & Zero-Padded Month Picker (`A5`–`A17`)

| # | Tasker Action | Exact Settings |
|---|---|---|
| **A5** | **Task → Else** | *(no fields)* |
| **A6** | **Variables → Parse/Format DateTime** | **Input Type**: `Now (Current Date And Time)`<br>**Output Format**: `yyyy`<br>**Formatted Variable Names**: `%cur_year` |
| **A7** | **Variables → Variable Set** | **Name**: `%y_1`<br>**To**: `%cur_year - 1`<br>**Do Maths**: **Checked (ON)** |
| **A8** | **Variables → Variable Set** | **Name**: `%y_2`<br>**To**: `%cur_year - 2`<br>**Do Maths**: **Checked (ON)** |
| **A9** | **Variables → Variable Set** | **Name**: `%y_3`<br>**To**: `%cur_year - 3`<br>**Do Maths**: **Checked (ON)** |
| **A10** | **Variables → Variable Set** | **Name**: `%y_4`<br>**To**: `%cur_year - 4`<br>**Do Maths**: **Checked (ON)** |
| **A11** | **Input → List Dialog** | **Title**: `Select Year`<br>**Items**: `%cur_year,%y_1,%y_2,%y_3,%y_4`<br>**Continue Task After Error**: **Unchecked (OFF)** |
| **A12** | **Variables → Variable Set** | **Name**: `%picked_year`<br>**To**: `%ld_selected` |
| **A13** | **Input → List Dialog** | **Title**: `Select Month`<br>**Items** *(single line, comma-separated)*:<br>`01 - January,02 - February,03 - March,04 - April,05 - May,06 - June,07 - July,08 - August,09 - September,10 - October,11 - November,12 - December`<br>**Continue Task After Error**: **Unchecked (OFF)** |
| **A14** | **Variables → Variable Set** | **Name**: `%picked_month`<br>**To**: `%ld_selected` |
| **A15** | **Variables → Variable Split** | **Name**: `%picked_month`<br>**Splitter**: ` - ` *(one space, hyphen, one space — produces zero-padded `%picked_month1`)* |
| **A16** | **Variables → Variable Set** | **Name**: `%request_body`<br>**To**: `{"yearMonth":"%picked_year-%picked_month1"}` |
| **A17** | **Task → End If** | *(no fields)* |

> **Why `01 - January` + `Variable Split`?** Picking `03 - March` and splitting on ` - ` puts the exact zero-padded month code `03` into `%picked_month1` automatically—no extra math or padding rules needed, and the rolling 5-year list updates automatically every January.

---

### Part 3 — Send Request & Notify (`A18`–`A19`)

The task sends one direct request, lets Tasker handle network or non-2xx errors natively, and finishes immediately after showing the queued confirmation notification—no retry loop, no custom fail-case branches, and no background status polling.

| # | Tasker Action | Exact Settings |
|---|---|---|
| **A18** | **Net → HTTP Request** | **Method**: `POST`<br>**URL**: `%api_url`<br>**Headers** *(one per line)*:<br>`Content-Type: application/json`<br>`Accept: application/json`<br>**Body**: `%request_body`<br>**Timeout (Seconds)**: `15`<br>**Structure Output (JSON, etc.)**: **Checked (ON)**<br>**Continue Task After Error**: **Unchecked (OFF)** *(Tasker halts and surfaces any HTTP/network error natively)* |
| **A19** | **Alert → Notify** | **Title**: `Consolidation Queued`<br>**Text**: `Queued %http_data.yearMonth (Job #%http_data.id, status: %http_data.status).` |

Tap the **Back arrow** in Tasker and tap the **checkmark** in the top bar to save your task.

---

## How to Run the Trigger Inside Tasker

1. Open the **Tasker** app.
2. Go to the **TASKS** tab and tap **`Consolidate Statement`**.
3. Tap the **Play (`▶`)** button in the bottom-left corner.
4. Choose **Latest (Previous Month)** (≤2 taps) or **Pick Year & Month** (≤4 taps).

*(No Home Screen shortcut widget or Quick Settings tile is required.)*

---

## End-to-End Verification Walkthrough

Run these 5 checks from inside **Tasker → TASKS → Consolidate Statement → ▶**:

| # | Scenario | What to Do | Expected Result |
|---|---|---|---|
| 1 | **Latest (normal)** | Tap `Latest (Previous Month)` | Notification `Consolidation Queued` showing previous calendar month and `Job #<id>` (no date picker shown; ≤2 taps, <5s) |
| 2 | **Pick Year & Month (zero-padded)** | Tap `Pick Year & Month` → current year → `03 - March` | Notification `Consolidation Queued` showing `<YYYY>-03` and `Job #<id>` (≤4 taps, <15s) |
| 3 | **Cancel at Mode** | Press **Back** or tap outside the Mode dialog | Stops immediately; **no notification**, **no job queued** |
| 4 | **Cancel at Year** | Tap `Pick Year & Month`, then press **Back** | Stops immediately; **no notification**, **no job queued** |
| 5 | **Cancel at Month** | Pick a year, then press **Back** at the Month dialog | Stops immediately; **no notification**, **no job queued** |

### Optional Server Smoke Check (`curl`)

To confirm the server side independently from a computer on the homelab network:

```bash
curl -i -X POST https://finance.home.handy-david.dev/api/consolidations \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -d '{}'
```

Expect `202 Accepted` (or `409 Conflict` if a job for the previous month is already active).

---

## Troubleshooting

Because **A18** leaves **Continue Task After Error** **Unchecked (OFF)**, Tasker handles network and non-2xx HTTP errors natively (displaying the error indicator when run inside Tasker):

- **Tasker shows a request/connection error on A18**: Confirm your phone is on home Wi-Fi or connected to your private VPN, and verify `https://finance.home.handy-david.dev/api/docs` loads in Chrome/Firefox on the same phone.
- **TLS / SSL certificate error over HTTPS**: Ensure your device trusts the homelab proxy certificate, or temporarily enable **Trust Any Certificate** inside **A18** while diagnosing.
- **Notification literally prints `%http_data.yearMonth` or `%http_data.id`**: Open **A18 (`HTTP Request`)** and make sure **Structure Output (JSON, etc.)** is **Checked (ON)**.
- **Pressing Back on a dialog still sends a request**: Open **A2**, **A11**, and **A13** (`List Dialog`) and make sure **Continue Task After Error** is **Unchecked (OFF)**.
- **HTTP `409` error on A18**: A consolidation run for that month is already `PENDING` or `IN_PROGRESS`. Wait for it to finish (inspect recent jobs at `https://finance.home.handy-david.dev/api/consolidations`), then re-run if needed.
- **HTTP `400` error on A18**: A future month cannot be consolidated yet, or the JSON body in **A16** has a typo—verify **A15** splits `%picked_month` on ` - ` (with spaces around the hyphen).
