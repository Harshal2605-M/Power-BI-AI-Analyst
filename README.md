# Power BI MCP AI Analyst

[![React 19](https://img.shields.io/badge/React-19-61dafb.svg?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178c6.svg?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.0-646cff.svg?style=flat-square&logo=vite)](https://vitejs.dev/)
[![Express 5](https://img.shields.io/badge/Express-5.2-000000.svg?style=flat-square&logo=express)](https://expressjs.com/)
[![Google Gemini](https://img.shields.io/badge/AI-Gemini%203.5%20Flash%20Lite-8e75ff.svg?style=flat-square&logo=google)](https://ai.google.dev/)
[![Power BI MCP](https://img.shields.io/badge/Protocol-Power%20BI%20Modeling%20MCP-10b981.svg?style=flat-square)](https://github.com/modelcontextprotocol)

An autonomous, model-agnostic **Generative AI Business Intelligence Analyst** for Microsoft Power BI. Connect a live **Power BI Desktop** semantic model via the **Power BI Modeling Model Context Protocol (MCP)** server, ask business questions in plain English, and let Google Gemini generate schema-grounded DAX queries that are validated before execution and rendered as interactive charts and tables.

- **Hosted Frontend:** [https://power-bi-ai-analyst.vercel.app](https://power-bi-ai-analyst.vercel.app) *(requires a running local Windows backend bridge + Power BI Desktop for live DAX execution)*

---

# How to Use Power BI MCP AI Analyst

This step-by-step guide walks you through setting up and running Power BI MCP AI Analyst from scratch on Windows.

### 1. Prerequisites and Required Software
- **Operating System:** Windows 10/11 (required for Power BI Desktop and `powerbi-modeling-mcp.exe`).
- **Node.js:** Node.js v20+ (with `npm`).
- **Microsoft Power BI Desktop:** Installed (Microsoft Store App or MSI installer).
- **Power BI Modeling MCP Server:** `powerbi-modeling-mcp.exe` (placed at `mcp-server/powerbi-modeling-mcp.exe`, or detected at the configured local MCP extension path in `server.cjs`).
- **Google Gemini API Key:** From [Google AI Studio](https://aistudio.google.com/).

### 2. Clone and Install the Project
```powershell
git clone <your-repository-url>
cd powerbi-mcp-analyst
npm install
```

### 3. Configure the Gemini API Key
Create a `.env` file in the project root (never commit `.env` to Git) and add your Gemini API key:
```env
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
```
> `server.cjs` reads `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) and defaults `GEMINI_MODEL` to `gemini-3.5-flash-lite`.

### 4. Configure Environment Variables (Optional)
For local development, default ports and timeouts work out of the box. You can optionally set:
```env
PORT=3001
ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
BRIDGE_AUTH_TOKEN=
POWERBI_READY_RETRY_INTERVAL_MS=1500
POWERBI_READY_TIMEOUT_MS=25000
POWERBI_READY_MAX_ATTEMPTS=10
MCP_REQUEST_TIMEOUT_MS=30000
```
*(If exposing your local backend through a tunnel to the Vercel frontend, `BRIDGE_AUTH_TOKEN` is **required**.)*

### 5. Start the Backend and Frontend
Open **two** terminal windows in the project root:

- **Terminal 1 — Start the Express + MCP Gateway (`server.cjs` on port `3001`):**
  ```powershell
  npm run server
  ```
- **Terminal 2 — Start the React + Vite Frontend (on port `5173`):**
  ```powershell
  npm run dev
  ```
Open your browser to `http://localhost:5173`.

### 6. Open Power BI Desktop and Prepare a Semantic Model
1. Launch **Microsoft Power BI Desktop** on the same Windows machine.
2. Open any `.pbix` file (or use the **PBIX File Studio** tab in the web app to upload a `.pbix` / `.pbit` file and click **"Open in Power BI Desktop & Connect"**).
3. Wait for Power BI Desktop to finish loading the report and its local Analysis Services (`msmdsrv.exe`) engine.

### 7. Connect the Application to Power BI
- **Automatic / One-Click Connect:** `server.cjs` scans Power BI Desktop `AnalysisServicesWorkspaces` (`msmdsrv.port.txt`) for running instances.
- In the web app, check the connection status in the header or open **Settings** / **PBIX File Studio** to select a discovered instance (`Connect & Verify: <ModelName> (localhost:<port>)`) or call `POST /api/connect`.
- If you uploaded a `.pbix` in **PBIX File Studio**, metadata extraction (`pbixParser.ts`) happens in-browser first; you must still click **"Open in Power BI Desktop & Connect"** (or verify an already-open instance) to reach `connected_ready` for live queries.

### 8. Verify the Connected Semantic Model
When connecting via **PBIX File Studio**, the app calls `POST /api/pbix/verify-identity` to compare the live model's window title and user tables against the uploaded `.pbix` metadata (`tableOverlapRatio >= 0.7` and `windowTitleMatch`). The banner updates to:
- `Connected & Verified: <modelIdentity>` (`connected_ready`)

### 9. Explore Tables, Columns, Measures, and Relationships
Click **Schema Explorer** in the left navigation sidebar (`explorer` tab) to browse dynamically discovered:
- User tables (with internal `LocalDateTable_` / `DateTableTemplate_` tables separated)
- Columns and data types
- Explicit DAX measures (`measureDiscovery.cjs`)
- Relationships and cardinality (`relationshipDiscovery.cjs`)

### 10. Ask Questions Using Natural Language
1. Switch to the **Analytics** tab (`overview`).
2. Click the chat input (`"Ask any question about your data..."`).
3. Type a question and submit.

### 11. How Natural-Language Questions Are Converted into DAX
Using the practical example:
> **User question:** `"Show me the total usage by region."`

1. The frontend sends `POST /api/ask` with `{ question: "Show me the total usage by region.", requireLive: true, expectedDataSource }`.
2. `server.cjs` verifies the active live connection and `expectedDataSource`, then loads the cached/discovered semantic schema (`fetchFullSchema()`).
3. `buildSystemPrompt()` (`schemaPrompt.cjs`) constructs a schema-grounded prompt containing the live model's tables, columns, bounded categorical values, measures (with Scope Notes), relationships, and date intelligence metadata.
4. Gemini (`gemini-3.5-flash-lite`) returns structured JSON containing the generated DAX (for example, using `SUMMARIZECOLUMNS` grouped by the region column and summing the usage column), an explanation, and follow-up suggestions.

### 12. How DAX Validation and Schema Grounding Work
Before any query touches Power BI Desktop, `executeGroundedAsk()` (`schemaGrounding.cjs`) runs deterministic checks:
1. **Unsupported-Concept Check:** Rejects questions asking for concepts absent from the live schema before/after LLM generation.
2. **Object Validity (`validateDaxAgainstSchema`):** Verifies every referenced table, column, and measure exists in the live schema (blocking hallucinated objects).
3. **Intent-to-Schema Grounding (`validateIntentToSchemaGrounding`):** Detects unrequested inline filters (e.g., copying a `service = "Storage"` filter from an unrelated measure), missing explicit date context, and unverified `FILTER()` predicates.
4. **Pre-Execution Gate (`evaluatePreExecutionGate`):** Deterministically blocks execution unless both object validity and intent grounding pass.

### 13. How Queries Execute Through Power BI MCP
Once the pre-execution gate allows the query:
1. `server.cjs` calls `executeDax(daxQuery)` which dispatches a JSON-RPC `tools/call` to `powerbi-modeling-mcp.exe` (`dax_query_operations`, `operation: "Execute"`).
2. `powerbi-modeling-mcp.exe` executes the DAX against Power BI Desktop's local `msmdsrv.exe` tabular engine.
3. `executeDax()` inspects MCP error envelopes (`isError`, `payload.success === false`), normalizes column keys, and returns `{ columns, rows, executionTimeMs }`.

### 14. How Users View Query Results
The **Analytics** workspace renders:
- An **interactive chart** (auto-selected Bar, Line, Donut, or Table layout) or searchable data grid.
- The **generated DAX query** (also inspectable/editable in the Developer DAX Console with placeholder `"EVALUATE SUMMARIZECOLUMNS( ... )"`).
- **Explanation & contextual follow-up suggestions** tailored to the active model.

### 15. How to Troubleshoot Common Errors
| Symptom / Error | Cause | Resolution |
|---|---|---|
| `Not connected to any live Power BI model` (HTTP `503`) | Power BI Desktop is closed or `/api/connect` hasn't succeeded | Open a `.pbix` in Power BI Desktop, wait 10–25s for `msmdsrv.exe`, and click Connect / refresh `/api/instances`. |
| `Model mismatch: expected "...", but active model is "..."` (HTTP `409`) | Active Power BI Desktop window switched to a different model | Reconnect or re-verify the target model in **PBIX File Studio**. |
| `Semantic model schema not yet available` (HTTP `503`) | Model is still warming up after cold start | Wait a few seconds and retry; tune `POWERBI_READY_TIMEOUT_MS` if opening large PBIX files. |
| `401 Unauthorized` / `403 Forbidden` on `/api/*` | Accessing via tunnel without matching `BRIDGE_AUTH_TOKEN` | Set `BRIDGE_AUTH_TOKEN` in `.env` and enter the same token in **Settings** (`x-bridge-token`). |
| `clarificationNeeded: true` / blocked query | Question is ambiguous across tables/metrics or asks for unsupported concepts | Specify the exact table, metric, or filter requested (e.g., `"total usage_units in Gold_final"`). |

---

## Table of Contents

- [How to Use Power BI MCP AI Analyst](#how-to-use-power-bi-mcp-ai-analyst)
- [1. Project Overview](#1-project-overview)
- [2. Key Features](#2-key-features)
- [3. Screenshots & Architecture Visuals](#3-screenshots--architecture-visuals)
- [4. Technical Architecture](#4-technical-architecture)
- [5. Dynamic Discovery and Model-Agnostic Design](#5-dynamic-discovery-and-model-agnostic-design)
- [6. Evaluation and Testing](#6-evaluation-and-testing)
- [7. Installation and Setup](#7-installation-and-setup)
- [8. API Documentation](#8-api-documentation)
- [9. Security and Reliability](#9-security-and-reliability)
- [10. Deployment](#10-deployment)
- [11. Project Status and Roadmap](#11-project-status-and-roadmap)
- [12. Project Structure](#12-project-structure)
- [13. Contributing and License](#13-contributing-and-license)

---

## 1. Project Overview

**Power BI MCP AI Analyst** bridges natural-language business intelligence with live **Power BI Desktop** semantic models using the **Model Context Protocol (MCP)**.

### The Problem It Solves
Business users often need ad-hoc answers from Power BI semantic models without knowing DAX, while generic LLM chatbots frequently hallucinate table names, invent metrics not present in the model, or fabricate numbers from static metadata.

### Objectives & What Makes It Different from a Basic Chatbot
1. **Zero Simulated Data in Live Mode:** Answers come from genuine `dax_query_operations` execution against Power BI Desktop's Analysis Services engine (`msmdsrv.exe`), never LLM-invented rows.
2. **Dynamic Model Discovery:** Instead of hardcoding a specific dataset, the backend inspects the connected model at runtime (`INFO.TABLES()`, `measure_operations`, `relationship_operations`, date profiling, and bounded categorical sampling).
3. **Deterministic Pre-Execution Guardrails:** Every generated DAX query must pass object-existence validation, intent-to-schema grounding, and a deterministic pre-execution gate before Power BI executes it.

---

## 2. Key Features

### Implemented & Verified
- **Natural-Language-to-DAX Generation:** Uses Google Gemini (`gemini-3.5-flash-lite` via OpenAI-compatible endpoint) with dynamic schema prompts (`schemaPrompt.cjs`).
- **Power BI Desktop & MCP Integration:** Auto-discovers local Analysis Services ports (`msmdsrv.port.txt`) for Store App and MSI Power BI Desktop installations, manages `powerbi-modeling-mcp.exe` over `stdio` JSON-RPC, and implements cold-start readiness retries (`connectWithReadinessRetry`).
- **Dynamic Schema, Measure, Relationship & Date Discovery:** Modular `.cjs` discovery pipeline (`measureDiscovery.cjs`, `relationshipDiscovery.cjs`, `dateIntelligence.cjs`, `schemaValueDiscovery.cjs`, `multiTableDiscovery.cjs`).
- **DAX Validation & Schema Grounding (`schemaGrounding.cjs`):** Pre-LLM unsupported-concept detection, `validateDaxAgainstSchema()`, `validateIntentToSchemaGrounding()`, and `evaluatePreExecutionGate()`.
- **PBIX Upload & Semantic-Model Identity Verification:** In-browser `.pbix`/`.pbit` parsing (`pbixParser.ts`), `/api/pbix/upload-and-open`, `/api/open-pbix`, and `/api/pbix/verify-identity` (`tableOverlapRatio >= 0.7` + window title match), plus `expectedDataSource` pinning (`HTTP 409` on mismatch).
- **Multi-Table Record-Count Discovery (`multiTableDiscovery.cjs`):** Handles ambiguous `"main table"` / `"row count"` questions by validating and running per-table `COUNTROWS` queries across visible user tables.
- **Result Presentation & Developer Console:** Interactive React/Chart.js/SVG charts, searchable data grid, and direct `EVALUATE` DAX execution via `/api/query`.

### Experimental / Unverified / Incomplete
- **Microsoft Fabric XMLA (`POST /api/connect-fabric`):** Endpoint and UI inputs exist to build MSOLAP `powerbi://` connection strings, **but live Fabric XMLA / OAuth authentication has not been verified in evaluation** and should be treated as unverified/experimental.
- **Prompt `v6` (`evaluation/phase4/proposed_prompt_v6.md`):** Draft optimization only — **not activated** in production (`schemaPrompt.cjs` remains on frozen `v5`).
- **Multi-Turn Conversational Context:** Deferred (`GD041`–`GD045` are excluded from single-turn evaluation).
- **Phase 5 Semantic Execution Validation:** Offline readiness audit and 10-case pilot proposal are complete; live Phase 5 pilot execution has **not** yet been run.

---

## 3. Screenshots & Architecture Visuals

- **System Architecture Diagram:** [public/architecture-diagram.svg](public/architecture-diagram.svg)
- **UI Preview Asset:** [src/assets/hero.png](src/assets/hero.png)

![Power BI MCP Analyst Architecture](public/architecture-diagram.svg)

---

## 4. Technical Architecture

- **Frontend:** React 19, TypeScript 6, Vite 8, `lucide-react`, `chart.js` / `react-chartjs-2`, `jszip` (for in-browser `.pbix`/`.pbit` extraction).
- **Backend Gateway:** Node.js + Express 5 (`server.cjs`, default port `3001`) with `cors`, `dotenv`, and `openai` SDK (`v6.39.0`) pointed at `https://generativelanguage.googleapis.com/v1beta/openai/` using `GEMINI_MODEL` (`gemini-3.5-flash-lite` by default).
- **MCP & Power BI Engine:** `powerbi-modeling-mcp.exe` spawned over `stdio` JSON-RPC (`MCP_REQUEST_TIMEOUT_MS=30000`), connecting to local Power BI Desktop (`msmdsrv.exe`).

### A. Overall System Architecture

```mermaid
flowchart TD
    subgraph Client["Frontend (React 19 + TypeScript + Vite :5173)"]
        UI["Analytics Copilot UI"]
        Explorer["Schema Explorer"]
        PbixStudio["PBIX File Studio"]
        Console["Developer DAX Console"]
    end

    subgraph Backend["Express MCP Gateway (server.cjs :3001)"]
        API["REST API (/api/ask, /api/query, /api/schema, /api/pbix/*)"]
        Discovery["Dynamic Discovery (Measures, Relationships, Dates, Values, Multi-Table)"]
        Grounding["Schema Grounding & Pre-Execution Gate (schemaGrounding.cjs)"]
        Bridge["JSON-RPC stdio Bridge + Readiness Retry"]
    end

    subgraph AI["LLM Tier"]
        Gemini["Google Gemini (gemini-3.5-flash-lite via OpenAI-compatible API)"]
    end

    subgraph PBI["Power BI Local Engine"]
        MCP["powerbi-modeling-mcp.exe"]
        SSAS["Power BI Desktop (msmdsrv.exe)"]
    end

    UI --> API
    Explorer --> API
    PbixStudio --> API
    Console --> API
    API --> Discovery
    API --> Grounding
    API --> Gemini
    Grounding --> Bridge
    Bridge --> MCP
    MCP --> SSAS
```

### B. End-to-End Question Execution Workflow

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant App as React Frontend
    participant Server as Express Gateway (server.cjs)
    participant Ground as schemaGrounding.cjs
    participant Gemini as Gemini (gemini-3.5-flash-lite)
    participant MCP as powerbi-modeling-mcp.exe
    participant PBI as Power BI Desktop (msmdsrv)

    User->>App: "Show me the total usage by region."
    App->>Server: POST /api/ask { question, requireLive: true, expectedDataSource }
    Server->>Server: Check bridge.activeConnection & expectedDataSource
    Server->>Server: fetchFullSchema() (model-scoped cache + discovery modules)
    Server->>Ground: Pre-LLM unsupported-concept & multi-table checks
    Server->>Gemini: buildSystemPrompt(schema) + question
    Gemini-->>Server: JSON { dax, explanation, suggestions }
    Server->>Ground: validateDaxAgainstSchema() + validateIntentToSchemaGrounding()
    Server->>Ground: evaluatePreExecutionGate()
    alt Gate Blocked
        Server-->>App: HTTP 200 { clarificationNeeded: true, dax: "", message }
    else Gate Allowed
        Server->>MCP: tools/call dax_query_operations (Execute)
        MCP->>PBI: Execute DAX on Tabular Model
        PBI-->>MCP: Result rows & executionTimeMs
        MCP-->>Server: JSON payload
        Server-->>App: { executionMode: "live", dax, columns, rows, explanation, suggestions }
        App-->>User: Render Chart / Table + DAX + Suggestions
    end
```

---

## 5. Dynamic Discovery and Model-Agnostic Design

The backend is designed to adapt to **any** Power BI semantic model without source-code changes:

| Module | Responsibility |
|---|---|
| `measureDiscovery.cjs` | Dynamically discovers explicit measures via `measure_operations` (`List` without invalid table assumptions) and `INFO.MEASURES()` / `INFO.TABLES()` fallback, preserving expressions, home tables, and hidden flags. |
| `relationshipDiscovery.cjs` | Discovers user relationships dynamically via `relationship_operations`, excludes internal `LocalDateTable_` / `DateTableTemplate_` auto-date relationships, and identifies disconnected tables and multi-path/inactive relationships. |
| `dateIntelligence.cjs` | Discovers Date/DateTime columns, classifies calendar tables by metadata/connectivity (not hardcoded names), profiles `MIN`/`MAX`/`DISTINCTCOUNT`/`COUNTROWS`, and evaluates date-intelligence readiness (`fully_supported` vs `requires_clarification`). |
| `schemaValueDiscovery.cjs` | Runs bounded, relevance-filtered `TOPN` distinct-value probing (`maxQueries=15`, `maxDistinctValues=25`, `concurrency=3`, `queryTimeoutMs=2500`) on low-cardinality string columns while skipping IDs/URLs/emails/high-cardinality columns. |
| `multiTableDiscovery.cjs` | Detects ambiguous record-count requests (e.g., `"main table"`) and executes gated per-table `COUNTROWS` queries across visible user tables without assuming a largest/default table. |
| `schemaPrompt.cjs` | Builds the live Gemini system prompt (`v5`) dynamically from discovered tables, columns, bounded values, relationships, date intelligence, and measures (including Scope Notes warning against copying internal measure filters). |
| `schemaGrounding.cjs` | Validates object existence (`validateDaxAgainstSchema`), intent alignment (`validateIntentToSchemaGrounding`), and deterministic pre-execution gating (`evaluatePreExecutionGate`). |

### Critical Principle: No Hardcoding
Production discovery, prompt construction, and grounding logic must never hardcode dataset-specific table names, column names, measure names, KPI definitions, filter values, or arbitrary largest-table heuristics.

**Remaining Known Limitations:**
- Some legacy frontend fallback helpers (`src/db/mockData.ts`, `src/services/daxGenerator.ts`) remain in the client bundle for non-live/offline UI fallback, whereas live `/api/ask` execution strictly enforces live MCP schema discovery.
- Cross-language / non-English business-term normalization and multi-turn conversational memory are not yet implemented.

---

## 6. Evaluation and Testing

### Golden Dataset v2 Composition
Stored in `evaluation/golden_dataset/golden_dataset_v2.jsonl` (and `.csv`):
- **95 total cases**:
  - **78** DAX-bearing cases (all 78 verified `PASS` against live Power BI Desktop MCP in Phase 2, cross-checked against `Gold_final.csv` in `source_validation.json`)
  - **12** unsupported / ambiguous refusal cases (`GD036`–`GD040`, `GD084`–`GD090`)
  - **5** conversational-context cases (`GD041`–`GD045`, excluded until multi-turn support exists)

### Frozen Phase 4 `v5` Generation-Only Baseline
Phase 4 evaluated Gemini `gemini-3.5-flash-lite` with prompt `v5` in **generation-only** mode (without live MCP execution):

| Metric | Result | Denominator Explanation |
|---|---:|---|
| DAX generation success | **70/78 (89.7%)** | 70 generated DAX out of 78 DAX-bearing cases (`7` clarifications, `1` HTTP 503 error) |
| Object validity among generated cases | **70/70 (100%)** | All 70 generated DAX queries referenced valid schema objects |
| Intent grounding among generated cases | **64/70 (91.4%)** | 64 of 70 generated DAX queries passed intent-to-schema grounding |
| Pre-execution gate acceptance | **64/78 (82.1%)** | 64 of 78 DAX-bearing cases were allowed by the pre-execution gate |
| Structural compatibility | **66/78 (84.6%)** | 66 of 78 matched reference DAX structural alignment |
| Combined refusal checks | **12/12 (100%)** | 9 deterministic pre-LLM refusals + 3 Gemini refusals (`GD084`, `GD088`, `GD090`) |

> **Important Notes:**
> - Phase 4 was **generation-only**; it does **not** measure live semantic execution accuracy.
> - Prompt `v5` remains the **frozen official baseline**; Prompt `v6` (`evaluation/phase4/proposed_prompt_v6.md`) remains an unactivated **draft**.
> - **Phase 5 (Semantic Execution Validation):** An offline readiness audit, 95-case matrix, 10-case pilot proposal, and execution safety audit have been completed in `evaluation/phase5/`. The live Phase 5 pilot has **not** yet been executed.

### Running Offline Verification & Tests
```powershell
npm run build
npm run lint
node evaluation/phase3/phase3_integrated_discovery.test.cjs
node evaluation/phase4/phase4_runner.test.cjs
node evaluation/phase4/multi_table_discovery.test.cjs
node evaluation/generalization/generalization_part4.test.cjs
```

---

## 7. Installation and Setup

### Prerequisites
- Windows 10/11 (Power BI Desktop + `powerbi-modeling-mcp.exe`)
- Node.js v20+ and `npm`
- Google Gemini API key

### Commands
```powershell
# Install dependencies
npm install

# Start backend MCP gateway (port 3001)
npm run server

# Start frontend dev server (port 5173)
npm run dev

# Production build check (TypeScript + Vite)
npm run build

# Lint check
npm run lint
```

### Environment Variables
| Variable | Side | Default | Purpose |
|---|---|---|---|
| `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) | Backend | — | Required API key for Gemini DAX generation |
| `GEMINI_MODEL` | Backend | `gemini-3.5-flash-lite` | Gemini model ID |
| `PORT` | Backend | `3001` | Express server port |
| `ALLOWED_ORIGINS` | Backend | localhost `5173`/`4173` + Vercel URL | Comma-separated CORS allowlist |
| `BRIDGE_AUTH_TOKEN` | Backend | `""` | Shared secret required for remote/tunnel `/api/*` requests |
| `POWERBI_READY_RETRY_INTERVAL_MS` | Backend | `1500` | Cold-start readiness poll interval |
| `POWERBI_READY_TIMEOUT_MS` | Backend | `25000` | Cold-start readiness timeout |
| `POWERBI_READY_MAX_ATTEMPTS` | Backend | `10` | Max readiness connection attempts |
| `MCP_REQUEST_TIMEOUT_MS` | Backend | `30000` | Per-call MCP JSON-RPC timeout |
| `VITE_API_URL` | Frontend | `http://localhost:3001` (local) / tunnel URL | Override backend gateway URL |
| `VITE_BRIDGE_AUTH_TOKEN` | Frontend | `""` | Optional build-time bridge token |

---

## 8. API Documentation

All `/api/*` routes are defined in `server.cjs`:

| Method | Endpoint | Purpose | Required Inputs | Response |
|---|---|---|---|---|
| `GET` | `/api/status` | Check MCP bridge, active model, and readiness state | — | `{ status, activeConnection, connectedDataSource, readinessStatus, mcpPath }` |
| `GET` | `/api/instances` | Discover local Power BI Desktop Analysis Services ports | — | `{ instances: [{ port, name, parentWindowTitle, ... }] }` |
| `POST` | `/api/connect` | Connect to a Power BI Desktop port (with readiness retry) | `{ port, name? }` (or auto-discovers) | `{ success, activeConnection, dataSource, readinessStatus }` |
| `POST` | `/api/connect-local` | Connect to local Power BI Desktop on a specific port | `{ port }` | `{ success, activeConnection, dataSource }` |
| `POST` | `/api/connect-fabric` | Attempt MSOLAP connection to Fabric XMLA *(unverified)* | `{ workspaceName / workspaceConnection, semanticModelName }` | `{ success, activeConnection, dataSource, schemaSummary }` or `502` |
| `GET` | `/api/tables` | List discovered model tables | — | `{ tables: [...] }` |
| `GET` | `/api/measures` | List discovered measures | Optional `?table=...` | `{ measures: [...] }` |
| `GET` | `/api/columns` | List columns for a table | `?table=<tableName>` | `{ columns: [...] }` |
| `GET` | `/api/schema` | Fetch full discovered schema (tables, measures, relationships, dates) | Optional `?refresh=true` | Full schema object (model-scoped 5-min cache) |
| `POST` | `/api/query` | Execute a direct DAX query on the connected model | `{ query, expectedDataSource? }` | `{ requestId, executionMode: "live", columns, rows, rowCount, executionTimeMs }` |
| `POST` | `/api/pbix/upload-and-open` | Upload `.pbix`/`.pbit` binary, open in Desktop, connect & verify | Raw `application/octet-stream` + `x-pbix-filename`, optional `x-pbix-tables` | `{ success, status, activeConnection, dataSource, identity }` |
| `POST` | `/api/pbix/verify-identity` | Verify connected model against uploaded PBIX metadata | `{ expectedFileName, expectedTables }` | `{ identityStatus, tableOverlapRatio, windowTitleMatch, matchedTables, missingTables }` |
| `POST` | `/api/open-pbix` | Open a local `.pbix`/`.pbit` file path in Desktop and connect | `{ filePath, expectedTables? }` | `{ success, status, dataSource, identity, message }` |
| `POST` | `/api/ask` | Convert natural-language question to grounded DAX and execute | `{ question, requireLive?, expectedDataSource?, customSchema? }` | `{ requestId, executionMode, dax, columns, rows, explanation, suggestions }` or `{ clarificationNeeded: true, ... }` |

### Example: `POST /api/ask`
**Request:**
```json
{
  "question": "Show me the total usage by region.",
  "requireLive": true,
  "expectedDataSource": "localhost:55997"
}
```
**Response (excerpt):**
```json
{
  "requestId": "c1f2a3b4-...",
  "connectionType": "local-desktop",
  "executionMode": "live",
  "modelIdentity": "DemandForecastingAzure",
  "dataSource": "localhost:55997",
  "dax": "EVALUATE SUMMARIZECOLUMNS('Gold_final'[region], \"TotalUsage\", SUM('Gold_final'[usage_units]))",
  "columns": ["region", "TotalUsage"],
  "rows": [
    { "region": "Central India", "TotalUsage": 208854120 },
    { "region": "East US", "TotalUsage": 211214174 },
    { "region": "West Europe", "TotalUsage": 209031728 }
  ],
  "rowCount": 3,
  "executionTimeMs": 42
}
```

---

## 9. Security and Reliability

- **API Key Hygiene:** `GEMINI_API_KEY` is loaded server-side via `dotenv` in `server.cjs` and never exposed to the browser bundle.
- **CORS & Bridge Auth:** Strict `ALLOWED_ORIGINS` check plus constant-time `crypto.timingSafeEqual` verification of `BRIDGE_AUTH_TOKEN`; remote/tunnel requests are blocked (`HTTP 403`) if `BRIDGE_AUTH_TOKEN` is unset.
- **Input & Path Validation:** `/api/open-pbix` rejects shell metacharacters and restricts extensions to `.pbix`/`.pbit`; `/api/pbix/upload-and-open` enforces `150mb` limit and sanitizes filenames.
- **Model Identity & Data-Source Pinning:** `verifyModelIdentity()` requires both `tableOverlapRatio >= 0.7` and `windowTitleMatch`; `/api/ask` and `/api/query` return `HTTP 409` if `expectedDataSource` mismatches `bridge.connectedDataSource`.
- **Pre-Execution Grounding Gate:** `evaluatePreExecutionGate()` blocks ungrounded or invalid DAX before MCP execution.
- **Readiness, Timeouts & Error Transparency:** `connectWithReadinessRetry()` handles Power BI Desktop cold starts; MCP calls enforce `MCP_REQUEST_TIMEOUT_MS`; `executeDax()` and `parseMcpToolJson()` surface MCP errors explicitly instead of returning empty arrays.
- **Evaluation Budget & Rate Limiting (`evaluation/phase4/phase4_runner.cjs`):** Atomic persistent budget accounting (`phase4_budget.json`), `RateLimiter`, provider `HTTP 429`/`RESOURCE_EXHAUSTED` classification, and **no automatic retries** on quota errors.

---

## 10. Deployment

- **Frontend:** Hosted on Vercel at `https://power-bi-ai-analyst.vercel.app`.
- **Backend Dependency:** Because Power BI Desktop (`msmdsrv.exe`) and `powerbi-modeling-mcp.exe` run locally on Windows, live querying from the Vercel frontend requires running `npm run server` locally and exposing it via a secure tunnel (e.g., Cloudflare Tunnel) with `BRIDGE_AUTH_TOKEN` configured.
- **Fabric XMLA:** `/api/connect-fabric` is implemented in code but has **not** been live-verified with Fabric XMLA / OAuth.

---

## 11. Project Status and Roadmap

| Phase | Status | Summary |
|---|---|---|
| Phase A & B (Cold-start & PBIX Upload) | **Completed & Approved** | Readiness retries, `.pbix`/`.pbit` upload & open, and `verifyModelIdentity()` |
| Phase 1 & 1.1 (Golden Dataset & Grounding) | **Completed & Approved** | Live validation + `schemaGrounding.cjs` guardrails |
| Phase 2 (Expanded Golden Dataset v2) | **Completed & Approved** | 95-case dataset (`78/78` live MCP reference PASS) |
| Phase 3 (Steps 1–5 Dynamic Discovery) | **Completed & Approved** | Generic measure, relationship, date intelligence, and integrated discovery |
| Generalization Remediation (Parts 1–4) | **Completed & Approved** | Removed production Azure hardcoding; bounded value probing |
| Phase 4 (`v5` Generation Evaluation) | **Frozen Baseline** | `70/78` DAX generated, `64/78` gate-allowed, `12/12` refusals |
| Prompt `v6` Optimization | **Draft Only** | `evaluation/phase4/proposed_prompt_v6.md` (not activated) |
| Phase 5 (Semantic Execution Validation) | **In Progress (Audit Complete)** | Offline readiness audit, matrix, safety audit, and 10-case pilot proposal ready; live pilot **pending** |
| Multi-Turn Conversational Context | **Planned / Pending** | Deferred (`GD041`–`GD045`) |

---

## 12. Project Structure

```text
powerbi-mcp-analyst/
├── README.md
├── package.json
├── server.cjs                        # Express + MCP stdio gateway & API routes
├── measureDiscovery.cjs              # Dynamic measure discovery & MCP JSON parsing
├── relationshipDiscovery.cjs         # Dynamic user relationship & disconnected-table discovery
├── dateIntelligence.cjs              # Dynamic date column profiling & readiness assessment
├── schemaValueDiscovery.cjs          # Bounded categorical value discovery
├── multiTableDiscovery.cjs           # Ambiguous multi-table record-count handler
├── schemaPrompt.cjs                  # Frozen v5 dynamic system prompt builder
├── schemaGrounding.cjs               # Object validation, intent grounding & pre-execution gate
├── public/
│   └── architecture-diagram.svg      # System architecture diagram
├── src/
│   ├── App.tsx                       # Main React UI (Analytics, Schema Explorer, PBIX Studio, Settings)
│   ├── config.ts                     # Gateway URL & bridge token configuration
│   ├── components/
│   │   └── PbixStudio.tsx            # PBIX/PBIT upload, Desktop launch & identity verification UI
│   ├── db/
│   │   ├── daxEngine.ts
│   │   └── mockData.ts
│   └── services/
│       ├── daxGenerator.ts
│       ├── llmService.ts
│       └── pbixParser.ts             # In-browser .pbix/.pbit ZIP & metadata extractor
└── evaluation/
    ├── golden_dataset/               # Golden Dataset v1 & v2 (.jsonl, .csv, source_validation.json)
    ├── phase1/                       # Phase 1 & 1.1 validator, grounding tests
    ├── phase2/                       # Phase 2 dataset builder & validation tests
    ├── phase3/                       # Phase 3 discovery unit & integration tests
    ├── phase4/                       # Phase 4 runner, frozen v5 batch results, draft v6 docs
    ├── phase5/                       # Phase 5 readiness report, 95-case matrix, pilot & safety audit
    ├── generalization/               # Generalization audits & remediation tests (Parts 1–4)
    └── reports/                      # Historical Phase 1–3 validation reports
```

---

## 13. Contributing and License

1. Preserve model-agnostic discovery — never hardcode dataset-specific table, column, or measure names in production modules.
2. Run `npm run build`, `npm run lint`, and the offline Phase 3/4/generalization test suites before opening a pull request.
3. License: Private repository (`"private": true` in `package.json`; no separate open-source `LICENSE` file is currently included).
