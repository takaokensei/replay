#!/usr/bin/env python3

import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ANDROID_NS = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", ANDROID_NS)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Usage: configure-android-tv.py <AndroidManifest.xml>")

    manifest_path = Path(sys.argv[1])
    tree = ET.parse(manifest_path)
    root = tree.getroot()
    uses_feature = f"{{{ANDROID_NS}}}name"
    required = f"{{{ANDROID_NS}}}required"
    banner = f"{{{ANDROID_NS}}}banner"

    optional_features = [
        "android.software.leanback",
        "android.hardware.touchscreen",
        "android.hardware.gamepad",
    ]
    for feature_name in optional_features:
        feature_node = next(
            (
                feature
                for feature in root.findall("uses-feature")
                if feature.get(uses_feature) == feature_name
            ),
            None,
        )
        if feature_node is None:
            feature_node = ET.Element("uses-feature")
            root.insert(0, feature_node)
        feature_node.set(uses_feature, feature_name)
        feature_node.set(required, "false")

    application = root.find("application")
    if application is None:
        raise SystemExit("AndroidManifest.xml has no <application> element.")
    application.set(banner, "@drawable/tv_banner")

    leanback_category = f"{{{ANDROID_NS}}}name"
    has_leanback_launcher = False
    for intent_filter in application.findall("activity/intent-filter"):
        has_main_action = any(
            action.get(leanback_category) == "android.intent.action.MAIN"
            for action in intent_filter.findall("action")
        )
        if not has_main_action:
            continue
        if not any(
            category.get(leanback_category)
            == "android.intent.category.LEANBACK_LAUNCHER"
            for category in intent_filter.findall("category")
        ):
            ET.SubElement(intent_filter, "category").set(
                leanback_category, "android.intent.category.LEANBACK_LAUNCHER"
            )
        has_leanback_launcher = True

    if not has_leanback_launcher:
        raise SystemExit("AndroidManifest.xml has no MAIN launcher intent filter.")

    tree.write(manifest_path, encoding="utf-8", xml_declaration=True)

    banner_path = manifest_path.parent / "res" / "drawable" / "tv_banner.xml"
    banner_path.parent.mkdir(parents=True, exist_ok=True)
    banner_path.write_text(
        """<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:width="320dp" android:height="180dp">
        <shape android:shape="rectangle">
            <solid android:color="#18181A" />
        </shape>
    </item>
    <item
        android:width="320dp"
        android:height="180dp"
        android:gravity="center">
        <bitmap
            android:src="@mipmap/ic_launcher"
            android:gravity="center" />
    </item>
</layer-list>
""",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
