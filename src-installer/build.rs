fn main() {
    println!("cargo:rerun-if-changed=payload/replay.exe.gz");
    println!("cargo:rerun-if-changed=payload/manifest.json");
    tauri_build::build();
}
