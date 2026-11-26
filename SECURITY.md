# Security and privacy

Report vulnerabilities privately through GitHub’s **Security → Report a vulnerability** when private reporting is available. Omit secrets and identifiable information from public issues.

## Threat model

| Boundary | Control | Remaining exposure |
| --- | --- | --- |
| Host → SDK | Opt-in gate, memory-only identifiers and queue, named actions and allowlisted properties | The host owns the consent choice and SDK configuration. A request already received needs explicit deletion. |
| SDK → collector | Validated envelope and bounded request, project budget, origin allowlist, UUID deduplication and clock limits | Non-browser clients can send a claimed origin. Public project IDs route data and provide no proof of event authenticity. |
| Dashboard → database | Short-lived signed token, server-side role checks, project and tenant predicates | Local demo credentials are environment-managed. A hosted deployment needs TLS, an identity provider and a tested credential lifecycle. |
| Debugger and analytics | Pseudonyms, safe source/reason metadata, fictional-only timelines, aggregate thresholds | Event inspectors remain analyst-restricted. Thresholds do not make group membership anonymous. |
| Delete / retention | Project-level transactional lock, erasure of matching events and consent rows, removal of affected story snapshots | A keyed tombstone temporarily blocks late retries. Copies exported before erasure or held in infrastructure backups follow the operator’s separate retention policy. |

The defaults capture no form contents, full URLs, passwords, raw IP addresses, or arbitrary DOM text. The static site has no analytics endpoint or third-party tracker. The local app disables access logs for the API and its web server. Untrusted values are rendered as text. Story exports are JSON with aggregate fact data.

Default browser-event retention is 30 days. Collector diagnostics expire after seven days and delete receipts after 30 days. Retry tombstones expire after the seven-day acceptance horizon plus the allowable future-skew period. The API does not store an erased subject in deletion receipts. The static reset restores the original fictional dataset. Review proxy, database backup, and restore procedures before collecting real events.
