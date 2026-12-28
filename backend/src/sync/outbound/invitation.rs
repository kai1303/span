use super::{Failure, Preview, Provider, Publish};
use crate::{
    assessments,
    model::{Outcome, Problem},
};

// Keep the bearer link only in the authorizing task. The outbox persists a fingerprint.
pub(super) struct Mail {
    preview: Preview,
    token: String,
    quarter: String,
}
impl Mail {
    pub fn confirmed(request: &Publish) -> Outcome<Self> {
        let invalid = || Problem::invalid("Check the hosted self-assessment link and recipient.");
        let preview = &request.preview;
        let quarter = preview
            .title
            .strip_prefix("Span self-assessment · ")
            .filter(|q| assessments::valid_quarter(q))
            .ok_or_else(invalid)?;
        let body = preview.description.as_deref().ok_or_else(invalid)?;
        let link = body
            .strip_prefix("Please complete your skills assessment in Span.\n\n")
            .and_then(|v| {
                v.strip_suffix(
                    "\n\nNo sign-in is required. Please keep this one-time link private.",
                )
            })
            .ok_or_else(invalid)?;
        let token = assessments::invitation_token(link).ok_or_else(invalid)?;
        if request.provider != Provider::Gmail
            || !request.target.starts_with("send:")
            || preview.start.is_some()
            || preview.end.is_some()
        {
            return Err(invalid());
        }
        Ok(Self {
            preview: preview.clone(),
            token: token.into(),
            quarter: quarter.into(),
        })
    }
    pub async fn verify(&self, id: &str) -> Result<Preview, Failure> {
        if !matches!(
            assessments::pending(id, &self.quarter, &self.token).await,
            Ok(true)
        ) {
            return Err(Failure::Rejected(
                "This invitation is closed or unavailable. Check its status before sending.",
            ));
        }
        Ok(self.preview.clone())
    }
}
