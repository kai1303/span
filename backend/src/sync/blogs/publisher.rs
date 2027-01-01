use super::{extract, Post};
use chrono::{DateTime, NaiveDate};
use reqwest::{redirect::Policy, Client};
use scraper::{Html, Selector};
use std::{collections::HashSet, time::Duration};
use url::Url;

pub const SOURCES: [(&str, &str); 5] = [
    ("Netflix", "https://netflixtechblog.com/feed"),
    ("Uber", "https://www.uber.com/us/en/blog/engineering/"),
    ("Meta", "https://engineering.fb.com/feed/"),
    ("Airbnb", "https://airbnb.tech/feed/"),
    ("Stripe", "https://stripe.dev/blog/feed"),
];
pub type Batch = Vec<(Post, String)>;

async fn get(client: &Client, url: &Url) -> Option<String> {
    let mut response = client
        .get(url.clone())
        .header(
            "Accept",
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        )
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let mut bytes = vec![];
    while let Some(chunk) = response.chunk().await.ok()? {
        if bytes.len() + chunk.len() > 6_000_000 {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes).ok()
}

fn post(source: &str, url: &Url, title: &str, date: i64, raw: &str, full: bool) -> (Post, String) {
    let (nodes, words) = extract::content(raw, url, source == "Uber");
    let body = serde_json::to_string(&nodes).unwrap_or_default();
    let readable = words > 0 && body.len() < 700_000;
    (
        Post {
            url: url.to_string(),
            title: title.trim().to_string(),
            source: source.into(),
            published: date,
            minutes: if readable { words.div_ceil(220) } else { 0 },
            excerpt: !full || !readable,
            saved: false,
            preview: Some(super::preview::extract(&nodes)),
        },
        if readable { body } else { "[]".into() },
    )
}

fn feed(source: &str, base: &Url, xml: &str, topics: Option<&HashSet<String>>) -> Batch {
    let Ok(doc) = roxmltree::Document::parse(xml) else {
        return vec![];
    };
    let mut seen = HashSet::new();
    doc.descendants()
        .filter(|n| n.has_tag_name("item"))
        .filter_map(|item| {
            let field = |name: &str| {
                item.children()
                    .find(|n| n.tag_name().name() == name)?
                    .text()
            };
            let url = extract::article_url(base, field("link")?)?;
            let title = field("title")?.trim();
            if title.is_empty()
                || topics.is_some_and(|set| !set.contains(url.path()))
                || !seen.insert(url.clone())
            {
                return None;
            }
            let date = DateTime::parse_from_rfc2822(field("pubDate")?)
                .ok()?
                .timestamp_millis();
            let full = field("encoded").filter(|v| !v.is_empty());
            Some(post(
                source,
                &url,
                title,
                date,
                full.or_else(|| field("description")).unwrap_or(""),
                full.is_some(),
            ))
        })
        .take(15)
        .collect()
}

fn uber_index(base: &Url, index: &str) -> Vec<(Url, String, i64)> {
    let html = Html::parse_document(index);
    let card = Selector::parse("[data-testid=newsroom-article-feed-card]").unwrap();
    let title = Selector::parse("a[href]:not([aria-hidden=true])").unwrap();
    html.select(&card)
        .filter_map(|row| {
            let anchor = row
                .select(&title)
                .find(|a| a.text().any(|t| !t.trim().is_empty()))?;
            let url = extract::article_url(base, anchor.attr("href")?)?;
            let slug = url
                .path()
                .strip_prefix("/us/en/blog/")?
                .trim_end_matches('/');
            if slug.is_empty() || !slug.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
                return None;
            }
            let date = row
                .text()
                .find_map(|s| NaiveDate::parse_from_str(s.trim(), "%B %e, %Y").ok())?;
            Some((
                url,
                anchor.text().collect(),
                date.and_hms_opt(0, 0, 0)?.and_utc().timestamp_millis(),
            ))
        })
        .take(12)
        .collect()
}

pub async fn download(source: &str, address: &str, known: &HashSet<String>) -> Option<Batch> {
    let client = Client::builder()
        .user_agent("Span/1.0 (personal feed reader)")
        .redirect(Policy::none())
        .timeout(Duration::from_secs(12))
        .build()
        .ok()?;
    let base = Url::parse(address).ok()?;
    let raw = get(&client, &base).await?;
    let posts = match source {
        "Uber" => {
            let entries = uber_index(&base, &raw);
            if entries.is_empty() {
                return None;
            }
            let mut batch = vec![];
            for (url, title, date) in entries {
                if known.contains(url.as_str()) {
                    continue;
                }
                let article = get(&client, &url).await.unwrap_or_default();
                batch.push(post(source, &url, &title, date, &article, true));
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
            return Some(batch);
        }
        "Stripe" => {
            let index = get(&client, &base.join("/blog/topic/engineering").ok()?).await?;
            let topics = Html::parse_document(&index)
                .select(&Selector::parse("a[href]").unwrap())
                .filter_map(|a| Some(base.join(a.attr("href")?).ok()?.path().to_owned()))
                .collect();
            let mut rows = feed(source, &base, &raw, Some(&topics));
            for (post, body) in &mut rows {
                if !post.excerpt || known.contains(&post.url) {
                    continue;
                }
                let url = Url::parse(&post.url).ok()?;
                if !url.path().starts_with("/blog/") {
                    continue;
                }
                if let Some(page) = get(&client, &url).await {
                    let (nodes, words) = extract::content(&page, &url, true);
                    let data = serde_json::to_string(&nodes).unwrap_or_default();
                    if words > 0 && data.len() < 700_000 {
                        *body = data;
                        post.minutes = words.div_ceil(220);
                        post.preview = Some(super::preview::extract(&nodes));
                        post.excerpt = false;
                    }
                }
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
            rows
        }
        _ => feed(source, &base, &raw, None),
    };
    (!posts.is_empty()).then_some(posts)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rss_normalizes_links_and_retains_excerpt_fallback() {
        let raw = r#"<rss xmlns:content="urn:content"><channel><item><title>A &amp; B</title><link>/post?source=tracking</link><pubDate>Mon, 21 Dec 2026 18:20:37 GMT</pubDate><content:encoded><![CDATA[<p>Hello</p>]]></content:encoded></item><item><title>Again</title><link>/post</link></item><item><title>Preview</title><link>/short</link><pubDate>Mon, 21 Dec 2026 18:20:37 GMT</pubDate><description>Intro</description></item></channel></rss>"#;
        let batch = feed("Netflix", &Url::parse(SOURCES[0].1).unwrap(), raw, None);
        assert_eq!(batch.len(), 2);
        assert_eq!(batch[0].0.title, "A & B");
        assert!(!batch[0].0.excerpt && batch[1].0.excerpt);
        assert!(batch[0].1.contains("Hello"));
    }
    #[test]
    fn uber_limits_article_requests_to_its_blog() {
        let raw = r#"<div data-testid="newsroom-article-feed-card"><a href="/us/en/blog/post/">Article</a><div>December 1, 2026</div></div>"#;
        let base = Url::parse(SOURCES[1].1).unwrap();
        assert_eq!(uber_index(&base, raw).len(), 1);
        for path in [
            "https://example.org/us/en/blog/post/",
            "/us/en/help/",
            "/us/en/blog/test/more/",
        ] {
            assert!(uber_index(&base, &raw.replace("/us/en/blog/post/", path)).is_empty());
        }
    }
}
