use globset::{GlobBuilder, GlobSet, GlobSetBuilder};

pub(super) struct Owners {
    rules: GlobSet,
    names: Vec<Vec<String>>,
    pub partial: bool,
}

impl Owners {
    pub fn parse(text: &str) -> super::Result<Self> {
        let mut set = GlobSetBuilder::new();
        let mut names = vec![];
        let mut partial = false;
        for line in text.lines() {
            let mut fields = line.split('#').next().unwrap().split_whitespace();
            let Some(pattern) = fields.next() else {
                continue;
            };
            if names.len() >= 2048
                || pattern.len() > 512
                || pattern.starts_with('!')
                || pattern.contains(['[', ']', '{', '}', '\\'])
            {
                partial = true;
                continue;
            }
            let mut glob = pattern.trim_start_matches('/').to_owned();
            if !pattern.trim_end_matches('/').contains('/') {
                glob = format!("**/{glob}")
            }
            if pattern.ends_with('/') {
                glob.push_str("**")
            }
            let Ok(rule) = GlobBuilder::new(&glob).literal_separator(true).build() else {
                partial = true;
                continue;
            };
            let mut owners = vec![];
            for name in fields {
                if name.starts_with('@')
                    && name.len() <= 100
                    && name[1..]
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"-_/.".contains(&b))
                    && owners.len() < 12
                {
                    owners.push(name.to_owned());
                } else {
                    partial = true
                }
            }
            set.add(rule);
            names.push(owners);
        }
        Ok(Self {
            rules: set.build().map_err(|_| "Cannot parse CODEOWNERS.")?,
            names,
            partial,
        })
    }

    pub fn for_file(&self, path: &str) -> Vec<String> {
        self.rules
            .matches(path)
            .last()
            .map(|i| self.names[*i].clone())
            .unwrap_or_default()
    }
}
