#[cfg(windows)]
pub fn scan_image(path: &str) -> Result<(), String> {
    use std::{process::Command, thread, time::Duration};

    let output = std::path::Path::new(path);
    if let Some(parent) = output.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let escaped_path = path.replace('\'', "''");
    let script = format!(
        "$ErrorActionPreference='Stop'; try {{ $wia=New-Object -ComObject WIA.CommonDialog; $image=$wia.ShowAcquireImage(1,1,0,'{{B96B3CAF-0728-11D3-9D7B-0000F81EF32E}}',$false,$true,$true); if ($null -eq $image) {{ exit 2 }}; $image.SaveFile('{}'); exit 0 }} catch {{ [Console]::Error.WriteLine($_.Exception.Message); exit 1 }}",
        escaped_path
    );
    let result = Command::new("powershell.exe")
        .args(["-NoProfile", "-STA", "-Command", &script])
        .output()
        .map_err(|error| format!("Could not start Windows Image Acquisition: {error}"))?;
    if !result.status.success() {
        let message = String::from_utf8_lossy(&result.stderr).trim().to_owned();
        return Err(if result.status.code() == Some(2) {
            "Scan cancelled".into()
        } else if message.is_empty() {
            "Scanner did not return an image. Check that a WIA-compatible scanner is connected."
                .into()
        } else {
            format!("Scanner error: {message}")
        });
    }
    for _ in 0..20 {
        if output.exists() {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(50));
    }
    Err("The scan completed without creating the selected PNG file".into())
}

#[cfg(not(windows))]
pub fn scan_image(_path: &str) -> Result<(), String> {
    Err("Scanning is currently available only on Windows".into())
}
