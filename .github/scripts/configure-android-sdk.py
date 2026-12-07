#!/usr/bin/env python3

import sys
from pathlib import Path


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Usage: configure-android-sdk.py <app/build.gradle.kts>")

    gradle_path = Path(sys.argv[1])
    contents = gradle_path.read_text(encoding="utf-8")
    expected = ("compileSdk = 37", "targetSdk = 37")
    for setting in expected:
        if contents.count(setting) != 1:
            raise SystemExit(
                f"Expected exactly one {setting!r} in {gradle_path}; "
                "the Tauri Android template may have changed."
            )

    for setting in expected:
        contents = contents.replace(setting, setting[:-2] + "36")

    gradle_path.write_text(contents, encoding="utf-8")


if __name__ == "__main__":
    main()
