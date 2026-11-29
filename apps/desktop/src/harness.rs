//! GPUI's own test harness for the app: a window with no screen, input simulated, and the platform's real text system so text lays
//! out as it draws; the app's fonts, settings and keys as at launch.

use gpui::{TestAppContext, TestDispatcher};

/// An app as the window's views expect it: the theme's fonts and settings, the keys bound.
pub fn app() -> TestAppContext {
    let cx = TestAppContext::build_with_text_system(
        TestDispatcher::new(0),
        None,
        gpui_platform::current_platform(true).text_system(),
    );
    cx.update(|cx| {
        crate::theme::init(cx, crate::settings::Settings::default());
        crate::shell::bind_keys(cx);
        crate::input::bind_keys(cx);
        crate::views::review::bind_keys(cx);
        crate::views::wizard::bind_keys(cx);
        crate::views::files::bind_keys(cx);
    });
    cx
}
