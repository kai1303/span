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

## Infrastructure investigation

Open [Elevated checkout latency](http://localhost:5186/?example&role=em#/incidents/ops-incident-0) in a fresh example workspace. Under **Investigation**, check the recorded deployment, follow Checkout API through Payment gateway to Ledger and inspect the recovery checks. The example uses saved records only. Existing examples may predate the sample runbook.

- **Service catalog → service → Dependencies** shows evidence for the selected environment, followed by the saved catalog entries. **Incidents** highlights current infrastructure signals even before you create an incident. Expand a service to see its investigation.
- **Agent → Investigate infrastructure** on an attached incident or service runs locally without files. The report uses the current workspace records. No command in a runbook is executed.
- In the EM workspace, select a linked incident in **Infrastructure**, **Incidents** or **Knowledge** to highlight the affected service and its downstream dependencies. Red lines trace the incident path. Red nodes mark a recorded or suspected cause and amber nodes mark reported or possible impact. **Impact** lists each role. Select an amber service on the graph or in **Impact** to see reported or potential impact, local signals and the dependency path. Each step names its evidence sources. Select an upstream service or resource to inspect it in the same preview. When the cause is unknown, the path stops at the incident service. Select the red service, cloud resource or recorded deployment to see the evidence in the bottom-right preview. For an active incident, a unique runbook match adds the original checks, proposed recovery steps and verification instructions. Open the linked runbook to review it. The preview executes no changes. Select the title for the incident record. Clearing the highlight returns to the selected topology.
- **Knowledge → Graph → Trace → Impact** follows dependencies in reverse. Home flags unhealthy production services. Live production observations appear in the graph until the source changes or expires. They do not edit service records. Staging and Development appear in Infrastructure and in scoped investigations.

**Reading the result.** Catalog dependencies and approved current service dependencies or calls are shared across environments. Live evidence is scoped to one environment and namespace. Span follows dependency paths and ranks leads by active incidents, distinct unhealthy sources and recorded deployment links. An explicit cause on the selected incident takes priority. A recent deployment within the preceding hour is context. A cause recorded for a different service does not establish causation across the chain. Blast radius lists reachable dependents once with one shortest path each. Services outside the available graph may also be affected. Historical incidents exclude current telemetry and recovery recommendations.

### Connect live infrastructure

In the personal EM workspace, open [Extensions → Infrastructure → Integrations](http://localhost:5186/?role=em#/infrastructure?view=integrations). Choose **Enable extension** and **Add cluster**. The extension starts disabled on new workspaces. Existing connections are recognized automatically. Disabling the extension stops all its collectors and clears live evidence while retaining setup and catalog records. The shared Grafana integration has its own lifecycle.

Connect up to eight distinct context and namespace pairs. Each can use its own environment and sources. The same service name in different pairs gets separate catalog IDs. A failed inventory marks only that connection unavailable. **Pause** and **Disconnect** apply to the selected connection. A static `SPAN_INFRA_CONFIG` file continues to manage one scope and takes precedence over these settings.

Automatic discovery saves the last successful list of catalog service IDs for each context, namespace and environment in ClickHouse. If discovery fails, **Overview** and **Investigations** use those IDs to show saved open incidents, even after an API restart. Live service counts and recovery checks exclude stale readings. When coverage is incomplete, choose **View all incidents** to check the full list. A missing cluster stays selected across tabs until you change the filter.

**Overview** summarizes connected scopes and open incidents. [**Topology**](http://127.0.0.1:5186/?example&role=em&infra=expanded#/infrastructure?view=topology) shows the Knowledge graph directly in Infrastructure and keeps the environment and cluster filters. The EM topology includes monitored services from Architecture, infrastructure resources and the operational alerts and runbooks connected to them. In [Knowledge → Graph](http://127.0.0.1:5186/?example&role=em#/knowledge?domain=Infrastructure), choose **All domains** to see the workspace graph with production observations. Hover or use the arrow keys to preview a resource and highlight its connections. White pulses follow links and red rings flag unhealthy resources. Select a node to see its paths in Ring mode or center it in Free mode. The selection also reveals direct workspace links, such as the service owner and recent deployments. The bottom-right preview lets you follow connections or investigate a service. Press Escape or click outside to return to the overview. The overview displays up to 180 nodes. Incident highlighting reserves additional space when the affected services exceed that limit. Search to bring another node into view or use **Resources** for the full list. **Investigations** shows current alerts and lets you inspect any monitored service. **Runbooks** opens matching Span documents. The example workspace only uses example records and simulated data.

1. Enter one exact Kubernetes context, namespace and environment. The local API needs `kubectl` on its path and permission to list Services and Deployments in that namespace. Span supplies the context on each call and never switches your active context.
2. Optionally enter the namespace where Argo CD stores Applications. Span looks up named Applications using the `argocd.argoproj.io/instance` label or `argocd.argoproj.io/tracking-id` annotation. Only use a source scoped to the same cluster.
3. For VictoriaMetrics, enter a loopback base URL on port 8428, 8481 or 9090, or set `SPAN_METRICS_URL` to the exact HTTPS base URL on the API and enter that same URL here. Keep credentials in a forwarding proxy. Span rejects URL credentials, query strings and fragments.
4. Choose **Enable discovery**. Under **Manage**, check the service, workload and dependency counts, missing sources and last update. **Set up Grafana** opens the existing [Grafana connection](integrations.md#app-connections). Sync alert state and service labels to Insights. Where namespaces repeat, Grafana alerts require a `cluster` label matching the context, in addition to the `namespace` and `service` labels. Grafana has its own sync schedule and disconnect control.

The API polls after each 60-second delay while running, including when the browser is closed. It skips the built-in `kubernetes` Service and ExternalName aliases. More than 100 eligible Services or a failed inventory read stops that pass without partial registration. A Service selector must match exactly one Deployment's pod template to use that workload. Missing and ambiguous matches appear as gaps. Multiple observations of the same directed dependency count once.

New Services get a Standard catalog record. Span checks `span.dev/team`, `team` and `owner` on the Service and uniquely matched Deployment. All supplied values must be valid and agree, otherwise the team is **Unassigned**. This checks the labels for consistency. It does not verify membership in a team directory. The identity uses context, namespace and Service name. Span preserves later edits and keeps records when a Service disappears. Deleting a record while discovery is active lets the next sync recreate it. **Pause** suspends polling. **Disconnect** clears the active setup and observations, keeping catalog entries. Setup history and service records live in local ClickHouse. Workload payloads are discarded.

The personal API serves `GET /api/v1/workspaces/personal/infrastructure` from memory. Read `/infrastructure/setup` under the same workspace to obtain the ETag and connection version. PUT and DELETE require that ETag in `If-Match` and the version in `X-Connection-Version`. PUT accepts `{ enabled, clusters }` with `registerServices` explicitly enabled on each entry. Multi-cluster clients remove individual entries with PUT. Legacy single-connection PUT and DELETE cannot overwrite multiple connections. The snapshot exposes `scopes` in settings order and preserves top-level fields for one scope. A configuration change invalidates in-flight results. Use `node tests/infrastructure-extension-browser.mjs`, `node tests/infrastructure-setup-browser.mjs` and then `node tests/infrastructure-browser.mjs` after building the client and release API. These isolated tests require port 5188 and the setup test also binds a synthetic metrics server on port 8428.

### Investigate with logs, traces, routing and AWS

In **Infrastructure → Integrations**, configure the cluster first. All additional readers start off. Set one cluster per telemetry endpoint and reuse the Service names from Kubernetes. Use loopback HTTP or HTTPS on the ports below. For a remote provider, set the exact HTTPS base URL in `SPAN_LOGS_URL` or `SPAN_TRACES_URL` on the API host. Use a trusted proxy for authentication. Never include tokens or passwords in URLs or paths.

Under **Telemetry**, choose any of the following.

- **Logs** — [VictoriaLogs](https://docs.victoriametrics.com/victorialogs/querying/) on port 9428 or [Loki](https://grafana.com/docs/loki/latest/reference/loki-http-api/) on 3100. Configure `namespace`, `service` and `level` fields in VictoriaLogs or stream labels in Loki. Span counts error, fatal and panic entries over five minutes. The optional `error_type` field can identify timeouts, refused connections, exhausted pools, memory pressure, full storage and HTTP 5xx. Unknown values contribute to totals without exposing arbitrary text. No raw log messages enter the report.
- **Traces** — [Tempo](https://grafana.com/docs/tempo/latest/api_docs/) on port 3200 or [Jaeger v3 query API](https://www.jaegertracing.io/docs/latest/apis/) on 16686. For Jaeger, enter a mapped entry service, such as `checkout`. Span requests a sample of eight traces from the last five minutes. Set OpenTelemetry resource attributes `service.name` and `k8s.namespace.name`. Span follows parent and child spans in the same trace and namespace. It highlights failed spans and repeated slow samples when at least three spans and at least half of the sample for a service take one second or more. A sample can miss issues. Span discards trace IDs, attributes and raw spans after projection.
- **Ingress** — Grant namespace-scoped list access to [Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/) and [EndpointSlice](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/) resources. Span checks named backends and default backends. It flags a Service with no ready, non-terminating endpoints. This is a Service-level check and does not verify an individual listener, port or public URL.
- **Gateway API** — Grant list access to [HTTPRoutes](https://gateway-api.sigs.k8s.io/reference/api-types/httproute/) if installed. Span checks same-namespace Service references, skips zero weights and marks current parent conditions with rejected routes or unresolved references. A route can have more than one parent.

Under **AWS**, use an existing AWS CLI profile on the API host. Supply the region and expected 12-digit account ID. Span checks the account using STS on every pass. Add up to 12 Service mappings and grant the corresponding read permissions for the selected resources.

| Resource | Mapping | Evidence |
| --- | --- | --- |
| [RDS instance](https://docs.aws.amazon.com/cli/latest/reference/rds/describe-db-instances.html) | DB instance identifier | Instance status from `rds:DescribeDBInstances` |
| [EKS cluster](https://docs.aws.amazon.com/cli/latest/reference/eks/describe-cluster.html) | Cluster name | Control plane status and health issue count from `eks:DescribeCluster` |
| [ELB target group](https://docs.aws.amazon.com/cli/latest/reference/elbv2/describe-target-health.html) | Target group ARN in the selected region and account, commercial AWS partition | Registered, healthy and unhealthy target counts from `elasticloadbalancing:DescribeTargetHealth` |

The local API collects observations on the existing discovery schedule. The setup panel shows observations per reader, gaps and missing sources. A zero count can mean no matching data. During automatic discovery a successful Kubernetes inventory is required for each pass. A failed optional reader drops its evidence. Open **Incidents** to see the current leads, or select **Agent → Investigate infrastructure** on a service or incident. The client correlates independent signals, traces affected services and routes, and matches scoped runbooks. Recommendations require review. Span does not apply infrastructure changes or store raw telemetry.

To verify with isolated fixtures, run `node tests/investigation-sources-browser.mjs` separately after the client and release API builds. It binds local ports 5188, 3100, 3200, 9428 and 16686, uses temporary AWS CLI and kubectl fixtures, and drops its temporary ClickHouse database.

### Use explicit service mappings

If you already maintain the catalog, the optional `SPAN_INFRA_CONFIG` file takes precedence over saved discovery settings. While set, it disables automatic registration and makes the setup dialog read-only. Removing the variable and restarting restores the saved setup, including its pause state. Copy service IDs from **Service catalog → Overview**. Create a local JSON file outside the repository, for example `$HOME/.span-infrastructure.json`. Replace the example values with the exact names in one environment. Do not put credentials in this file.

```json
{
  "context": "example-readonly",
  "namespace": "shop",
  "environment": "Production",
  "argoNamespace": "argocd",
  "metricsUrl": "http://127.0.0.1:8428",
  "services": [
    { "id": "checkout-id", "name": "checkout", "deployment": "checkout" },
    { "id": "gateway-id", "name": "gateway", "deployment": "gateway" },
    { "id": "ledger-id", "name": "ledger", "deployment": "ledger", "application": "ledger-production" }
  ]
}
```

Start the API from the repository root with ClickHouse running.

```sh
SPAN_INFRA_CONFIG="$HOME/.span-infrastructure.json" npm run api
```

For additional sources, optionally add an `investigation` property at the top level of that JSON file. This example uses local endpoints and one synthetic AWS mapping. Omit unused readers. The same URL and account checks apply in both modes.

```json
{
  "investigation": {
    "logs": { "provider": "VictoriaLogs", "url": "http://127.0.0.1:9428" },
    "traces": { "provider": "Tempo", "url": "http://127.0.0.1:3200" },
    "ingress": true,
    "gateway": false,
    "aws": {
      "profile": "example-readonly",
      "region": "us-east-1",
      "account": "123456789012",
      "resources": [{ "service": "ledger", "kind": "RDS", "name": "example-ledger" }]
    }
  }
}
```

The API reads the file at startup and after each 60-second pause. Configure 1–100 unique service mappings. Omit unused providers and their optional fields. To stop file monitoring, restart without the variable and check whether a saved discovery setup is active. The API keeps only the latest observations in memory. The UI refreshes approximately every 30 seconds and on focus. A failed source drops its observations and reports a gap. Snapshots older than three minutes are excluded. Runbook matching runs in the open client. The API worker checks recovery while the EM window is closed.

- **Kubernetes** uses the selected `kubectl` context and named Deployments. Grant read-only access to those objects. Span checks replica availability, comma-separated service names in the Deployment annotation `span.dev/depends-on`, and literal container environment values ending in `_HOST`, `_URL`, `_ADDR` or `_ENDPOINT` by variable name. Endpoints must match a configured short name or same-namespace Kubernetes service DNS name. Secret references are never resolved. Raw workloads and environment values are discarded.
- **Argo CD** uses the same context to read named Application resources in `argoNamespace`. The destination namespace must match. Span reports health, sync state and a short revision. Out-of-sync status alone does not establish a failure.
- **VictoriaMetrics** uses a Prometheus-compatible base URL with `/api/v1/query` appended. Use HTTPS or a loopback proxy for authenticated installations. Provide a single-cluster scope. The three queries use the configured `namespace`. They look for increases over five minutes in `traces_service_graph_request_total` with `client` and `server` labels, firing `ALERTS` with `service` and `alertname`, and services where all `up` samples are zero. Missing series provide no evidence of health.
- **Grafana** reuses the existing connection. Select **Alert state**, **Service labels** and **Insights** in Integrations. Active alerts must have matching `service` and `namespace` labels. Paused, failed or older-than-20-minute feeds are excluded. Use a feed scoped to the same cluster.

### Incident recovery checks

If an active Grafana alert matches a service and namespace shared by multiple clusters but lacks a `cluster` label, recovery stays incomplete for matching services. Once the alert clears or the label identifies another cluster, verification requires two fresh healthy checks.

The running EM API checks each open incident after infrastructure collection using the same dependency analysis as the graph. Set `SPAN_NODE` to the Node 24+ executable if the API cannot find `node`. Each check runs locally without an AI model. The worker stores a separate ClickHouse checkpoint with the incident identity, environment, cluster and namespace, service IDs, alert sources, failed resource identifiers, timestamps and check states. It drops resolved incidents from the active checkpoint on the next collection. The example uses an in-memory replay.

Tracking begins with the first observed collection for the incident. It retains the reported service, suspected cause and all downstream services, including possible exposure. A disappearing dependency never counts as recovery. Two checks at least 30 seconds apart must show distinct, fresh healthy Tempo or Jaeger samples after the incident began and after the latest failure. Previously failing resources must report healthy, and previously alerting sources must still be available. Missing coverage, stale samples, mapping changes and returning symptoms hold closure. Services without traffic or tracing can remain unverified.

Review the checklist under **Incidents → Investigation** or **Knowledge → Impact**. The agent receives totals across the entire checklist plus up to eight service details, prioritizing blockers. Only a fully verified incident qualifies for a human closure review. The worker never resolves an incident.

### Automatic discovery in the EM graph

Open the [expanded EM example ring](http://127.0.0.1:5186/?example&role=em&infra=expanded#/knowledge?domain=Infrastructure&environment=Production) to explore simulated infrastructure across eight services. Try asking “Which services publish to and consume from payment-captured?” or “Which on-call rotation covers Payment gateway?” The example replays observations in memory. It leaves the saved catalog and provider settings unchanged. Remove `&infra=expanded` to return to the standard example.

With the **Payment authorizations timing out** drill open in the EM example, compare the [cascading incident](http://127.0.0.1:5186/?example&role=em&infra=cascade#/knowledge?domain=Infrastructure&environment=Production&incident=ops-demo-payment-timeouts) with a [stabilized snapshot](http://127.0.0.1:5186/?example&role=em&infra=stabilized#/knowledge?domain=Infrastructure&environment=Production&incident=ops-demo-payment-timeouts). Open Agent with the graph attached and choose **Investigate this incident**. Check whether the agent traces both payment and event dependencies, distinguishes observed errors from exposure, and preserves Finance approval in the Ledger runbook. Open **Impact** or ask **Check recovery**. The stabilized snapshot verifies Ledger and Payment gateway. Four earlier dependencies still need evidence. The [verified snapshot](http://127.0.0.1:5186/?example&role=em&infra=verified#/knowledge?domain=Infrastructure&environment=Production&incident=ops-demo-payment-timeouts) supplies two healthy checks for all six services. Switching snapshots leaves the incident open and performs no recovery.

To replay all three stages with an isolated fixture, run `npm run build` and then `node tests/infrastructure-ring-browser.mjs 'this incident'`. This checks which graph evidence reaches the agent. Set `LIVE_CODEX=1` on the second command to send the synthetic questions to the configured Codex agent with additional tool lookups disabled.

While the API runs, each refresh replaces the temporary infrastructure graph. **Knowledge** shows production by default. In **Infrastructure → Topology**, select a scope to include other environments. Ask the agent “Which node hosts checkout-123-abc?” with page context attached. The agent can follow the pod’s scheduling link and name the provider. The API registers Services only. It keeps discovered resource identifiers in memory and drops stale observations after three minutes in the client.

| Evidence | Graph relationships |
| --- | --- |
| Kubernetes automatic inventory | With namespace list access to Pods and ReplicaSets, Span follows controller UIDs from uniquely matched Deployments through ReplicaSets to active Pods. It links the namespace, scheduled node, cluster and named containers. A missing permission or more than 500 mapped pod observations shows a coverage gap. File mappings do not request these lists. |
| Kubernetes networking | A referenced ExternalName Service supplies an external dependency and its DNS name. LoadBalancer Service and Ingress status hostnames connect DNS to a load balancer and then to the Service or route. Host rules alone do not prove DNS resolution. |
| Tempo and Jaeger | In-scope spans associate a pod, node and running container with a service. Messaging send and receive operations identify queue publishers and consumers. Redis and Memcached spans can identify a cache by server address. Span keeps up to 500 distinct combinations per reader. |
| Traces and VictoriaMetrics | Observed caller and server pairs form directed data flows. Deployment configuration by itself supplies a dependency only. |
| AWS | Mapped RDS instances and EKS clusters link to the VPC returned in the existing account-checked describe response. |
| Grafana and VictoriaMetrics | Active alerts can provide identifiers in the labels `slo`, `sla`, `error_budget` and `on_call_rotation`. A budget requires an SLO. Its presence says nothing about remaining capacity. |

Span also reads the following optional `span.dev/` annotations on selected Services, matched Deployments and matched Argo CD Applications. Use stable identifiers of up to 120 ASCII letters, digits, dots, underscores or hyphens, starting with a letter or digit. Keep credentials, personal details, IP addresses and URLs out of these fields.

- `microservice`, `cache`, `external-dependency`, `publishes-to` and `consumes-from`. Each queue list accepts up to 16 comma-separated names. A label pair of `app.kubernetes.io/component=microservice` and `app.kubernetes.io/name` also identifies a microservice.
- `slo`, `sla`, `error-budget` and `on-call-rotation`. Put related objectives, agreements and budgets on the same object.
- `incident-id` alongside `confirmed-root-cause` or `postmortem`. The incident must already match the service and environment. These links reflect the operator’s declaration. Alerts and logs alone cannot establish a cause.

### Write a recovery runbook

Choose **New runbook** under a service’s Dependencies or create a Span document with a title beginning with `Runbook:`. Keep one procedure per document. Use an exact service ID and environment, then write the following sections with Markdown headings.

```markdown
Service: ledger-id

Environment: Production

## Symptoms
Connection pool exhausted

## Diagnostics
Compare pool usage with the previous release and inspect the waiting request count.

## Recovery
If the change introduced a regression, ask the service owner to review rollback eligibility.

## Verification
Confirm waiting requests drain and checkout latency returns to baseline.
```

Span matches symptoms locally using alert names, replica health, incident titles and a small vocabulary of related terms such as latency and timeout. It shows the original steps with a document link. It withholds tied matches, inaccessible documents, incomplete procedures, procedures containing fenced code in the steps and documents over 64,000 characters. External runbook URLs remain manual links. Review the source, environment and preconditions before approving any operational change through your usual process.

### Test the investigation

After building both the release API and client, run `node tests/infrastructure-browser.mjs` with local ClickHouse and port 5188 free. It uses synthetic providers, an isolated ClickHouse database, 100 timed snapshot reads and desktop and mobile Brave checks. Snapshot timing excludes the background provider queries.
