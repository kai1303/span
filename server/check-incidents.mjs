// Same graph and recovery policy as the EM example. Only check states go to storage.
import { readFileSync } from 'node:fs'
import { fleetTopology } from '../src/domains/operations/infrastructure.ts'
import { trackIncidents } from '../src/domains/operations/incidentRecovery.ts'

const { items, snapshot, claims, grafana, now, previous } = JSON.parse(readFileSync(0, 'utf8'))
const live = fleetTopology(items, snapshot, grafana, now)
live.claims = claims
process.stdout.write(JSON.stringify(trackIncidents(items, live, now, previous)))
