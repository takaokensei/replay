fn main() {
    println!("cargo:rerun-if-changed=payload/replay.exe.gz");
    println!("cargo:rerun-if-changed=payload/manifest.json");
    println!("cargo:rerun-if-changed=../dist-installer");
    tauri_build::build();
}
