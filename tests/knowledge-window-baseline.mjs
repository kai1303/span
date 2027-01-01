// Pre-index projection kept as a parity oracle and comparison for the synthetic scale run.
export function baselineWindow(model, matches, selected, priority = [], limit = 180) {
  // Keep ordinary views bounded. An incident can reserve extra slots for impacted services.
  const ids = new Set()
  let ranked = matches
  if (matches.length > limit) {
    // Most entries share a small number of degrees. Order those buckets
    // once and keep the original order within each bucket.
    const buckets = new Map()
    for (const e of matches) {
      const degree = model.neighbors.get(e.id).length
      const bucket = buckets.get(degree)
      if (bucket) bucket.push(e)
      else buckets.set(degree, [e])
    }
    ranked = [...buckets.keys()].sort((a, b) => b - a).flatMap((degree) => buckets.get(degree))
  }
  if (selected && model.entries.has(selected)) {
    ids.add(selected)
    const adjacent = new Set(model.neighbors.get(selected).map((n) => n.id))
    // Preserve already-visible neighbors when the degree itself exceeds the cap.
    for (const e of ranked) if (ids.size < limit && adjacent.has(e.id)) ids.add(e.id)
    for (const id of adjacent) if (ids.size < limit) ids.add(id)
  }
  for (const id of priority) if (ids.size < limit && model.entries.has(id)) ids.add(id)
  if (matches.length > limit && ids.size < limit) {
    // Degree alone hides small domains and leaves isolated dots when their
    // neighbors fall below the cutoff. Reserve a pair per domain first.
    const allowed = matches.length === model.all.length ? model.entries : new Set(matches.map((e) => e.id))
    const groups = new Set()
    function pair(e) {
      if (ids.has(e.id)) return true
      const adjacent = model.neighbors.get(e.id)
      if (!adjacent.some((n) => ids.has(n.id))) {
        if (ids.size + 2 > limit) return false
        const other = adjacent.find((n) => allowed.has(n.id))
        if (!other) return false
        ids.add(other.id)
      }
      ids.add(e.id)
      return true
    }
    for (const e of ranked) {
      if (ids.size >= limit) break
      if (!groups.has(e.group) && pair(e)) groups.add(e.group)
    }
    for (const e of ranked) {
      if (ids.size >= limit) break
      pair(e)
    }
  }
  // Fill remaining slots without changing the ordering of the chart.
  for (const e of ranked) if (ids.size < limit) ids.add(e.id)

  return {
    nodes: model.all.filter((e) => ids.has(e.id)),
    links: model.links.filter((l) => ids.has(l.from) && ids.has(l.to)),
  }
}
