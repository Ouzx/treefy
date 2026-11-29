//! The PR body that carries the flows and the flags, as `treefy review --body` writes it and `treefy check` reads it (apps/cli/body.ts):
//! the flows under `## Flow`, each tree doc's tree diff and its changed sections; the flags, one a line, each answered after an arrow;
//! the heading `treefy files` writes under. Ported word for word, so the body copied here passes `treefy check` as the CLI's does.

use crate::types::Review;
use std::collections::BTreeMap;

/// Lines in a `diff` block, fenced with more backticks than any fence inside them, which could close it otherwise (body.ts#fenced).
pub fn fenced(lines: &[String]) -> Vec<String> {
    // /^. {0,3}(`+)/: a mark, up to three spaces, then a run of backticks
    let run = |l: &str| {
        let mut c = l.chars();
        if c.next().is_none() {
            return 0;
        }
        let rest = c.as_str();
        let spaces = rest.len() - rest.trim_start_matches(' ').len();
        if spaces > 3 {
            return 0;
        }
        rest[spaces..].chars().take_while(|&x| x == '`').count()
    };
    let ticks = "`".repeat(lines.iter().map(|l| run(l)).max().unwrap_or(0).max(2) + 1);
    let mut out = vec![format!("{ticks}diff")];
    out.extend(lines.iter().cloned());
    out.push(ticks);
    out
}

/// Text a PR body shows outside code: an @ split from its name by a comment, so a title or a label in a doc mentions no one on GitHub;
/// code spans stay as written (body.ts#quiet).
pub fn quiet(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(i) = rest.find(['`', '@']) {
        out.push_str(&rest[..i]);
        if rest[i..].starts_with('@') {
            out.push_str("@<!-- -->");
            rest = &rest[i + 1..];
        } else if let Some(j) = rest[i + 1..].find('`') {
            out.push_str(&rest[i..i + j + 2]);
            rest = &rest[i + j + 2..];
        } else {
            out.push('`');
            rest = &rest[i + 1..];
        }
    }
    out.push_str(rest);
    out
}

fn word(change: &str) -> &'static str {
    match change {
        "+" => "added",
        "-" => "removed",
        _ => "changed",
    }
}

/// Each tree doc a review shows, under a heading of `level`: its tree diff, then each section that changed (body.ts#flows).
fn flows(r: &Review, level: &str, q: &dyn Fn(&str) -> String) -> Vec<String> {
    let mut out = vec![];
    for d in &r.docs {
        out.push(format!(
            "{level} {} ({}{})",
            q(&format!("{}: {}", d.path, d.title)),
            d.status,
            d.from.as_ref().map(|f| format!(" from {}", q(f))).unwrap_or_default()
        ));
        out.push(String::new());
        out.push(d.tree.trim_end().to_string());
        out.push(String::new());
        for s in &d.sections {
            if let Some(c) = &s.change {
                let h = q(&s.heading);
                out.push(format!("#### {} ({})", if h.is_empty() { "(under the tree)" } else { &h }, word(c)));
                out.push(String::new());
                out.extend(fenced(&s.lines));
                out.push(String::new());
            }
        }
    }
    out
}

/// A PR body's parts: the flows under `## Flow` (none when the change touches no flow), the flags to answer, and the heading `treefy
/// files` writes under (body.ts#body).
pub fn body(r: &Review) -> String {
    let mut lines = vec![];
    if !r.docs.is_empty() {
        lines.extend(["## Flow".to_string(), String::new()]);
        lines.extend(flows(r, "###", &quiet));
    }
    lines.extend(["## Flags".to_string(), String::new()]);
    if r.flags.is_empty() {
        lines.push("None.".into());
    } else {
        lines.extend(r.flags.iter().map(|f| format!("- {}", quiet(&f.text))));
    }
    lines.push(String::new());
    lines.push("## Changed files".into());
    format!("{}\n", lines.join("\n"))
}

/// The flags a PR body leaves unanswered: each must be a line of it, `- <flag> → <answer>`, the flag written as the body writes it
/// (body.ts#unanswered).
pub fn unanswered<'a>(r: &'a Review, body: &str) -> Vec<&'a crate::types::Flag> {
    let lines: Vec<&str> = body.split('\n').collect();
    r.flags
        .iter()
        .filter(|f| {
            let pre = format!("- {} → ", quiet(&f.text));
            !lines.iter().any(|l| l.starts_with(&pre) && !l[pre.len()..].trim().is_empty())
        })
        .collect()
}

/// The body with your answers: each flag's line followed by its answer (Review.tsx#FlagsView).
pub fn answered(r: &Review, answers: &BTreeMap<String, String>) -> String {
    let by: BTreeMap<String, String> = r
        .flags
        .iter()
        .filter_map(|f| {
            answers
                .get(&f.text)
                .map(|a| (format!("- {}", quiet(&f.text)), a.trim().to_string()))
        })
        .filter(|(_, a)| !a.is_empty())
        .collect();
    body(r)
        .split('\n')
        .map(|l| match by.get(l) {
            Some(a) => format!("{l} → {a}"),
            None => l.to_string(),
        })
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> (serde_json::Value, Review) {
        let f: serde_json::Value = serde_json::from_str(include_str!("../fixtures.json")).unwrap();
        let r = serde_json::from_str(&serde_json::to_string(&f["review"]).unwrap()).unwrap();
        (f, r)
    }

    #[test]
    fn writes_the_body_as_the_cli_does() {
        let (f, r) = fixture();
        assert_eq!(body(&r), f["body"].as_str().unwrap());
        let open: Vec<String> = unanswered(&r, &body(&r)).iter().map(|x| x.text.clone()).collect();
        assert_eq!(serde_json::to_value(open).unwrap(), f["unanswered"][0]);
        let open: Vec<String> = unanswered(&r, f["answered"].as_str().unwrap())
            .iter()
            .map(|x| x.text.clone())
            .collect();
        assert_eq!(serde_json::to_value(open).unwrap(), f["unanswered"][1]);
        let a: BTreeMap<String, String> = [("src/loose.ts: 1 hunk no node explains".to_string(), " a fixture ".to_string())].into();
        assert_eq!(answered(&r, &a), f["answered"].as_str().unwrap());
    }

    #[test]
    fn quiets_mentions_outside_code_and_fences_longer_than_inside() {
        assert_eq!(quiet("ask @a, not `@b`; and ` @c"), "ask @<!-- -->a, not `@b`; and ` @<!-- -->c");
        assert_eq!(fenced(&["+```ts".into(), " x".into()]), ["````diff", "+```ts", " x", "````"]);
        assert_eq!(fenced(&[" x".into()]), ["```diff", " x", "```"]);
    }
}
