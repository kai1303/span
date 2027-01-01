// Only the explicit Review action can supply a publisher. No agent or local
// approval can select a URL, refspec, credential profile or GitHub account.
use super::{git, repositories, Run, Source};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{path::Path, process::Stdio, time::Duration};
use tokio::{io::AsyncWriteExt, process::Command, time::timeout};

type Result<T> = std::result::Result<T, &'static str>;
const TARGET: &str = "Check the GitHub repository, base branch and reviewed commit.";
const ACCESS: &str = "Could not verify the GitHub branches. Check GitHub access and retry.";
const PUSH: &str = "Could not confirm the push. Check the remote feature branch and retry.";
const LOOKUP: &str = "Could not check for an existing PR. Check GitHub access and retry.";
const PR: &str =
    "The branch is on GitHub. Check pull request permissions and retry to find or create the PR.";
const CONFLICT: &str =
    "A different or closed pull request already uses this branch. Check GitHub before retrying.";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Target {
    pub github: String,
    base_branch: String,
    head: String,
    tree: String,
}

impl Target {
    pub(super) fn matches(&self, run: &Run) -> bool {
        run.github.as_ref() == Some(&self.github)
            && run.base_branch.as_ref() == Some(&self.base_branch)
            && run.feature_head.as_ref() == Some(&self.head)
            && self.head != run.base
            && self.tree == run.tree
            && run.branch == format!("span/{}", run.id)
            && run.branch != self.base_branch
            && uuid::Uuid::parse_str(&run.id).is_ok()
            && repositories::github_origin(&format!("https://github.com/{}", self.github)).as_ref()
                == Some(&self.github)
    }
}

// Push from a private bare repo to avoid inheriting checkout-local URL
// rewrites, push settings, hooks, alternate remotes or credential helpers.
fn staging(path: &str, slug: &str) -> Result<tempfile::TempDir> {
    if git::github_origin(path).as_deref() != Some(slug) {
        return Err(TARGET);
    }
    let dir = tempfile::tempdir().map_err(|_| TARGET)?;
    let status = git::git(dir.path())
        .args([
            "clone",
            "--bare",
            "--shared",
            "--local",
            "--no-tags",
            "--template=",
            "--",
            path,
            ".",
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|_| TARGET)?;
    if !status.success() {
        return Err(TARGET);
    }
    Ok(dir)
}

async fn invoke(
    source: &Source,
    mut cmd: Command,
    input: Option<Value>,
    error: &'static str,
) -> Result<Vec<u8>> {
    cmd.env("HOME", std::env::var_os("HOME").ok_or(ACCESS)?)
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .kill_on_drop(true)
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        });
    source.authenticate(&mut cmd).await?;
    timeout(Duration::from_secs(90), async {
        let mut child = cmd.spawn().map_err(|_| error)?;
        if let Some(body) = input {
            child
                .stdin
                .take()
                .ok_or(error)?
                .write_all(body.to_string().as_bytes())
                .await
                .map_err(|_| error)?;
        }
        let out = child.wait_with_output().await.map_err(|_| error)?;
        if !out.status.success() {
            return Err(error);
        }
        Ok(out.stdout)
    })
    .await
    .map_err(|_| error)?
}

fn transport(root: &Path) -> Command {
    let mut cmd = Command::from(git::git(root));
    cmd.env("GIT_ALLOW_PROTOCOL", "https").args([
        "-c",
        "http.followRedirects=false",
        "-c",
        "credential.helper=!gh auth git-credential",
    ]);
    cmd
}

fn needs_push(
    refs: &str,
    base_ref: &str,
    base: &str,
    feature_ref: &str,
    head: &str,
) -> Result<bool> {
    let find = |name: &str| {
        refs.lines()
            .filter_map(|l| l.split_once('\t'))
            .find(|(_, r)| *r == name)
            .map(|(sha, _)| sha)
    };
    if find(base_ref) != Some(base) {
        return Err("The GitHub base differs from the tested revision. Update the checkout and rerun the checks.");
    }
    match find(feature_ref) {
        None => Ok(true),
        Some(sha) if sha == head => Ok(false),
        _ => Err(
            "A different commit is already on the remote feature branch. Nothing was overwritten.",
        ),
    }
}

fn push(cmd: &mut Command, url: &str, reference: &str, head: &str) {
    // Empty expected value means create only, including a race after ls-remote.
    cmd.args([
        "push",
        "--no-follow-tags",
        &format!("--force-with-lease={reference}:"),
        "--",
        url,
        &format!("{head}:{reference}"),
    ]);
}

fn api(root: &Path, route: &str, post: bool) -> Command {
    let mut cmd = Command::new("gh");
    cmd.env_clear()
        .env("PATH", "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin")
        .current_dir(root)
        .args([
            "api",
            "--hostname",
            "github.com",
            "--method",
            if post { "POST" } else { "GET" },
            route,
        ]);
    if post {
        cmd.args(["--input", "-"]);
    }
    cmd
}

fn number(pull: &Value, slug: &str, branch: &str, base: &str, head: &str) -> Result<u64> {
    let same_repo = |repo: &Value| {
        repo["full_name"]
            .as_str()
            .is_some_and(|s| s.eq_ignore_ascii_case(slug))
    };
    if pull["state"] != "open"
        || !same_repo(&pull["head"]["repo"])
        || !same_repo(&pull["base"]["repo"])
        || pull["head"]["ref"] != branch
        || pull["base"]["ref"] != base
        || pull["head"]["sha"] != head
    {
        return Err(CONFLICT);
    }
    pull["number"].as_u64().filter(|n| *n > 0).ok_or(PR)
}

pub(super) async fn create(run: &Run, source: &Source, head: &str) -> Result<u64> {
    let slug = &source.slug;
    let path = run.path.clone();
    let repo = slug.clone();
    let dir = tokio::task::spawn_blocking(move || staging(&path, &repo))
        .await
        .map_err(|_| TARGET)??;
    publish(run, slug, head, dir.path(), |cmd, body, error| {
        invoke(source, cmd, body, error)
    })
    .await
}

async fn publish<F, Fut>(run: &Run, slug: &str, head: &str, root: &Path, mut send: F) -> Result<u64>
where
    F: FnMut(Command, Option<Value>, &'static str) -> Fut,
    Fut: std::future::Future<Output = Result<Vec<u8>>>,
{
    if run.github.as_deref() != Some(slug)
        || run.feature_head.as_deref() != Some(head)
        || head == run.base
        || run.branch != format!("span/{}", run.id)
    {
        return Err(TARGET);
    }
    let base = run.base_branch.as_deref().ok_or(TARGET)?;
    let branch = &run.branch;
    let owner = slug.split_once('/').ok_or(TARGET)?.0;
    let report = run
        .turns
        .last()
        .filter(|t| t.role == super::agents::Role::Delivery && !t.output.trim().is_empty())
        .ok_or(TARGET)?;

    // Recover an interrupted response before attempting any additional writes.
    let route = format!("repos/{slug}/pulls");
    let lookup = api(
        root,
        &format!("{route}?state=all&head={owner}:{branch}"),
        false,
    );
    let existing: Vec<Value> =
        serde_json::from_slice(&send(lookup, None, LOOKUP).await?).map_err(|_| LOOKUP)?;
    match existing.as_slice() {
        [one] => return number(one, slug, branch, base, head),
        [] => (),
        _ => return Err(CONFLICT),
    }
    let url = format!("https://github.com/{slug}.git");
    let base_ref = format!("refs/heads/{base}");
    let feature_ref = format!("refs/heads/{branch}");
    let mut ls = transport(root);
    ls.args(["ls-remote", "--refs", &url, &base_ref, &feature_ref]);
    let refs = send(ls, None, ACCESS).await?;
    if needs_push(
        std::str::from_utf8(&refs).map_err(|_| ACCESS)?,
        &base_ref,
        &run.base,
        &feature_ref,
        head,
    )? {
        let mut cmd = transport(root);
        push(&mut cmd, &url, &feature_ref, head);
        send(cmd, None, PUSH).await?;
    }
    let body = json!({"title":run.title,"head":branch,"base":base,"body":report.output});
    let pull = serde_json::from_slice(&send(api(root, &route, true), Some(body), PR).await?)
        .map_err(|_| PR)?;
    number(&pull, slug, branch, base, head)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::tests::{fixture, run};

    #[test]
    fn push_only_the_approved_sha_and_never_replace_an_existing_branch() {
        let (_repo, path) = fixture();
        let repo = Path::new(&path);
        let remote = tempfile::tempdir().unwrap();
        let dest = remote.path().to_str().unwrap();
        let local = |args: &[&str]| {
            let out = git::git(repo).args(args).output().unwrap();
            assert!(out.status.success());
            String::from_utf8(out.stdout).unwrap().trim().to_owned()
        };
        local(&["remote", "add", "origin", "git@github.com:Demo/Widget.git"]);
        local(&["init", "--bare", "-q", dest]);
        let head = local(&["rev-parse", "HEAD"]);
        let stage = staging(&path, "demo/widget").unwrap();
        let reference = "refs/heads/span/feature";
        let send = |sha: &str| {
            let mut cmd = Command::from(git::git(stage.path()));
            push(&mut cmd, dest, reference, sha);
            cmd.as_std_mut().output().unwrap().status.success()
        };
        assert!(send(&head));
        assert_eq!(
            local(&["ls-remote", "--refs", dest]),
            format!("{head}\t{reference}")
        );
        // Even a fast-forward must fail when a different tip already exists.
        let other = local(&[
            "-c",
            "user.name=T",
            "-c",
            "user.email=t@localhost",
            "commit-tree",
            "HEAD^{tree}",
            "-p",
            "HEAD",
            "-m",
            "next",
        ]);
        assert!(!send(&other));
        assert_eq!(
            local(&["ls-remote", "--refs", dest]),
            format!("{head}\t{reference}")
        );
        assert!(staging(&path, "other/widget").is_err());
    }

    #[test]
    fn publication_is_bound_to_the_visible_review_and_retries_match_only_the_same_pr() {
        let mut row = run(String::new());
        row.branch = format!("span/{}", row.id);
        row.github = Some("demo/widget".into());
        row.base_branch = Some("main".into());
        row.feature_head = Some("checked".into());
        row.tree = "tree".into();
        let target = Target {
            github: "demo/widget".into(),
            base_branch: "main".into(),
            head: "checked".into(),
            tree: "tree".into(),
        };
        assert!(target.matches(&row));
        row.feature_head = None;
        assert!(!target.matches(&row));
        row.feature_head = Some("checked".into());
        row.base_branch = Some("other".into());
        assert!(!target.matches(&row));
        let check = |refs| needs_push(refs, "base", "original", "topic", "checked");
        assert_eq!(check("original\tbase"), Ok(true));
        assert_eq!(check("original\tbase\nchecked\ttopic"), Ok(false));
        assert!(check("moved\tbase").is_err());
        assert!(check("original\tbase\nother\ttopic").is_err());
        let repo = json!({"full_name":"Demo/Widget"});
        let mut pr = json!({"number":12,"state":"open","head":{"repo":repo,"ref":"topic","sha":"checked"},"base":{"repo":repo,"ref":"main"}});
        let verify = |p: &Value| number(p, "demo/widget", "topic", "main", "checked");
        assert_eq!(verify(&pr), Ok(12));
        pr["state"] = json!("closed");
        assert_eq!(verify(&pr), Err(CONFLICT));
        pr["state"] = json!("open");
        pr["head"]["sha"] = json!("other");
        assert_eq!(verify(&pr), Err(CONFLICT));
    }

    #[tokio::test]
    async fn publish_retries_a_partial_push_and_a_lost_pr_response_without_duplicate_writes() {
        let (_repo, path) = fixture();
        let mut row = run(path);
        row.base = "base".into();
        row.base_branch = Some("main".into());
        row.github = Some("demo/widget".into());
        row.feature_head = Some("checked".into());
        row.branch = format!("span/{}", row.id);
        row.begin(
            crate::factory::agents::Role::Delivery,
            "Internal instructions",
        );
        row.finish_turn("Reviewed changes");
        let repo = json!({"full_name":"demo/widget"});
        let pr = json!({"number":74,"state":"open","head":{"repo":repo,"ref":row.branch,"sha":"checked"},"base":{"repo":repo,"ref":"main"}});
        let root = Path::new(&row.path);
        let mut pushes = 0;
        let mut posts = 0;
        let mut created = false;
        let mut remote = |cmd: Command, body: Option<Value>, action| {
            let args = cmd
                .as_std()
                .get_args()
                .map(|s| s.to_str().unwrap())
                .collect::<Vec<_>>();
            std::future::ready(match action {
                LOOKUP => {
                    assert!(args.contains(&"GET"));
                    assert_eq!(
                        args.last().unwrap(),
                        &format!("repos/demo/widget/pulls?state=all&head=demo:{}", row.branch)
                    );
                    Ok(if created { json!([pr]) } else { json!([]) }
                        .to_string()
                        .into_bytes())
                }
                ACCESS => {
                    assert!(args.contains(&"https://github.com/demo/widget.git"));
                    let mut refs = "base\trefs/heads/main\n".to_string();
                    if pushes > 0 {
                        refs.push_str(&format!("checked\trefs/heads/{}\n", row.branch));
                    }
                    Ok(refs.into_bytes())
                }
                PUSH => {
                    assert_eq!(
                        args.last().unwrap(),
                        &format!("checked:refs/heads/{}", row.branch)
                    );
                    pushes += 1;
                    Ok(vec![])
                }
                PR => {
                    assert!(args.contains(&"POST") && args.contains(&"repos/demo/widget/pulls"));
                    assert_eq!(
                        body,
                        Some(
                            json!({"title":row.title,"head":row.branch,"base":"main","body":"Reviewed changes"})
                        )
                    );
                    posts += 1;
                    created = posts == 2;
                    Err(PR)
                }
                _ => panic!("unexpected publication operation"),
            })
        };
        for expected in [Err(PR), Err(PR), Ok(74)] {
            assert_eq!(
                publish(&row, "demo/widget", "checked", root, &mut remote).await,
                expected
            );
        }
        assert_eq!((pushes, posts), (1, 2));
    }
}
