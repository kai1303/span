import type { Post } from './model.ts'

// Match phrases on word boundaries so, for example, "AI" never matches "availability".
const rules = {
  Security:
    /\b(?:security|securing|privacy|private data|personal data|anonymiz\w*|de-identif\w*|authentication|authorization|cryptograph\w*|encryption|fraud|backdoors?|vulnerabilit\w*|attackers?|malware|zero trust|oauth)\b/i,
  'AI & ML':
    /\b(?:ai|genai|generative|machine learning|ml|mlp|llms?|agents?|agentic|inference|neural|embeddings?|language models?|coding models?|model serving|deep learning|natural language|recommend(?:ation|er)s?|sequence modeling|models? (?:training|evaluation)|modeling|evals?|fine-tuning|transformers?|fact-checking)\b/i,
  Databases:
    /\b(?:databases?|sql|postgres(?:ql)?|mysql|redis|mongodb|clickhouse|cassandra|shards?|sharding|replicas?|replication|query engine|indexing|key-value|dynamodb|presto)\b/i,
  Reliability:
    /\b(?:reliability|resilien\w*|failover|outages?|downtime|observability|monitoring|incidents?|sre|tracing|on-call|postmortems?|failure diagnosis|auto-remediat\w*)\b/i,
  Infrastructure:
    /\b(?:infra(?:structure)?|kubernetes|k8s|cloud|containers?|docker|networking|distributed (?:systems?|proxy|computing)|data plane|load balanc\w*|clusters?|workload identity|service mesh|data centers?|sandbox(?:es)?|fleet|service-to-service|deployment)\b/i,
  'Data engineering':
    /\b(?:data (?:pipelines?|warehouses?|lakes?|engineering|platform|processing)|datalake|streaming|kafka|flink|spark|etl|batch processing|entity graph|analytics|real-time data|change data capture|velox)\b/i,
  'Developer tools':
    /\b(?:developer (?:tools?|products?|experience|productivity)|coding (?:agents?|models?)|pull requests?|build (?:system|cache)|ci\/cd|compilers?|sdks?|codebase|debugging|language upgrades?|prototyping|formatting|open source|linux foundation|synthetic testing|benchmarks?)\b/i,
  'Search & ranking': /\b(?:search|ranking|personaliz\w*|recommend(?:ation|er)s?|retrieval)\b/i,
  Payments:
    /\b(?:payments?|checkout|billing|money management|stablecoins?|card networks?|transactions?|payouts?|pay your|financial (?:infrastructure|services))\b/i,
  Backend:
    /\b(?:backend|apis?|graphql|grpc|webhooks?|microservices?|workflow engine|distributed systems?|orchestrat\w*|state machines?|serverless|event-driven)\b/i,
  Frontend:
    /\b(?:frontend|react|javascript|typescript|css|web performance|design system|browser|web apps?)\b/i,
  'Engineering culture':
    /\b(?:engineering (?:culture|teams?|leadership|management)|onboarding|mentorship|hiring|career growth|engineering managers?|team structure)\b/i,
  'Data science':
    /\b(?:data science|forecasting|causal inference|experimentation|measuring the impact|a\/b test\w*)\b/i,
  Media: /\b(?:video|audio|hdr|codecs?|encoding|transcoding|media processing|playback)\b/i,
  'Product engineering':
    /\b(?:user experience|product design|airport experience|battery life|hardware|mobile apps?|ios|android)\b/i,
}
export type Topic = keyof typeof rules
const topics = Object.keys(rules) as Topic[]

export function postTopics(post: Pick<Post, 'title' | 'preview'>): Topic[] {
  const match = (text: string) => topics.filter((topic) => rules[topic].test(text)).slice(0, 2)
  const primary = match(post.title)
  return primary.length ? primary : match(post.preview?.text ?? '')
}

export function validTopic(value?: string) {
  return topics.find((topic) => topic === value)
}
