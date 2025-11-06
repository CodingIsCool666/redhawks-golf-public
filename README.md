# Redhawks Golf — AI coding-agent instruction package

This is the implementation specification for a private high-school golf team performance PWA. It is not application source code and does not create or deploy cloud resources.

## Use

Keep the `docs/` folder under version control and read the documents before proposing foundational work. Start with M0, then implement one vertical slice at a time. If you prefer to upload one file to a chat-based agent, use the combined specification provided separately.

| File | Purpose |
|---|---|
| `docs/ENGINEERING_SPEC.md` | Canonical feature requirements, architecture, schema, algorithms, security, offline, UI, tests, operations |
| `docs/DECISIONS.md` | Architectural decision records and human approval gates |

Suggested first instruction:

> Read all documents in docs/ in full. Treat them as the project baseline for Redhawks Golf. Inspect my repository and summarize the architecture, data model, security boundaries and outstanding decisions. Identify inconsistencies before implementing anything. Then propose the smallest safe implementation slice for M0 and M1. Do not enable billing, deploy, use real student data, or change the foundational architecture without my approval.

Name is fixed. Proposed policy defaults still need coach/school approval. No tests have been run against a real implementation because the app has not been built. The specification deliberately avoids paid services and unconfirmed third-party integrations; it cannot guarantee that future requirements will never require a migration.
