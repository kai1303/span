use scraper::{ElementRef, Html, Selector};
use serde_json::{json, Value};
use url::Url;

pub fn article_url(base: &Url, raw: &str) -> Option<Url> {
    let mut link = base.join(raw.trim()).ok()?;
    if raw.trim().is_empty()
        || link.origin() != base.origin()
        || !link.username().is_empty()
        || link.password().is_some()
        || link.path() == "/"
    {
        return None;
    }
    link.set_query(None);
    link.set_fragment(None);
    Some(link)
}

fn media(base: &Url, raw: &str) -> Option<Url> {
    let url = base.join(raw).ok()?;
    if url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    match url.host_str()? {
        "cdn-images-1.medium.com"
        | "airbnb.tech"
        | "engineering.fb.com"
        | "stripe.dev"
        | "tb-static.uber.com"
        | "cn-geo1.uber.com" => Some(url),
        _ => None,
    }
}

// Copy semantic nodes only. Attributes and source markup never reach the renderer.
fn children(parent: ElementRef, base: &Url, depth: usize, words: &mut usize) -> Vec<Value> {
    let mut out = Vec::new();
    if depth > 32 {
        return out;
    }
    for child in parent.children() {
        if let Some(text) = child.value().as_text() {
            *words += text.split_whitespace().count();
            out.push(json!(text.to_string()));
            continue;
        }
        let Some(el) = ElementRef::wrap(child) else {
            continue;
        };
        let tag = el.value().name();
        match tag {
            "script" | "style" | "form" | "iframe" | "object" | "video" | "audio" | "noscript"
            | "svg" | "nav" | "button" | "template" | "aside" => continue,
            "img" => {
                if let Some(url) = el.attr("src").and_then(|v| media(base, v)) {
                    out.push(
                        json!({"tag":"img","src":url.as_str(),"alt":el.attr("alt").unwrap_or("")}),
                    );
                }
            }
            "pre" => {
                let language = std::iter::once(el)
                    .chain(el.child_elements())
                    .flat_map(|e| e.value().classes())
                    .find_map(|s| {
                        s.strip_prefix("language-")
                            .or_else(|| s.strip_prefix("lang-"))
                    })
                    .unwrap_or("text");
                let code = el.text().collect::<String>();
                *words += code.split_whitespace().count();
                out.push(json!({"tag":"pre","language":language,"code":code}));
            }
            "br" | "hr" => out.push(json!({"tag":tag})),
            _ => {
                let parts = children(el, base, depth + 1, words);
                if parts.is_empty() {
                    continue;
                }
                match tag {
                    "a" => {
                        if let Some(link) =
                            el.attr("href").and_then(|h| base.join(h).ok()).filter(|u| {
                                u.scheme() == "https"
                                    && u.username().is_empty()
                                    && u.password().is_none()
                            })
                        {
                            out.push(json!({"tag":"a","href":link.as_str(),"children":parts}))
                        } else {
                            out.extend(parts)
                        }
                    }
                    "p" | "h2" | "h3" | "h4" | "h5" | "ul" | "ol" | "li" | "blockquote"
                    | "strong" | "b" | "em" | "i" | "code" | "sub" | "sup" | "figure"
                    | "figcaption" | "table" | "thead" | "tbody" | "th" | "td" | "tr" | "div" => {
                        out.push(json!({"tag":tag,"children":parts}))
                    }
                    _ => out.extend(parts),
                }
            }
        }
    }
    out
}

pub fn content(raw: &str, base: &Url, page: bool) -> (Vec<Value>, usize) {
    if raw.len() > 1_500_000 {
        return (vec![], 0);
    }
    let doc = Html::parse_fragment(raw);
    let root = if page {
        doc.select(
            &Selector::parse("[data-testid=content], [class$=_articleBody], article").unwrap(),
        )
        .next()
    } else {
        Some(doc.root_element())
    };
    let mut words = 0;
    let nodes = root
        .map(|root| children(root, base, 0, &mut words))
        .unwrap_or_default();
    (nodes, words)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_reader_content_survives() {
        let base = Url::parse("https://stripe.dev/blog/first").unwrap();
        let (nodes, words) = content(
            r#"<nav>Unrelated</nav><div data-testid="content"><p onclick="x()">Hello <a href="/docs">world</a><script>alert()</script><img src="https://tracker.test/pixel"><img src="/image.png"><a href="javascript:bad()">safe</a></p><pre><code class="language-rust">let x = 3;</code></pre></div>"#,
            &base,
            true,
        );
        let data = json!(nodes).to_string();
        assert!(
            words >= 6
                && data.contains("https://stripe.dev/docs")
                && data.contains("image.png")
                && data.contains("rust")
        );
        for bad in ["tracker", "javascript", "onclick", "alert", "Unrelated"] {
            assert!(!data.contains(bad))
        }
        assert!(article_url(&base, "//example.com/blog/post").is_none());
    }
}
