// Only operator-mapped resources. Check account identity before issuing any resource queries.
use super::{signals::Rows, *};
use crate::model::{Outcome, Problem};
use serde::Serialize;
use std::process::Stdio;
use tokio::process::Command;

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Settings {
    profile: String,
    region: String,
    account: String,
    resources: Vec<Resource>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Resource {
    service: String,
    kind: String,
    name: String,
}
fn identifier(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.as_bytes()[0].is_ascii_alphanumeric()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
}
impl Settings {
    pub fn validate(&self) -> Outcome<()> {
        if !identifier(&self.profile)
            || !valid_name(&self.region)
            || self.account.len() != 12
            || !self.account.bytes().all(|b| b.is_ascii_digit())
            || !(1..=12).contains(&self.resources.len())
        {
            return Err(Problem::invalid(
                "Enter a profile, region, 12-digit account ID and 1 to 12 AWS resource mappings.",
            ));
        }
        let mut keys = HashSet::new();
        for r in &self.resources {
            let valid = match r.kind.as_str() {
                "RDS" | "EKS" => identifier(&r.name),
                "ELB" => self.group(&r.name).is_some(),
                _ => false,
            };
            if !valid || !valid_name(&r.service) || !keys.insert((&r.service, &r.kind, &r.name)) {
                return Err(Problem::invalid("Check each AWS service name and resource. Use an exact target group ARN in this account and region for ELB."));
            }
        }
        Ok(())
    }
    fn group<'a>(&self, arn: &'a str) -> Option<&'a str> {
        let rest = arn.strip_prefix(&format!(
            "arn:aws:elasticloadbalancing:{}:{}:targetgroup/",
            self.region, self.account
        ))?;
        let (name, id) = rest.split_once('/')?;
        (identifier(name) && id.len() == 16 && id.bytes().all(|b| b.is_ascii_hexdigit()))
            .then_some(name)
    }
    async fn query(&self, args: &[&str], projection: &str) -> Option<Value> {
        let mut child = Command::new("aws")
            .args([
                "--profile",
                &self.profile,
                "--region",
                &self.region,
                "--output",
                "json",
                "--query",
                projection,
            ])
            .args(args)
            .env("AWS_PAGER", "")
            .env("AWS_MAX_ATTEMPTS", "1")
            .env("AWS_CLI_AUTO_PROMPT", "off")
            .env("AWS_IGNORE_CONFIGURED_ENDPOINT_URLS", "true")
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .ok()?;
        let mut bytes = vec![];
        child
            .stdout
            .take()?
            .take(65537)
            .read_to_end(&mut bytes)
            .await
            .ok()?;
        if bytes.len() > 65536 || !child.wait().await.ok()?.success() {
            return None;
        }
        serde_json::from_slice(&bytes).ok()
    }
    async fn inspect(&self, r: &Resource) -> Option<(String, bool, bool, Option<String>)> {
        let vpc = |v: &Value| {
            v.as_str()
                .filter(|s| {
                    s.strip_prefix("vpc-").is_some_and(|id| {
                        matches!(id.len(), 8 | 17) && id.bytes().all(|b| b.is_ascii_hexdigit())
                    })
                })
                .map(str::to_owned)
        };
        match r.kind.as_str() {
            "RDS" => {
                let status = self
                    .query(
                        &[
                            "rds",
                            "describe-db-instances",
                            "--db-instance-identifier",
                            &r.name,
                        ],
                        "DBInstances[0].[DBInstanceStatus,DBSubnetGroup.VpcId]",
                    )
                    .await?;
                let s = status
                    .as_str()
                    .or_else(|| status[0].as_str())
                    .filter(|s| valid_name(s))?;
                Some((
                    format!("DB instance {s}"),
                    matches!(
                        s,
                        "failed"
                            | "stopped"
                            | "storage-full"
                            | "inaccessible-encryption-credentials"
                            | "incompatible-network"
                            | "incompatible-parameters"
                            | "restore-error"
                    ),
                    s == "available",
                    vpc(&status[1]),
                ))
            }
            "EKS" => {
                let data = self
                    .query(
                        &["eks", "describe-cluster", "--name", &r.name],
                        "cluster.[status,health.issues,resourcesVpcConfig.vpcId]",
                    )
                    .await?;
                let s = data[0].as_str().filter(|s| identifier(s))?;
                let issues = data[1].as_array().map_or(0, Vec::len);
                Some((
                    format!("Cluster {s} · health issues {issues}"),
                    issues > 0 || matches!(s, "FAILED" | "DEGRADED"),
                    s == "ACTIVE" && data[1].as_array().is_some_and(Vec::is_empty),
                    vpc(&data[2]),
                ))
            }
            "ELB" => {
                let data = self
                    .query(
                        &[
                            "elbv2",
                            "describe-target-health",
                            "--target-group-arn",
                            &r.name,
                        ],
                        "TargetHealthDescriptions[].TargetHealth.State",
                    )
                    .await?;
                let targets = data.as_array()?;
                let bad = targets
                    .iter()
                    .filter(|s| *s == "unhealthy" || *s == "unhealthy.draining")
                    .count();
                let healthy = targets.iter().filter(|s| *s == "healthy").count();
                Some((
                    format!(
                        "Targets {} · healthy {healthy} · unhealthy {bad}",
                        targets.len()
                    ),
                    bad > 0 || targets.is_empty(),
                    healthy > 0 && healthy == targets.len(),
                    None,
                ))
            }
            _ => None,
        }
    }
    pub async fn read(&self, c: &Config) -> Rows {
        if self
            .query(&["sts", "get-caller-identity"], "Account")
            .await?
            .as_str()?
            != self.account
        {
            return None;
        }
        let mut rows = vec![];
        let mut jobs = tokio::task::JoinSet::new();
        for r in &self.resources {
            let Some(s) = c.service(&r.service) else {
                continue;
            };
            let id = s.id.clone();
            let r = r.clone();
            let settings = self.clone();
            jobs.spawn(async move{
                let name=format!("{} · {}",r.kind,settings.group(&r.name).unwrap_or(&r.name));
                match timeout(Duration::from_secs(6),settings.inspect(&r)).await.ok().flatten(){
                    Some((text,bad,healthy,vpc))=>json!({"discovery":{"vpc":vpc},"source":"AWS","service":id,"kind":"cloud","name":name,"text":text,"unhealthy":bad,"healthy":healthy}),
                    None=>json!({"source":"AWS","service":id,"kind":"gap","name":name,"text":"Resource health unavailable"})
                }
            });
        }
        while let Some(result) = jobs.join_next().await {
            rows.push(result.ok()?);
        }
        rows.sort_by_key(|r| format!("{}{}", r["service"], r["name"]));
        Some(rows)
    }
    pub fn unmapped(&self, c: &Config) -> bool {
        self.resources
            .iter()
            .any(|r| c.service(&r.service).is_none())
    }
}
