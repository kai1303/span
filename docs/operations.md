[← Span](../README.md)

# Services, deployments and incidents

Explore the [sample releases](http://localhost:5186/?example#/metrics?view=dora) before recording your own. The event import below writes to the example workspace. Run it from the repository root.

[Operations](#operations) · [Local event input](#local-event-input)

## Operations

Open [Service catalog](http://localhost:5186/#/services) and register a service with an owning team. Its **Overview** shows open production incidents and the latest recorded version for Production, Staging and Development. Select a version to see its timeline. Use **+** beside an environment to record a deployment there. **New deployment** defaults to Production unless the history has an environment filter. The release form shows the service’s current team and repository and starts with its project.

Current versions come from saved releases. A future deployment or failed pipeline leaves the previous version in place. A release requiring intervention remains visible. A rollback identifies the withdrawn version, so Span labels the previous version as inferred. If the prior version is missing or simultaneous releases make the version ambiguous, Span shows **Unknown version**.

The service’s **Deployments** and **Incidents** tabs show its full history by environment. **DORA metrics** measures that service’s production releases. **Dependencies** lists services it uses and services that use it. Try the [Checkout API example](http://localhost:5186/?example#/services/ops-checkout).

**Report incident** on a release links the cause. **Record remediation** on an incident links an unplanned fix. Resolve the incident when service is restored, or use Edit to enter a historical resolution time. Follow-up tasks retain a link to the incident. Remove dependent links before deleting records.

[Deployments](http://localhost:5186/#/deployments) starts with the last 30 calendar days. Choose a different period or **All dates** to see older and upcoming records. The count shows matching attempts, including failed pipelines. The summary uses production releases by default. Choose a specific environment to calculate its weekly frequency, failed changes, rollbacks and failures still awaiting recovery. Several incidents linked to one release count as one failed change. Future events enter the calculations at their recorded time.

From the global list, **New deployment** uses the selected service and environment or asks you to choose a service first. Open a release to follow its timeline from commit to deployment, linked incidents, remediation and recovery. A failed pipeline cannot cause or remediate an incident. Both workspace roles can open **DORA metrics** with the current team, service and date range. DORA always measures production.

[Engineering metrics → DORA](http://localhost:5186/#/metrics?view=dora) uses production deployment dates in local time. It compares the selected calendar days with the same number of preceding days. Team filters use current service ownership. Select a metric to see its trend and underlying records. The [example catalog](http://localhost:5186/?example#/services) uses a separate dataset.

- Frequency is deployments per seven days. All releases that reached production count, including changes later rolled back. A failed pipeline never counts.
- Lead time is the median from the recorded commit time to deployment. One recorded commit represents a release.
- Failure rate counts distinct releases that required intervention, were rolled back or caused a linked incident.
- Recovery time is the median from failed deployment to explicit restoration or the last resolution of its linked incidents. A deployment awaiting recovery contributes to the failure rate only. The report uses the latest known outcomes for each deployment cohort.
- Rework rate counts releases linked as remediation for a production incident. Missing observations display a dash. A recorded set of releases with no failures displays a zero failure rate.

### Trace a release

Open a version on a service overview to see its **Release timeline**. Try the [Event stream example](http://localhost:5186/?example#/deployments/ops-release-4). Span reads saved records and the local GitHub sample. Opening a timeline never starts a sync or changes infrastructure.

1. Set the service repository to its GitHub URL. In the GitHub integration, select that repository, enable **Flow intelligence** and **Insights**, and sync.
2. Enter the merge commit SHA (at least seven characters), `#42` or `owner/repo#42` as the deployment **Revision**. Span links a single matching PR merged by deployment time. If the evidence is missing or ambiguous, the timeline explains the gap.
3. Add the exact label `owner/repo#42` to each related task. Select a task in the timeline to preview it. Incident follow-ups stay on their source records.

### Local event input

The REST collections are services, deployments and incidents. Each record has a nested object named for its singular kind. PATCH replaces that object as a whole. Use the service ID shown in the catalog detail. Times are Unix milliseconds. With the Rust API running, a local CI or alert adapter can pipe normalized JSON lines to the editable workspace. Run the example below only in the example workspace after loading sample services.

```sh
node server/ingestion/operations.mjs example <<'EVENTS'
{"id":"demo-release-1","title":"v3.0","deployment":{"serviceId":"ops-checkout","environment":"Production","revision":"d93abe2","committedAt":1798240000000,"at":1798243600000,"outcome":"Deployed"}}
{"id":"demo-incident-1","title":"Elevated errors","incident":{"serviceId":"ops-checkout","environment":"Production","at":1798243700000,"severity":"SEV2","causedBy":"demo-release-1"}}
{"id":"demo-fix-1","title":"v3.0.1","deployment":{"serviceId":"ops-checkout","environment":"Production","at":1798244300000,"outcome":"Deployed","fixes":"demo-incident-1"}}
{"id":"demo-incident-1","resolvedAt":1798244500000}
EVENTS
```

Use `personal` in place of `example` for your own normalized feed. Use stable, globally unique event IDs and send causes before their effects. Retries skip matching events. A conflicting event stops the stream. Each successful line is saved independently through the local API. Send a deployment ID and recoveredAt for explicit recovery after an intervention or rollback. Keep credentials and raw provider payloads out of these records. No inbound public listener or polling of CI providers is required. Operations lists and the DORA view refresh on focus and every minute while visible.

The incident page can also prepare drafts from connected Grafana and PagerDuty feeds shared with Insights. Verify service, time and severity before saving. Alerts alone do not establish deployment causality.

Run `node tests/operations-persistence.mjs` after the release build to verify the event input, link validation, restart and DORA results in a temporary database. Run it separately from the benchmark and other tests using port 5188.
