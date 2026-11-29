//! What you make of a change and whose turn it is, as the web app's (apps/local/app/lib/turns.ts, apps/local/app/ui/Verdict.tsx): changes
//! requested while a must-fix is open, approved when you say so at its revision; yours when it changed or the agent answered since you
//! looked, the agent's while a must-fix is open. A revision is a branch's head commits, or a hash of what a worktree changed.

use crate::types::{Note, Review, Seen, Target, Verdict};

/// The revision a change is at: a branch's or a commit's head commits, or a hash of what a worktree changed (turns.ts#revOf).
pub fn rev_of(r: &Review) -> String {
    match r.target {
        Target::Worktree { .. } => format!("w:{}", r.files_hash),
        _ => r.repos.iter().map(|x| x.head.as_str()).collect::<Vec<_>>().join(","),
    }
}

/// Whose move a change waits on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Whose {
    Yours,
    Agent,
    Done,
}

impl Whose {
    pub fn words(self) -> &'static str {
        match self {
            Whose::Yours => "Your turn",
            Whose::Agent => "Agent's turn",
            Whose::Done => "Done",
        }
    }
}

/// A change's state, whose turn it is, and why (turns.ts#turnOf).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Turn {
    /// "approved" or "changes"
    pub state: Option<&'static str>,
    pub turn: Whose,
    pub why: String,
}

/// Milliseconds since the epoch of an ISO 8601 time, as Date.parse reads one: a date, a time to the second or its fraction, a zone.
pub fn millis(iso: &str) -> Option<f64> {
    let (date, time) = iso.split_once('T')?;
    let mut d = date.split('-').map(|x| x.parse::<i64>().ok());
    let (y, m, day) = (d.next()??, d.next()??, d.next()??);
    let (clock, zone) = match time.find(['Z', '+', '-']) {
        Some(i) => time.split_at(i),
        None => (time, ""),
    };
    let mut c = clock.split(':');
    let (h, mi) = (c.next()?.parse::<f64>().ok()?, c.next()?.parse::<f64>().ok()?);
    let s = c.next().map_or(Some(0.), |x| x.parse::<f64>().ok())?;
    let off = match zone.as_bytes().first() {
        Some(b'+' | b'-') => {
            let (zh, zm) = zone[1..].split_once(':')?;
            let o = zh.parse::<f64>().ok()? * 3600. + zm.parse::<f64>().ok()? * 60.;
            if zone.starts_with('+') { o } else { -o }
        }
        _ => 0.,
    };
    let (y2, m2) = if m <= 2 { (y - 1, m + 12) } else { (y, m) };
    let days = 365 * y2 + y2.div_euclid(4) - y2.div_euclid(100) + y2.div_euclid(400) + (153 * (m2 - 3) + 2) / 5 + day - 719_469;
    Some(((days as f64 * 86_400. + h * 3600. + mi * 60. + s - off) * 1000.).round())
}

fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

pub fn turn_of(rev: &str, notes: &[&Note], seen: Option<&Seen>, verdict: Option<&Verdict>) -> Turn {
    let must = notes
        .iter()
        .filter(|n| n.kind.as_deref() == Some("must-fix") && n.resolved.is_none())
        .count();
    let state = if must > 0 || verdict.is_some_and(|v| v.kind == "changes") {
        Some("changes")
    } else if verdict.is_some_and(|v| v.kind == "approved" && v.rev == rev) {
        Some("approved")
    } else {
        None
    };
    let out = |turn, why: String| Turn { state, turn, why };
    let Some(seen) = seen else {
        return out(Whose::Yours, "not reviewed yet".into());
    };
    if seen.rev != rev {
        return out(Whose::Yours, "new changes since you looked".into());
    }
    let at = millis(&seen.at);
    let answers = notes
        .iter()
        .filter(|n| n.resolved.as_deref().and_then(millis).zip(at).is_some_and(|(r, s)| r > s))
        .count();
    if answers > 0 {
        return out(Whose::Yours, format!("{} since you looked", plural(answers, "answer", "answers")));
    }
    if must > 0 {
        return out(Whose::Agent, format!("{} open", plural(must, "must-fix", "must-fixes")));
    }
    match state {
        Some("changes") => out(Whose::Agent, "changes requested".into()),
        Some("approved") => out(Whose::Done, "approved".into()),
        _ => out(Whose::Yours, "waiting on your review".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::Anchor;

    fn note(id: &str, kind: Option<&str>, resolved: Option<&str>) -> Note {
        Note {
            id: id.into(),
            session: "s1".into(),
            entry: Some("branch:wt/x".into()),
            at: Anchor::default(),
            refs: None,
            text: id.into(),
            created: "2026-11-28T10:00:00.000Z".into(),
            resolved: resolved.map(Into::into),
            reply: None,
            kind: kind.map(Into::into),
            suggest: None,
        }
    }
    fn t(h: u32) -> String {
        format!("2026-11-28T{h:02}:00:00.000Z")
    }
    fn seen(rev: &str, h: u32) -> Seen {
        Seen { rev: rev.into(), at: t(h) }
    }

    #[test]
    fn a_revision_is_a_branchs_heads_or_a_hash_of_a_worktrees_files() {
        let f: serde_json::Value = serde_json::from_str(include_str!("../fixtures.json")).unwrap();
        let mut r: Review = serde_json::from_str(&serde_json::to_string(&f["review"]).unwrap()).unwrap();
        assert_eq!(rev_of(&r), f["rev"][0].as_str().unwrap());
        // A worktree's, from the files' text as the server wrote it
        let text = format!(
            r#"{{"target":{{"kind":"worktree","path":"/w"}},"files":{}}}"#,
            f["rev"][2].as_str().unwrap()
        );
        r = serde_json::from_str(&text).unwrap();
        assert_eq!(rev_of(&r), f["rev"][1].as_str().unwrap());
        let other: Review = serde_json::from_str(&text.replace("\"+z\"", "\"+y\"")).unwrap();
        assert_ne!(rev_of(&other), rev_of(&r));
    }

    #[test]
    fn whose_turn_as_the_web_app_says() {
        let w = |turn, why: &str, state| Turn {
            state,
            turn,
            why: why.into(),
        };
        assert_eq!(turn_of("r1", &[], None, None), w(Whose::Yours, "not reviewed yet", None));
        let notes = [
            note("n1", Some("must-fix"), None),
            note("n2", Some("must-fix"), None),
            note("n3", Some("question"), None),
        ];
        let refs: Vec<&Note> = notes.iter().collect();
        assert_eq!(
            turn_of("r1", &refs, Some(&seen("r1", 11)), None),
            w(Whose::Agent, "2 must-fixes open", Some("changes"))
        );
        assert_eq!(
            turn_of("r2", &refs, Some(&seen("r1", 11)), None),
            w(Whose::Yours, "new changes since you looked", Some("changes"))
        );
        let answered = [note("n1", Some("must-fix"), Some(&t(12))), notes[1].clone()];
        let refs: Vec<&Note> = answered.iter().collect();
        assert_eq!(
            turn_of("r1", &refs, Some(&seen("r1", 11)), None),
            w(Whose::Yours, "1 answer since you looked", Some("changes"))
        );
        let v = Verdict {
            kind: "approved".into(),
            rev: "r1".into(),
            at: t(11),
        };
        assert_eq!(
            turn_of("r1", &[], Some(&seen("r1", 11)), Some(&v)),
            w(Whose::Done, "approved", Some("approved"))
        );
        assert_eq!(
            turn_of("r2", &[], Some(&seen("r1", 11)), Some(&v)),
            w(Whose::Yours, "new changes since you looked", None)
        );
        let must = note("n1", Some("must-fix"), None);
        assert_eq!(turn_of("r1", &[&must], Some(&seen("r1", 11)), Some(&v)).state, Some("changes"));
        let asked = Verdict {
            kind: "changes".into(),
            rev: "r1".into(),
            at: t(11),
        };
        assert_eq!(
            turn_of("r1", &[], Some(&seen("r1", 11)), Some(&asked)),
            w(Whose::Agent, "changes requested", Some("changes"))
        );
        assert_eq!(
            turn_of("r1", &[], Some(&seen("r1", 11)), None),
            w(Whose::Yours, "waiting on your review", None)
        );
    }

    #[test]
    fn reads_times_as_date_parse_does() {
        assert_eq!(millis("1970-01-01T00:00:00.000Z"), Some(0.));
        assert_eq!(millis("2026-11-28T10:00:00Z"), Some(1_795_860_000_000.));
        assert_eq!(millis("2026-11-28T11:00:00+01:00"), millis("2026-11-28T10:00:00.000Z"));
        assert_eq!(millis("nope"), None);
    }
}

// Drawn (Verdict.tsx)

use crate::store::Workspace;
use crate::theme::{self, SM, Theme, u};
use crate::ui::icon;
use gpui::{
    AnimationExt, App, Context, ElementId, Entity, FontWeight, IntoElement, ParentElement, SpringAnimation, StatefulInteractiveElement,
    Styled, div, prelude::FluentBuilder,
};

/// A change's state and whose turn it is now (Verdict.tsx#turnIn).
pub fn turn_in(w: &Workspace, entry: &str, r: &Review) -> Turn {
    let notes: Vec<&Note> = w.notes.iter().filter(|n| n.entry.as_deref() == Some(entry)).collect();
    let mine = w.reviewed.get(entry);
    turn_of(
        &rev_of(r),
        &notes,
        mine.and_then(|m| m.seen.as_ref()),
        mine.and_then(|m| m.verdict.as_ref()),
    )
}

/// Says a change is approved at its revision, or takes it back; or asks for changes, a must-fix to write in the session
/// (Verdict.tsx#judge).
pub fn judge(ws: &Entity<Workspace>, entry: &str, r: &Review, kind: Option<&str>, cx: &mut App) {
    let rev = rev_of(r);
    let entry = entry.to_string();
    let kind = kind.map(str::to_string);
    ws.update(cx, |w, cx: &mut Context<Workspace>| {
        w.change_review(
            crate::types::ReviewChange {
                entry,
                verdict: Some(kind.as_ref().map(|k| Verdict {
                    kind: k.clone(),
                    rev,
                    at: crate::store::now_iso(),
                })),
                ..Default::default()
            },
            cx,
        );
        if kind.as_deref() == Some("changes") {
            w.note_kind = Some("must-fix".into());
            w.session_open = true;
        }
        w.toast(
            match kind.as_deref() {
                Some("approved") => "Approved: nothing waits on the agent (r a to take it back)",
                Some("changes") => "Changes requested: write each must-fix in the session",
                _ => "Verdict taken back",
            },
            cx,
        );
    });
}

/// A dot the size of its box, in the text's colour.
const DOT: &[u8] = br#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="currentColor"/></svg>"#;

/// A change's state and turn as a pill, colored by its state: changes requested red, approved green, else by whose turn it is, yours
/// blue and the agent's amber. It says the state, then whose turn and why; small, whose turn alone. It pops as it changes
/// (Verdict.tsx#TurnPill).
pub fn turn_pill(id: &str, t: &Turn, small: bool, th: &Theme) -> impl IntoElement {
    let state = match t.state {
        Some("approved") => Some("Approved"),
        Some("changes") => Some("Changes requested"),
        _ => None,
    };
    let turn = if t.state == Some("approved") { "Approved" } else { t.turn.words() };
    let (bg, fg) = match (t.state, t.turn) {
        (Some("approved"), _) | (_, Whose::Done) => (th.green_soft, th.green),
        (Some("changes"), _) => (th.red_soft, th.red),
        (_, Whose::Agent) => (th.amber_soft, th.amber),
        _ => (th.accent_soft, th.accent),
    };
    let why = if t.state == Some("approved") || small {
        None
    } else if state.is_some() {
        Some(format!("{}: {}", t.turn.words().to_lowercase(), t.why))
    } else {
        Some(t.why.clone())
    };
    let tip: gpui::SharedString = format!(
        "{}{}: {}",
        state.map(|s| format!("{s}. ")).unwrap_or_default(),
        t.turn.words(),
        t.why
    )
    .into();
    let beat = t.turn == Whose::Yours && t.state != Some("approved");
    let key = format!("{id}·turn·{:?}{:?}", t.state, t.turn);
    let dot = div().size(u(8.)).flex_none().rounded_full().bg(fg);
    let fg2 = th.fg2;
    gpui::InteractiveElement::id(
        div()
            .flex()
            .flex_none()
            .items_center()
            .gap(u(8.))
            .h(u(if small { 22. } else { 24. }))
            .px(u(if small { 8. } else { 12. }))
            .rounded_full()
            .bg(bg)
            .text_color(fg)
            .text_size(u(SM))
            .font_weight(FontWeight::MEDIUM)
            .whitespace_nowrap(),
        ElementId::Name(key.clone().into()),
    )
    .tooltip(move |_, cx| crate::ui::tooltip(tip.clone(), cx))
    .map(|e| {
        if t.state == Some("approved") {
            e.child(icon("check", 11., fg))
        } else if beat {
            // Your turn beats, slowly: moved by the GPU as it presents, so the page isn't drawn again for it
            let pose = |s: f32| gpui::Transformation::scale(gpui::size(s, s)).with_alpha(s);
            e.child(
                gpui::svg()
                    .data(DOT)
                    .size(u(8.))
                    .flex_none()
                    .text_color(fg)
                    .with_timed_transformation(
                        gpui::TimedTransformation::new(std::time::Duration::from_millis(1800))
                            .from(pose(1.))
                            .to(pose(0.55))
                            .alternate()
                            .with_easing(gpui::Easing::EaseInOut)
                            .with_max_fps(30.),
                    ),
            )
        } else {
            e.child(dot)
        }
    })
    .child(if small {
        turn.to_string()
    } else {
        state.unwrap_or(turn).to_string()
    })
    .when_some(why, |e, w| e.child(div().text_color(fg2).font_weight(FontWeight::NORMAL).child(w)))
    .with_spring(
        ElementId::Name(format!("{key}·pop").into()),
        SpringAnimation::new(theme::SPRING).to(true).from(false),
        |el, p| el.opacity(p.0.clamp(0., 1.)),
    )
}
