# Roadmap

v1 is a working recorder, ledger, query API and site. This is the path to running it under a real bank's or insurer's agents.

## Storage and scale

- Postgres store behind the same `Store` interface, with row-level security per tenant.
- Payload blobs in object storage (S3 or compatible), addressed by the same content hash.
- Batched writes in the recorder (today each event is its own SQLite transaction).
- Kafka or a queue in front of `/api/v1/ingest` for high-volume fleets.

## Stronger guarantees

- Anchor checkpoint roots outside the ledger: RFC 3161 timestamping or a public transparency log, so deleting a whole ledger is also detectable.
- Retention locks (S3 Object Lock in compliance mode) for the EU AI Act six-month minimum and longer sector rules.
- Keys in a KMS or HSM; key rotation recorded in the ledger itself.
- Legal hold per run.

## Enterprise access

- Single sign-on (OIDC, SAML) and role-based access: who may read payloads, who may only see redacted previews.
- Every read logged to the access log with the user's identity (v1 logs reads as anonymous).
- SIEM export (Splunk, Microsoft Sentinel) and alerting on policy hits.

## More ways in

- TypeScript SDK with the same canonical JSON and hash rules.
- MCP proxy over Streamable HTTP, not only stdio.
- Adapters for agent frameworks that do not yet emit OpenTelemetry GenAI spans.

## Using the record

- Replay a recorded run against a new model or prompt version, and diff the decisions (with AgentCheck).
- Scheduled queries as monitors, for example "payments after a flag with no approval".
- Evidence packs as signed PDFs.
