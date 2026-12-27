use super::{field, Outcome, Problem, Value};
use url::Url;

pub fn check(row: &Value) -> Outcome<()> {
    let start = field(row, "start");
    let target = field(row, "target");
    if !start.is_empty() && !target.is_empty() && target < start {
        return Err(Problem::invalid(
            "Target must be on or after the start date.",
        ));
    }
    if field(row, "focusDate").is_empty() != field(row, "focusTime").is_empty() {
        return Err(Problem::invalid("Focus time needs both a date and a time."));
    }
    let health = field(row, "health");
    let problem = match field(row, "kind") {
        "link"
            if !Url::parse(field(row, "body"))
                .is_ok_and(|u| matches!(u.scheme(), "http" | "https")) =>
        {
            "Enter a full http or https URL."
        }
        "meeting" if start.is_empty() || row["time"].is_null() || row["minutes"].is_null() => {
            "Set a date, time and duration."
        }
        "decision"
            if row["status"] == "Completed"
                && field(row, "rationale").trim().is_empty()
                && field(row, "body").trim().is_empty() =>
        {
            "Record the outcome in the notes or decision rationale."
        }
        "project" if !matches!(health, "" | "On track" | "At risk" | "Off track") => {
            "Choose a project health level."
        }
        "risk" if !matches!(health, "" | "Low" | "Medium" | "High" | "Critical") => {
            "Choose a risk severity."
        }
        "risk" if !matches!(field(row, "category"), "" | "Risk" | "Dependency") => {
            "Choose Risk or Dependency."
        }
        "metric" if row["value"].is_null() => "Enter a numeric metric reading.",
        "pulse" if start.is_empty() => "Enter a check-in date.",
        "pulse"
            if !row["value"]
                .as_f64()
                .is_some_and(|n| n.fract() == 0. && (1.0..=5.).contains(&n)) =>
        {
            "Choose a rating between 1 and 5."
        }
        "objective" | "strategy" | "budget" => return strategy(row),
        _ => return Ok(()),
    };
    Err(Problem::invalid(problem))
}

fn strategy(row: &Value) -> Outcome<()> {
    let baseline = row["baseline"].as_f64();
    let value = row["value"].as_f64();
    let goal = row["goal"].as_f64();
    match field(row, "kind") {
        "objective" => {
            if value.is_none() || goal.is_none() {
                return Err(Problem::invalid(
                    "Provide a baseline, current measurement and goal.",
                ));
            }
            if goal == Some(baseline.unwrap_or(0.)) {
                return Err(Problem::invalid(
                    "Choose a target different from the baseline.",
                ));
            }
            return Ok(());
        }
        "strategy" => {
            let actual = row["actualCost"].is_number();
            if actual != row["actualBenefit"].is_number() {
                return Err(Problem::invalid(
                    "Provide both actual cost and realized benefit.",
                ));
            }
            if !actual && baseline.is_none() && value.is_none() {
                return Ok(());
            }
            if baseline.unwrap_or(0.) <= 0. || value.unwrap_or(-1.) < 0. {
                return Err(Problem::invalid("Enter a positive cost and a non-negative expected benefit, or leave both blank."));
            }
        }
        _ => {
            let amounts = [value.unwrap_or(-1.), goal.unwrap_or(-1.)];
            if amounts.iter().any(|n| *n < 0.) {
                return Err(Problem::invalid(
                    "Actual and approved amounts must be non-negative.",
                ));
            }
            if row["category"] == "Headcount" {
                if amounts.iter().any(|n| n.fract() != 0.) {
                    return Err(Problem::invalid("Headcount must use whole seats."));
                }
                return Ok(());
            }
        }
    }
    let unit = field(row, "unit");
    if !unit.is_empty() && (unit.len() != 3 || !unit.bytes().all(|b| b.is_ascii_alphabetic())) {
        return Err(Problem::invalid(
            "Enter a three-letter currency code such as USD.",
        ));
    }
    Ok(())
}
