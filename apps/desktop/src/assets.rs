//! What the app draws from its binary: the UI's icons (`icons/<name>.svg`, drawn in one colour by `svg()`), and Charmed Icons' file and
//! folder icons in the palette of each theme (`charmed/<light|dark>/<icon>.svg`, drawn in their colours by `img()`), picked for a path as
//! VS Code picks them (apps/local/app/lib/files.ts#iconFor). Charmed Icons 0.10.0, MIT, by Littensy: its notice is kept in assets.ts's
//! source, apps/local/app/lib/charmed.ts.

use gpui::{AssetSource, SharedString};
use serde::Deserialize;
use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use std::sync::OnceLock;

/// The UI's icons, each its SVG text, by name (assets/icons.json).
fn icons() -> &'static HashMap<String, String> {
    static I: OnceLock<HashMap<String, String>> = OnceLock::new();
    I.get_or_init(|| serde_json::from_str(include_str!("../assets/icons.json")).expect("assets/icons.json"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Pack {
    file: String,
    folder: String,
    file_names: BTreeMap<String, String>,
    file_extensions: BTreeMap<String, String>,
    folder_names: BTreeMap<String, String>,
    svgs: BTreeMap<String, String>,
    palettes: Palettes,
}

#[derive(Deserialize)]
struct Palettes {
    light: BTreeMap<String, String>,
    dark: BTreeMap<String, String>,
}

struct Charmed {
    pack: Pack,
    names: HashMap<String, String>,
    exts: HashMap<String, String>,
    folders: HashMap<String, String>,
}

fn charmed() -> &'static Charmed {
    static C: OnceLock<Charmed> = OnceLock::new();
    C.get_or_init(|| {
        let pack: Pack = serde_json::from_str(include_str!("../assets/charmed.json")).expect("assets/charmed.json");
        let lookup = |t: &BTreeMap<String, String>| {
            t.iter()
                .flat_map(|(icon, keys)| keys.split(' ').map(move |k| (k.to_string(), icon.clone())))
                .collect::<HashMap<_, _>>()
        };
        Charmed {
            names: lookup(&pack.file_names),
            exts: lookup(&pack.file_extensions),
            folders: lookup(&pack.folder_names),
            pack,
        }
    })
}

/// A path's icon name in Charmed Icons: by its name in any case, else a file by its longest extension (`d.ts` before `ts`), else the
/// generic one; a name or extension under its folder's first (`workflows/yml`); an open folder's ends in `_open`.
pub fn icon_for(path: &str, folder: bool, open: bool) -> String {
    let c = charmed();
    let lower = path.to_lowercase();
    let mut parts = lower.rsplit('/');
    let name = parts.next().unwrap_or("");
    let up = parts.next();
    let under = |t: &HashMap<String, String>, key: &str| up.and_then(|u| t.get(&format!("{u}/{key}"))).or_else(|| t.get(key)).cloned();
    if folder {
        return format!(
            "{}{}",
            under(&c.folders, name).unwrap_or_else(|| c.pack.folder.clone()),
            if open { "_open" } else { "" }
        );
    }
    let mut icon = under(&c.names, name);
    let mut i = name.find('.');
    while icon.is_none() {
        let Some(at) = i else { break };
        icon = under(&c.exts, &name[at + 1..]);
        i = name[at + 1..].find('.').map(|j| at + 1 + j);
    }
    icon.unwrap_or_else(|| c.pack.file.clone())
}

/// The resource `img()` draws a path's icon from, in a theme's palette.
pub fn file_icon(path: &str, folder: bool, open: bool, dark: bool) -> SharedString {
    format!(
        "charmed/{}/{}.svg",
        if dark { "dark" } else { "light" },
        icon_for(path, folder, open)
    )
    .into()
}

/// A UI icon's resource for `svg()`: `icon("branch")`.
pub fn icon(name: &str) -> SharedString {
    format!("icons/{name}.svg").into()
}

pub struct Assets;

impl AssetSource for Assets {
    fn load(&self, path: &str) -> gpui::Result<Option<Cow<'static, [u8]>>> {
        if let Some(name) = path.strip_prefix("icons/").and_then(|p| p.strip_suffix(".svg")) {
            return Ok(icons().get(name).map(|svg| Cow::Borrowed(svg.as_bytes())));
        }
        if let Some(rest) = path.strip_prefix("charmed/").and_then(|p| p.strip_suffix(".svg")) {
            let (theme, name) = rest.split_once('/').unwrap_or(("light", rest));
            let c = charmed();
            let Some(svg) = c.pack.svgs.get(name) else { return Ok(None) };
            let palette = if theme == "dark" {
                &c.pack.palettes.dark
            } else {
                &c.pack.palettes.light
            };
            // The pack's colours are CSS variables: each one's value in this theme
            let mut out = svg.replace("<svg ", "<svg xmlns=\"http://www.w3.org/2000/svg\" ");
            for (var, hex) in palette {
                out = out.replace(&format!("var(--{var})"), hex);
            }
            return Ok(Some(Cow::Owned(out.into_bytes())));
        }
        Ok(None)
    }

    fn list(&self, path: &str) -> gpui::Result<Vec<SharedString>> {
        Ok(icons()
            .keys()
            .map(|n| format!("icons/{n}.svg"))
            .filter(|p| p.starts_with(path))
            .map(Into::into)
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_an_icon_as_vs_code_does() {
        assert_eq!(icon_for("src/app.ts", false, false), "typescript");
        assert_eq!(icon_for("README.md", false, false), "readme");
        assert_eq!(icon_for("x/unknown.zzz", false, false), "_file");
        assert!(icon_for("src", true, true).ends_with("_open"));
    }

    #[test]
    fn serves_icons_and_file_icons_in_a_themes_colours() {
        assert!(Assets.load("icons/branch.svg").unwrap().is_some());
        let svg = String::from_utf8(Assets.load("charmed/dark/typescript.svg").unwrap().unwrap().into_owned()).unwrap();
        assert!(svg.contains('#') && !svg.contains("var(--"));
    }
}
