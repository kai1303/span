use super::*;
use std::{fs, process::Command};

#[test]
fn committed_code_only() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().canonicalize().unwrap();
    let path = root.to_str().unwrap();
    let git = |args: &[&str]| {
        assert!(Command::new("git")
            .args([
                "-c",
                "user.name=Example",
                "-c",
                "user.email=example@example.invalid",
                "-c",
                "core.hooksPath=/dev/null",
                "-c",
                "commit.gpgsign=false"
            ])
            .current_dir(&root)
            .args(args)
            .status()
            .unwrap()
            .success())
    };
    git(&["init", "-q"]);
    for (name, body) in [
        (
            "a.ts",
            "import {b} from './b.js'; // require('./ignored')\nexport function work() {return b}",
        ),
        ("b.ts", "export const b = 'do not return the source'"),
        (
            "c.jsx",
            "export * from './a'; import('./b'); require('./missing');",
        ),
        (
            "README.md",
            "# Order service\nNever expose this paragraph.\n## Payments\n```sh\n# shell example\n```",
        ),
        ("lib.rs", "mod tools;"),
        ("tools.rs", "pub fn test() {}"),
        (
            "CODEOWNERS",
            "* @demo/all\n/b.ts @demo/web\n*.rs @demo/rust\n",
        ),
        (".env.js", "const secret = 42"),
    ] {
        fs::write(root.join(name), body).unwrap();
    }
    std::os::unix::fs::symlink("b.ts", root.join("alias.ts")).unwrap();
    git(&["add", "."]);
    git(&["commit", "-qm", "fixture"]);
    fs::write(root.join("a.ts"), "function dirty(){}").unwrap();
    let commit = objects::head(path, None).unwrap();
    let result = serde_json::to_value(objects::scan(path, &commit).unwrap()).unwrap();
    let files = &result["files"];
    assert_eq!(
        result["headings"],
        serde_json::json!(["Order service", "Payments"])
    );
    assert!(!result.to_string().contains("Never expose"));
    assert_eq!(files.as_array().unwrap().len(), 5);
    assert_eq!(files[0]["symbols"][0]["name"], "work");
    assert_eq!(files[0]["symbols"][0]["line"], 2);
    assert_eq!(files[0]["imports"], serde_json::json!(["b.ts"]));
    assert_eq!(files[0]["owners"][0], "@demo/all");
    assert_eq!(files[1]["owners"][0], "@demo/web");
    assert_eq!(files[2]["imports"], serde_json::json!(["a.ts", "b.ts"]));
    assert_eq!(files[2]["unresolved"], 1);
    assert_eq!(files[3]["imports"][0], "tools.rs");
    assert!(!result.to_string().contains("do not return"));
}

#[test]
fn calls_follow_bindings_not_names() {
    let sources=std::collections::BTreeMap::from([
        ("src/other.ts", "export function pay(){}".into()),
        ("src/card.ts", "export function pay(){ commit() } function commit(){} export default function clear(){}".into()),
        ("src/orders.ts", "import clear, { pay as charge } from './card'; export const submit=()=>{charge();charge();clear()}; function fake(charge:()=>void){charge()}".into()),
        ("tests/orders.test.ts", "import * as api from '../src/orders'; test('private description',()=>api.submit())".into()),
        ("src/lib.rs", "mod store; pub fn apply() {store::save();}".into()),
        ("src/store.rs", "pub fn save(){ record() } fn record(){}".into()),
    ]);
    let graph = serde_json::to_value(analysis::analyze("abc", sources, "", 0).unwrap()).unwrap();
    let find = |path: &str, name: &str| {
        let file = graph["files"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["path"] == path)
            .unwrap();
        file["symbols"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["name"] == name)
            .unwrap()
    };
    let targets = |path: &str, name: &str| find(path, name)["calls"].as_array().unwrap();
    let pay = find("src/card.ts", "pay");
    let submit = find("src/orders.ts", "submit");
    assert_eq!(targets("src/orders.ts", "submit").len(), 2);
    assert!(targets("src/orders.ts", "submit").contains(&pay["id"]));
    assert_eq!(
        targets("src/card.ts", "pay"),
        &vec![find("src/card.ts", "commit")["id"].clone()]
    );
    assert!(targets("src/orders.ts", "fake").is_empty());
    assert_eq!(
        targets("tests/orders.test.ts", "test L1"),
        &vec![submit["id"].clone()]
    );
    assert_eq!(
        targets("src/lib.rs", "apply"),
        &vec![find("src/store.rs", "save")["id"].clone()]
    );
    assert!(!graph.to_string().contains("private description"));
}

#[test]
fn source_links_only_resolved_occurrences() {
    let code = "export function run(){\r\n  /* charge() 🦊 */ charge('charge()'); api.pay(); charge(); unknown()\r\n}";
    let sources = std::collections::BTreeMap::from([
        (
            "a.ts",
            format!("import {{pay as charge}} from './b'; import * as api from './b'; {code}"),
        ),
        ("b.ts", "export function pay() {}".to_owned()),
    ]);
    let graph = analysis::analyze("abc", sources, "", 0).unwrap();
    let index = Index::build("abc".into(), graph).unwrap();
    let mut sites = index.definitions[&0].sites.clone();
    assert!(!std::str::from_utf8(&index.bytes).unwrap().contains("sites"));
    source_offsets(code, &mut sites).unwrap();
    let units: Vec<_> = code.encode_utf16().collect();
    let actual: Vec<_> = sites
        .iter()
        .map(|s| {
            assert_eq!(s.target, 1);
            String::from_utf16(&units[s.start..s.end]).unwrap()
        })
        .collect();
    assert_eq!(actual, ["charge", "pay", "charge"]);
    assert_eq!(
        sites[0].start,
        code.split("*/ ").next().unwrap().encode_utf16().count() + 3
    );
}

#[test]
fn relationships_follow_declared_fields_without_values_or_nested_members() {
    let sources = std::collections::BTreeMap::from([
        ("models.ts", "type Service = { name:string }\ntype Event = { serviceId:string; meta:{ hidden: number } }\nexport type Deployment = Event & {fixes?:string; service: Service; status:'secret' }\ninterface Extended extends Event { items:Service[] }\nclass Example { key: Service; value = 'secret' }".into()),
        ("other.rs", "pub struct Job { pub service: Option<Service> }".into()),
    ]);
    let graph = serde_json::to_value(analysis::analyze("abc", sources, "", 0).unwrap()).unwrap();
    let symbols = &graph["files"][0]["symbols"];
    let deployment = &symbols[2]["fields"];
    assert_eq!(deployment[0]["name"], "fixes");
    assert_eq!(deployment[0]["optional"], true);
    assert_eq!(deployment[1]["reference"], "Service");
    assert_eq!(deployment[3]["name"], "serviceId");
    assert_eq!(deployment[3]["owner"], 1);
    assert_eq!(deployment[3]["line"], 2);
    assert_eq!(symbols[3]["fields"][1]["name"], "serviceId");
    assert_eq!(symbols[4]["fields"][0]["reference"], "Service");
    let job = &graph["files"][1]["symbols"][0]["fields"][0];
    assert_eq!(job["name"], "service");
    assert_eq!(job["reference"], "Service");
    assert_eq!(job["optional"], true);
    assert!(!graph.to_string().contains("secret"));
    assert!(!graph.to_string().contains("hidden"));
}
