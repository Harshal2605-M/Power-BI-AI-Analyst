# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Both internal BI analysts/data teams and non-technical business users who need answers from Microsoft Power BI semantic models without writing DAX manually.

## Product Purpose
Power BI MCP AI Analyst is an autonomous Generative AI Business Intelligence Analyst for Microsoft Power BI. Users connect a live Power BI Desktop semantic model, ask business questions in plain English, and receive validated, schema-grounded DAX queries rendered as interactive charts and tables.

## Positioning
Schema-grounded DAX generation via a live Power BI Modeling Model Context Protocol (MCP) connection to Power BI Desktop—eliminating hallucinated tables, columns, or measures while keeping DAX transparent and verifiable.

## Operating Context
Windows 10/11 environments running Microsoft Power BI Desktop alongside a local Node.js/Express + MCP bridge (`server.cjs`) and the React/Vite web interface (locally on `localhost:5173` or via the hosted Vercel frontend connected through an authenticated tunnel). Core workflows include Analytics & Copilot chat, PBIX File Studio, Schema Explorer, DAX Console, Query History, Connections, and System Settings.

## Capabilities and Constraints
- **Confirmed capabilities:** Live Power BI Desktop instance discovery and identity verification; dynamic schema discovery (tables, columns, explicit DAX measures, relationships, date intelligence); natural-language-to-DAX generation and pre-execution validation; interactive chart and table rendering; PBIX/PBIT upload and inspection; direct DAX console execution.
- **Durable constraints:** Keep the Windows Power BI Desktop + local bridge workflow central. Require live model verification (`connected_ready`) for live DAX execution.

## Evidence on Hand
- Repository implementation in `src/` (React 19, TypeScript, Vite, Chart.js, Lucide icons) and `server.cjs` (Express 5 + Power BI Modeling MCP).
- Setup and workflow documentation in `README.md`.

## Product Principles
- **Ground every query in live schema truth:** Never invent tables, columns, or measures; validate DAX against the connected model before execution.
- **Keep the Windows Desktop + bridge workflow first-class:** Connection status, model verification, and local bridge health must remain clear and effortless.
- **Bridge technical and non-technical users:** Let business users ask plain-English questions while giving analysts full visibility into generated DAX, schema structure, and query history.
