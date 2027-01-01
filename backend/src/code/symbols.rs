// Extract lexical declarations and candidate calls while the tree is alive.
// No source, comments, literal test names or call arguments leave the parser.
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use tree_sitter::Node;

#[derive(Clone, Serialize)]
pub(super) struct CallSite {
    pub start: usize,
    pub end: usize,
    pub target: usize,
}

#[derive(Serialize)]
pub(super) struct Symbol {
    pub id: usize,
    #[serde(skip)]
    pub span: tree_sitter::Range,
    pub name: String,
    pub kind: &'static str,
    pub line: usize,
    pub column: usize,
    pub test: bool,
    pub calls: BTreeSet<usize>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub fields: Vec<super::fields::Field>,
    #[serde(skip)]
    pub bases: Vec<String>,
    #[serde(skip)]
    pub exported: bool,
    #[serde(skip)]
    pub default: bool,
    #[serde(skip)]
    pub candidates: BTreeMap<String, Vec<usize>>,
    #[serde(skip)]
    pub sites: Vec<CallSite>,
    #[serde(skip)]
    pub shadows: BTreeSet<String>,
}

#[derive(Default)]
pub(super) struct Module {
    pub imports: BTreeMap<String, (String, String)>,
    pub symbols: Vec<Symbol>,
    active: Vec<(usize, usize)>,
    pub partial: bool,
    count: usize,
    occurrences: usize,
}

fn text<'a>(node: Node, source: &'a str) -> &'a str {
    &source[node.byte_range()]
}
fn field<'a>(node: Node, source: &'a str, key: &str) -> Option<&'a str> {
    let n = node.child_by_field_name(key)?;
    (n.byte_range().len() <= 128).then(|| text(n, source))
}

impl Module {
    pub fn bind(&mut self, node: Node, source: &str, target: &str) {
        if node.kind() != "import_statement" || text(node, source).starts_with("import type ") {
            return;
        }
        let Some(clause) = node.named_child(0).filter(|n| n.kind() == "import_clause") else {
            return;
        };
        let mut cursor = clause.walk();
        for child in clause.named_children(&mut cursor) {
            match child.kind() {
                "identifier" => self.binding(text(child, source), target, "default"),
                "namespace_import" => {
                    if let Some(local) = child.named_child(0) {
                        self.binding(text(local, source), target, "*")
                    }
                }
                "named_imports" => {
                    let mut c = child.walk();
                    for spec in child.named_children(&mut c) {
                        if text(spec, source).starts_with("type ") {
                            continue;
                        }
                        if let Some(name) = field(spec, source, "name") {
                            self.binding(
                                field(spec, source, "alias").unwrap_or(name),
                                target,
                                name,
                            );
                        }
                    }
                }
                _ => (),
            }
        }
    }

    fn binding(&mut self, local: &str, target: &str, name: &str) {
        if self.imports.len() >= 512 || local.len() > 128 {
            self.partial = true;
            return;
        }
        self.imports
            .insert(local.into(), (target.into(), name.into()));
    }

    pub fn visit(&mut self, node: Node, source: &str, path: &str, next: &mut usize) {
        if !node.is_named() {
            return;
        }
        while self
            .active
            .last()
            .is_some_and(|(end, _)| *end <= node.start_byte())
        {
            self.active.pop();
        }
        if node.kind() == "use_declaration"
            && node.parent().is_some_and(|p| p.kind() == "source_file")
        {
            if let Some(arg) = field(node, source, "argument") {
                let (target, alias) = arg.split_once(" as ").unwrap_or((arg, ""));
                if let Some((module, name)) = target.rsplit_once("::") {
                    self.binding(if alias.is_empty() { name } else { alias }, module, name);
                }
            }
        }
        let active = self.active.last().map(|(_, i)| *i);
        let callee = match node.kind() {
            "call_expression" => node.child_by_field_name("function"),
            "jsx_opening_element" | "jsx_self_closing_element" => node
                .child_by_field_name("name")
                .filter(|n| text(*n, source).starts_with(char::is_uppercase)),
            _ => None,
        }
        .filter(|n| n.byte_range().len() <= 128);
        let call = callee.map(|n| text(n, source));
        let test =
            matches!(call, Some("test" | "it" | "test.only" | "it.only")) && active.is_none();
        if let Some(i) = active {
            if let Some(n) = callee {
                let symbol = &mut self.symbols[i];
                let target = text(n, source);
                if self.count >= 1024 && !symbol.candidates.contains_key(target) {
                    self.partial = true;
                } else {
                    let ends = symbol.candidates.entry(target.into()).or_insert_with(|| {
                        self.count += 1;
                        Vec::new()
                    });
                    if self.occurrences < 4096 {
                        ends.push(n.end_byte() - symbol.span.start_byte);
                        self.occurrences += 1;
                    } else {
                        self.partial = true;
                    }
                }
            }
            // A shadowed identifier must never become an edge to a same-named import.
            let binding = match node.kind() {
                "variable_declarator" | "function_declaration" => field(node, source, "name"),
                "parameter" | "let_declaration" | "required_parameter" | "optional_parameter" => {
                    field(node, source, "pattern")
                }
                "arrow_function" => field(node, source, "parameter"),
                "identifier"
                    if node
                        .parent()
                        .is_some_and(|p| p.kind() == "formal_parameters") =>
                {
                    Some(text(node, source))
                }
                _ => None,
            };
            if let Some(local) = binding {
                self.symbols[i].shadows.insert(local.into());
            }
            return;
        }
        let kind = match node.kind() {
            "function_declaration" | "generator_function_declaration" => "function",
            "function_item" if node.parent().is_some_and(|p| p.kind() == "source_file") => {
                "function"
            }
            "function_item" | "method_definition" => "method",
            "class_declaration" | "abstract_class_declaration" => "class",
            "struct_item" => "struct",
            "interface_declaration" | "trait_item" => "interface",
            "type_alias_declaration" | "type_item" => "type",
            "enum_declaration" | "enum_item" => "enum",
            "variable_declarator"
                if node.child_by_field_name("value").is_some_and(|v| {
                    matches!(v.kind(), "arrow_function" | "function_expression")
                }) =>
            {
                "function"
            }
            "variable_declarator" | "const_item" => "variable",
            _ if test => "test",
            _ => return,
        };
        if self.symbols.len() >= 64 || *next >= 32000 {
            self.partial = true;
            return;
        }
        let name_node = if test {
            node
        } else {
            let Some(n) = node.child_by_field_name("name") else {
                return;
            };
            if !matches!(
                n.kind(),
                "identifier" | "type_identifier" | "property_identifier"
            ) || n.byte_range().len() > 96
            {
                return;
            }
            n
        };
        let line = name_node.start_position().row + 1;
        let name = if test {
            format!("test L{line}")
        } else {
            text(name_node, source).to_owned()
        };
        let declaration = if node.kind() == "variable_declarator" {
            node.parent().unwrap_or(node)
        } else {
            node
        };
        let export = declaration
            .parent()
            .filter(|n| n.kind() == "export_statement");
        let default = export.is_some_and(|e| e.child(1).is_some_and(|n| n.kind() == "default"));
        let rust_test = node.kind() == "function_item"
            && node.prev_named_sibling().is_some_and(|n| {
                n.kind() == "attribute_item"
                    && matches!(text(n, source), "#[test]" | "#[tokio::test]")
            });
        let tests = path.contains(".test.")
            || path.contains(".spec.")
            || path
                .split('/')
                .any(|s| matches!(s, "tests" | "__tests__" | "test" | "tests.rs"));
        if matches!(kind, "function" | "method" | "test") {
            self.active.push((node.end_byte(), self.symbols.len()));
        }
        self.symbols.push(Symbol {
            id: *next,
            span: export.unwrap_or(declaration).range(),
            name,
            kind,
            line,
            column: name_node.start_position().column + 1,
            test: test || rust_test || tests,
            exported: export.is_some(),
            default,
            calls: Default::default(),
            fields: Vec::new(),
            bases: Vec::new(),
            candidates: Default::default(),
            sites: Vec::new(),
            shadows: Default::default(),
        });
        if matches!(kind, "class" | "struct" | "interface" | "type") {
            super::fields::collect(
                node,
                source,
                self.symbols.last_mut().unwrap(),
                &mut self.partial,
            );
        }
        *next += 1;
    }
}
