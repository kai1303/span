// Resolve on each call, before forming the page cache key. The API's local
// calendar matches the desktop app even on weeks with daylight saving changes.
use chrono::{Datelike, Duration, Local, Months, NaiveDate, TimeZone};

fn interval(input: &str, today: NaiveDate, window: bool) -> Option<(NaiveDate, NaiveDate)> {
    let key = input.to_lowercase().replace(' ', "-");
    let day = Duration::days(1);
    let start = match key.as_str() {
        "today" => today,
        "yesterday" => today - day,
        "tomorrow" => today + day,
        "this-week" | "last-week" => {
            let monday = today - Duration::days(today.weekday().num_days_from_monday().into());
            let first = if key == "last-week" {
                monday - Duration::weeks(1)
            } else {
                monday
            };
            return Some((first, first + Duration::weeks(1)));
        }
        "this-month" | "last-month" => {
            let first = today.with_day(1)?;
            let first = if key == "last-month" {
                first - Months::new(1)
            } else {
                first
            };
            return Some((first, first + Months::new(1)));
        }
        _ if key.len() == 10 && key.as_bytes()[4] == b'-' && key.as_bytes()[7] == b'-' => {
            let date = NaiveDate::parse_from_str(&key, "%Y-%m-%d").ok()?;
            if date.to_string() != key {
                return None;
            }
            date
        }
        _ => {
            let raw = if window {
                key.strip_prefix("last-")
            } else {
                key.strip_prefix('-')
            }
            .unwrap_or(&key);
            let (number, unit) = raw.split_at(raw.find(|c: char| !c.is_ascii_digit())?);
            if number.len() > 4 || number.starts_with('0') {
                return None;
            }
            let n = number.parse::<i64>().ok()?;
            let duration = match (
                window,
                unit.strip_prefix('-').filter(|_| window).unwrap_or(unit),
            ) {
                (_, "d") | (true, "day" | "days") => Duration::days(n),
                (_, "w") | (true, "week" | "weeks") => Duration::weeks(n),
                _ => return None,
            };
            let end = if window { today + day } else { today };
            return Some((end - duration, end));
        }
    };
    Some((start, start + day))
}

pub fn range(value: &str, today: NaiveDate, window: bool) -> super::Result<(i64, i64)> {
    let (a, b) = interval(value, today, window).ok_or(
        "Use a calendar date, today, yesterday, this-week, last-month or a period such as 7d.",
    )?;
    let midnight = |d: NaiveDate| {
        Local
            .from_local_datetime(&d.and_hms_opt(0, 0, 0).unwrap())
            .earliest()
            .map(|t| t.timestamp_millis())
            .ok_or("Invalid local date.")
    };
    Ok((midnight(a)?, midnight(b)?))
}

#[test]
fn calendar_windows_and_exclusive_boundaries() {
    let day = |s: &str| s.parse::<NaiveDate>().unwrap();
    let today = day("2024-03-03");
    for (raw, start, end) in [
        ("last 7 days", "2024-02-26", "2024-03-04"),
        ("1w", "2024-02-26", "2024-03-04"),
        ("this-week", "2024-02-26", "2024-03-04"),
        ("last-month", "2024-02-01", "2024-03-01"),
        ("2024-02-29", "2024-02-29", "2024-03-01"),
    ] {
        assert_eq!(interval(raw, today, true), Some((day(start), day(end))));
    }
    assert_eq!(interval("7d", today, false).unwrap().0, day("2024-02-25"));
    for invalid in ["0d", "10000w", "2023-02-29", "-1d", "last-weekday"] {
        assert!(interval(invalid, today, true).is_none())
    }
}
