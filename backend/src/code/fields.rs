// Structural evidence for model links. Only identifiers and declaration locations
// leave the parser, never field values, comments, initializers or literal types.
use super::symbols::Symbol;
use serde::Serialize;
use std::collections::HashMap;
use tree_sitter::Node;

#[derive(Clone, Serialize)]
pub(super) struct Field {
    pub name: String,
    owner: usize,
    line: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    reference: Option<String>,
    optional: bool,
}

fn identifier(node: Node, source: &str) -> Option<String> {
    if !matches!(
        node.kind(),
        "identifier" | "property_identifier" | "type_identifier" | "field_identifier"
    ) || node.byte_range().len() > 96
    {
        return None;
    }
    Some(source[node.byte_range()].to_owned())
}

fn reference(node: Node, source: &str, depth: usize) -> Option<String> {
    if depth > 5 {
        return None;
    }
    match node.kind() {
        "type_identifier" => identifier(node, source),
        "type_annotation" | "array_type" | "reference_type" | "optional_type" => {
            reference(node.named_child(0)?, source, depth + 1)
        }
        "generic_type" => {
            let name = identifier(node.named_child(0)?, source)?;
            if matches!(
                name.as_str(),
                "Option" | "Vec" | "Array" | "ReadonlyArray" | "Box"
            ) {
                reference(
                    node.child_by_field_name("type_arguments")?.named_child(0)?,
                    source,
                    depth + 1,
                )
            } else {
                Some(name)
            }
        }
        _ => None,
    }
}

pub(super) fn collect(node: Node, source: &str, symbol: &mut Symbol, partial: &mut bool) {
    let mut pending = vec![node];
    let mut visited = 0;
    while let Some(n) = pending.pop() {
        visited += 1;
        if visited > 256 || symbol.fields.len() >= 32 {
            *partial = true;
            break;
        }
        match n.kind() {
            "type_alias_declaration" | "type_item" => {
                if let Some(value) = n
                    .child_by_field_name("value")
                    .or_else(|| n.child_by_field_name("type"))
                {
                    pending.push(value);
                }
            }
            "interface_declaration"
            | "class_declaration"
            | "abstract_class_declaration"
            | "struct_item"
            | "interface_body"
            | "object_type"
            | "class_body"
            | "field_declaration_list"
            | "intersection_type"
            | "extends_type_clause"
            | "class_heritage"
            | "extends_clause"
            | "parenthesized_type" => {
                let mut cursor = n.walk();
                let start = pending.len();
                for child in n.named_children(&mut cursor) {
                    if pending.len() >= 256 {
                        *partial = true;
                        break;
                    }
                    if Some(child) != n.child_by_field_name("name") {
                        pending.push(child);
                    }
                }
                pending[start..].reverse();
            }
            "type_identifier" | "identifier" => {
                if let Some(name) = identifier(n, source) {
                    symbol.bases.push(name);
                }
            }
            "property_signature"
            | "public_field_definition"
            | "field_definition"
            | "field_declaration" => {
                let Some(key) = n
                    .child_by_field_name("name")
                    .or_else(|| n.child_by_field_name("property"))
                else {
                    continue;
                };
                let Some(name) = identifier(key, source) else {
                    continue;
                };
                let ty = n.child_by_field_name("type");
                symbol.fields.push(Field {
                    name,
                    owner: symbol.id,
                    line: key.start_position().row + 1,
                    reference: ty.and_then(|t| reference(t, source, 0)),
                    optional: key.next_sibling().is_some_and(|s| s.kind() == "?")
                        || ty.is_some_and(|t| source[t.byte_range()].starts_with("Option<")),
                });
            }
            _ => {}
        }
    }
}

// Only follow unique same-file declarations. Direct members shadow inherited ones.
pub(super) fn resolve(symbols: &mut [Symbol], partial: &mut bool) {
    let mut index = HashMap::new();
    for (i, s) in symbols.iter().enumerate() {
        if matches!(s.kind, "type" | "interface" | "class" | "struct") {
            index
                .entry(s.name.clone())
                .and_modify(|item| *item = None)
                .or_insert(Some(i));
        }
    }
    for i in 0..symbols.len() {
        let mut queue = vec![i];
        let mut next = 0;
        while next < queue.len() {
            let parent = queue[next];
            next += 1;
            for base in &symbols[parent].bases {
                if let Some(Some(id)) = index.get(base) {
                    if !queue.contains(id) {
                        queue.push(*id);
                    }
                }
            }
            if parent == i {
                continue;
            }
            for j in 0..symbols[parent].fields.len() {
                let field = &symbols[parent].fields[j];
                if symbols[i].fields.iter().any(|f| f.name == field.name) {
                    continue;
                }
                if symbols[i].fields.len() >= 32 {
                    *partial = true;
                    break;
                }
                let inherited = field.clone();
                symbols[i].fields.push(inherited);
            }
        }
    }
}
