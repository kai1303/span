// Calendar-day validity comes from the cited statement, never from ingestion time.
use chrono::NaiveDate;
use regex::Regex;
use std::sync::LazyLock;

#[derive(Default, Clone, Copy, PartialEq, Eq)]
pub(super) struct Period {
    pub start: Option<NaiveDate>,
    pub end: Option<NaiveDate>, // exclusive
}

static DATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(effective(?: from)?|as of|starting|since|from|until|through|to)\s+(\d{4}-\d{2}-\d{2})\b").unwrap()
});

impl Period {
    pub fn read(quote: &str) -> Option<Self> {
        let mut period = Self::default();
        for cap in DATE.captures_iter(quote) {
            let day = NaiveDate::parse_from_str(&cap[2], "%Y-%m-%d").ok()?;
            let op = cap[1].to_ascii_lowercase();
            match op.as_str() {
                "to" if period.start.is_none() => return None,
                "until" | "through" | "to" => {
                    if period.end.is_some() {
                        return None;
                    }
                    period.end = Some(if op == "through" {
                        day.succ_opt()?
                    } else {
                        day
                    });
                }
                _ => {
                    if period.start.replace(day).is_some() {
                        return None;
                    }
                }
            }
        }
        if matches!((period.start, period.end), (Some(a), Some(b)) if a >= b) {
            return None;
        }
        Some(period)
    }

    pub fn status(&self, today: NaiveDate) -> &'static str {
        if self.start.is_some_and(|d| today < d) {
            "scheduled"
        } else if self.end.is_some_and(|d| today >= d) {
            "past"
        } else {
            "current"
        }
    }
}

// A clipped quote must not turn a dated fact into a perpetual one.
// Recover only an adjacent date clause from the same sentence.
pub(super) fn evidence(body: &str, quote: &str) -> Option<String> {
    let mut selected: Option<&str> = None;
    for (at, _) in body.match_indices(quote) {
        let prefix = body[..at]
            .rsplit(['.', '!', '?', ';', '\n'])
            .next()?
            .trim_start();
        let suffix = if quote.ends_with(['.', '!', '?', ';', '\n']) {
            ""
        } else {
            body[at + quote.len()..]
                .split(['.', '!', '?', ';', '\n'])
                .next()?
        };
        let dates_only = |part: &str| {
            DATE.is_match(part)
                && DATE
                    .replace_all(part, "")
                    .trim_matches([',', ' '])
                    .is_empty()
        };
        let left = if dates_only(prefix) { prefix.len() } else { 0 };
        let right = if dates_only(suffix) { suffix.len() } else { 0 };
        let candidate = body[at - left..at + quote.len() + right].trim();
        if selected.is_some_and(|s| s != candidate) {
            return None;
        }
        selected = Some(candidate);
    }
    selected.map(str::to_owned)
}
