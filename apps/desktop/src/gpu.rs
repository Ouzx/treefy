//! The GPU the app draws on. GPUI tries every adapter it finds on Linux (each Vulkan driver, and GL), which costs a launch about 300 ms
//! on a laptop with two GPUs; so before it starts, the app picks one, the integrated low-power GPU unless the settings or TREEFY_GPU say
//! otherwise (`integrated`, `discrete`, or a PCI id `vendor:device` in hex), and tells GPUI (ZED_DEVICE_ID), the Vulkan loader
//! (VK_LOADER_DRIVERS_SELECT) and GLVND (__EGL_VENDOR_LIBRARY_FILENAMES) to load that GPU's drivers alone. A variable already set is
//! left as it is. Elsewhere the OS picks, as GPUI asks it to.

/// A GPU: its PCI vendor and device ids, and whether the firmware booted on it (the integrated one, on a hybrid laptop).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Gpu {
    pub vendor: u16,
    pub device: u16,
    pub boot: bool,
}

impl Gpu {
    pub fn id(&self) -> String {
        format!("{:04x}:{:04x}", self.vendor, self.device)
    }
    fn integrated(&self) -> bool {
        self.vendor == 0x8086 || self.boot
    }
}

/// Picks among the GPUs by a preference: `integrated`, `discrete`, or `vendor:device`.
pub fn pick(gpus: &[Gpu], pref: &str) -> Option<Gpu> {
    let pref = pref.trim().to_lowercase();
    if let Some((v, d)) = pref.split_once(':') {
        let (v, d) = (
            u16::from_str_radix(v.trim_start_matches("0x"), 16).ok()?,
            u16::from_str_radix(d.trim_start_matches("0x"), 16).ok()?,
        );
        return gpus.iter().copied().find(|g| g.vendor == v && g.device == d);
    }
    match pref.as_str() {
        "discrete" => gpus.iter().copied().find(|g| !g.integrated()),
        _ if gpus.len() > 1 => gpus.iter().copied().find(Gpu::integrated),
        // One GPU: nothing to choose, and nothing to keep the loader from
        _ => None,
    }
}

#[cfg(target_os = "linux")]
fn gpus() -> Vec<Gpu> {
    let read = |p: std::path::PathBuf| {
        std::fs::read_to_string(p)
            .ok()
            .and_then(|s| u16::from_str_radix(s.trim().trim_start_matches("0x"), 16).ok())
    };
    let mut out = vec![];
    for e in std::fs::read_dir("/sys/class/drm").into_iter().flatten().flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if !name.starts_with("card") || name.contains('-') {
            continue;
        }
        let dev = e.path().join("device");
        // Display controllers only (class 0x03xxxx)
        if !std::fs::read_to_string(dev.join("class")).is_ok_and(|c| c.trim().starts_with("0x03")) {
            continue;
        }
        if let (Some(vendor), Some(device)) = (read(dev.join("vendor")), read(dev.join("device"))) {
            let boot = std::fs::read_to_string(dev.join("boot_vga")).is_ok_and(|b| b.trim() == "1");
            out.push(Gpu { vendor, device, boot });
        }
    }
    out
}

/// The GPUs this machine has, for the settings to pick from: none where the OS picks.
pub fn list() -> Vec<Gpu> {
    #[cfg(target_os = "linux")]
    return gpus();
    #[cfg(not(target_os = "linux"))]
    vec![]
}

/// Sets the environment that keeps GPUI to one GPU, and gives the one picked. Once a launch drew on it (`remembered`), GL's fallback
/// is left unloaded too, as Vulkan works there. Call first thing in main, before any thread starts.
pub fn prefer(pref: &str, remembered: Option<&str>) -> Option<Gpu> {
    #[cfg(target_os = "linux")]
    {
        let pref = std::env::var("TREEFY_GPU")
            .ok()
            .filter(|p| !p.is_empty())
            .unwrap_or_else(|| pref.to_string());
        let g = pick(&gpus(), &pref)?;
        let set = |k: &str, v: String| {
            if std::env::var_os(k).is_none() {
                // SAFETY: main calls this before the app starts any thread
                unsafe { std::env::set_var(k, v) };
            }
        };
        set("ZED_DEVICE_ID", format!("0x{:04x}", g.device));
        let icd = match g.vendor {
            0x8086 => Some("*intel*"),
            0x10de => Some("*nvidia*"),
            0x1002 => Some("*radeon*,*amd*"),
            _ => None,
        };
        if let Some(icd) = icd {
            set("VK_LOADER_DRIVERS_SELECT", icd.into());
        }
        let egl = if g.vendor == 0x10de { "10_nvidia.json" } else { "50_mesa.json" };
        let vendor = std::path::Path::new("/usr/share/glvnd/egl_vendor.d").join(egl);
        if remembered == Some(g.id().as_str()) {
            // No EGL vendor: GPUI's GL fallback, which loads a software renderer on a display another GPU drives, is skipped
            set("__EGL_VENDOR_LIBRARY_FILENAMES", "/dev/null/treefy-no-gl".into());
        } else if vendor.exists() {
            set("__EGL_VENDOR_LIBRARY_FILENAMES", vendor.to_string_lossy().into_owned());
        }
        Some(g)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (pref, remembered);
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefers_the_integrated_gpu_and_follows_an_explicit_one() {
        let intel = Gpu {
            vendor: 0x8086,
            device: 0xa788,
            boot: false,
        };
        let nvidia = Gpu {
            vendor: 0x10de,
            device: 0x2757,
            boot: false,
        };
        let both = [nvidia, intel];
        assert_eq!(pick(&both, "integrated"), Some(intel));
        assert_eq!(pick(&both, "discrete"), Some(nvidia));
        assert_eq!(pick(&both, "10de:2757"), Some(nvidia));
        assert_eq!(pick(&both, "1234:5678"), None);
        assert_eq!(pick(&[nvidia], "integrated"), None);
        assert_eq!(intel.id(), "8086:a788");
    }
}
