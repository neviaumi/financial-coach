# Financial Coach Plugin & Subagents Guide

This directory contains the `financial-coach` Antigravity plugin and its custom
subagent prompt references:

- **`financial-coach/plugin.json`**: Plugin manifest.
- **`financial-coach/agents/statement-extractor.md`**: Reference prompt
  documenting multi-bank PDF extraction rules (`AMEX`, `Barclays`, `Chase`,
  `HSBC`), cut-off date inspection, and cash-on-hand balance calculation.
- **`financial-coach/agents/statement-classifier.md`**: Reference prompt
  documenting `merchantCategoryCode` classification (`bank-statement/mcc.ts`)
  and `aiReview` financial coaching commentary formatting.

> [!NOTE]
> Scheduled sidecar automations (`financial-coach-daily-sync` and
> `financial-coach-monthly-consolidate`) and the local `scripts/rclone.sh`
> Docker wrapper have been **retired and removed**. Raw bank statements and
> consolidated monthly outputs (`YYYY-MM.json` and `YYYY-MM.pdf`) are now stored
> in shared local file storage (`storage-api`), and monthly consolidation is
> triggered on demand via `POST /api/consolidations` (processed by the isolated
> `financial-coach-worker` service).

---

## One-Time Host Cleanup (Retired Sidecars)

If you previously installed the retired sidecars on your host machine, remove
them so no scheduled timers remain active:

```bash
rm -rf ~/.gemini/config/sidecars/financial-coach-daily-sync \
       ~/.gemini/config/sidecars/financial-coach-monthly-consolidate
```

Confirm neither automation appears in the Antigravity **Automations** dashboard
(`sidecar://dashboard`).

---

## Optional: Link Plugin & Reference Subagents

Run from the **`financial-coach` project root**:

```bash
PROJECT_ROOT="$(pwd)"

mkdir -p ~/.gemini/config/plugins ~/.gemini/config/agents

ln -sfn "${PROJECT_ROOT}/.gemini/config/plugins/financial-coach" ~/.gemini/config/plugins/financial-coach

for a in "${PROJECT_ROOT}"/.gemini/config/plugins/financial-coach/agents/*.md; do
  [ -f "$a" ] || continue
  AGENT_NAME="$(basename "$a" .md)"
  mkdir -p "${PROJECT_ROOT}/.agents/agents/${AGENT_NAME}" ~/.gemini/config/agents/"${AGENT_NAME}"
  ln -sfn "$a" "${PROJECT_ROOT}/.agents/agents/${AGENT_NAME}/agent.md"
  ln -sfn "$a" ~/.gemini/config/agents/"${AGENT_NAME}/agent.md"
done
```
