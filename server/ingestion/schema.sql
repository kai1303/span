CREATE TABLE IF NOT EXISTS {prefix}raw (
 source LowCardinality(String), stream LowCardinality(String), event_id String,
 version UInt64, occurred_ms UInt64, payload String CODEC(ZSTD(3)),
 received_at DateTime64(3, 'UTC') DEFAULT now64(3)
) ENGINE=ReplacingMergeTree ORDER BY (source,stream,event_id);

CREATE TABLE IF NOT EXISTS {prefix}history (
 source LowCardinality(String), stream LowCardinality(String), event_id String,
 version UInt64, occurred_ms UInt64, mapper_version UInt32,
 entity_type LowCardinality(String), entity_id String, removed UInt8,
 kind LowCardinality(String), title String, status String, project_id String, actor_id String,
 edges Array(Tuple(String,String)), data String CODEC(ZSTD(3))
) ENGINE=ReplacingMergeTree ORDER BY (source,stream,event_id,mapper_version);

CREATE TABLE IF NOT EXISTS {prefix}runs (
 source LowCardinality(String),stream LowCardinality(String), run_id UUID,
 operation LowCardinality(String), step UInt32, state LowCardinality(String),
 cursor String, event_count UInt64, retries UInt32, error_stage LowCardinality(String),
 recorded_at DateTime64(6,'UTC') DEFAULT now64(6)
) ENGINE=MergeTree ORDER BY (source,stream,recorded_at,run_id,step);

CREATE VIEW IF NOT EXISTS {prefix}current AS
SELECT source,stream,entity_type,entity_id,kind,title,status,project_id,actor_id,
  fromUnixTimestamp64Milli(toInt64(occurred_ms),'UTC') AS occurred_at, edges, data, version
FROM (
 SELECT * FROM {prefix}history
 ORDER BY version DESC,mapper_version DESC,event_id DESC
 LIMIT 1 BY source,stream,entity_type,entity_id
) WHERE removed=0;

CREATE VIEW IF NOT EXISTS {prefix}records AS
SELECT entity_id AS id,kind,title,status,project_id,occurred_at AS updated_at,data,source,stream
FROM {prefix}current WHERE entity_type='record';

CREATE VIEW IF NOT EXISTS {prefix}identities AS
SELECT entity_id AS alias_id,argMax(actor_id,tuple(occurred_at,source,stream)) AS person_id
FROM {prefix}current WHERE entity_type='identity' GROUP BY entity_id;

CREATE VIEW IF NOT EXISTS {prefix}relationships AS
SELECT source,stream,entity_type,entity_id,edge.1 AS relation,edge.2 AS target_id
FROM {prefix}current ARRAY JOIN edges AS edge;

CREATE VIEW IF NOT EXISTS {prefix}activities AS
SELECT c.source AS source,c.stream AS stream,c.entity_id AS id,c.kind AS kind,c.title AS title,
 c.project_id AS project_id,c.status AS status,c.occurred_at AS occurred_at,
 c.actor_id AS actor_id,if(empty(i.person_id),c.actor_id,i.person_id) AS person_id,c.data AS data
FROM {prefix}current AS c LEFT JOIN {prefix}identities AS i ON c.actor_id=i.alias_id
WHERE c.entity_type='activity';

CREATE VIEW IF NOT EXISTS {prefix}daily AS
SELECT toDate(occurred_at,'UTC') AS day,source,kind,project_id,person_id,status,count() AS events
FROM {prefix}activities GROUP BY day,source,kind,project_id,person_id,status;

CREATE VIEW IF NOT EXISTS {prefix}attention AS
SELECT id,kind,title,project_id,JSONExtractString(data,'target') AS due,
 multiIf(kind='risk','Open risk',kind='decision','Pending decision','Overdue') AS reason
FROM {prefix}records
WHERE status NOT IN ('Completed','Canceled') AND
(kind IN ('risk','decision') OR (kind IN ('issue','commitment','project','objective')
 AND notEmpty(due) AND due<toString(today())));
