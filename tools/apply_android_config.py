#!/usr/bin/env python3
"""
Configures the generated Capacitor Android project (android/) with:
1. sensorLandscape orientation & VIBRATE permission in AndroidManifest.xml.
2. Proper Android Adaptive Launcher Icons (#110b22 background + safe-zone padded foreground)
   plus legacy mipmap PNGs and themed splash screen (no default blue Capacitor logo).
3. Fullscreen immersive mode + setMediaPlaybackRequiresUserGesture(false) in MainActivity.java
   so gameplay runs edge-to-edge and soundtrack plays smoothly on Android.
"""

import re
from pathlib import Path
from PIL import Image


ROOT = Path(__file__).resolve().parent.parent
ANDROID_DIR = ROOT / "android"
APP_MAIN_DIR = ANDROID_DIR / "app" / "src" / "main"
RES_DIR = APP_MAIN_DIR / "res"
MANIFEST_PATH = APP_MAIN_DIR / "AndroidManifest.xml"
ICON_SRC = ROOT / "assets" / "icon-512.png"

MIPMAP_SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

ADAPTIVE_FG_SIZES = {
    "mipmap-mdpi": 108,
    "mipmap-hdpi": 162,
    "mipmap-xhdpi": 216,
    "mipmap-xxhdpi": 324,
    "mipmap-xxxhdpi": 432,
}


def patch_manifest() -> None:
    if not MANIFEST_PATH.exists():
        raise FileNotFoundError(f"AndroidManifest.xml not found at {MANIFEST_PATH}")

    xml = MANIFEST_PATH.read_text(encoding="utf-8")

    if "android:screenOrientation=" not in xml:
        xml, count = re.subn(
            r'(<activity\b[^>]*android:name="\.MainActivity")',
            r'\1\n            android:screenOrientation="sensorLandscape"',
            xml,
            count=1,
        )
        if count != 1:
            raise RuntimeError("Failed to inject android:screenOrientation into MainActivity")

    if "android.permission.VIBRATE" not in xml:
        xml, count = re.subn(
            r"<application\b",
            '    <uses-permission android:name="android.permission.VIBRATE" />\n\n    <application',
            xml,
            count=1,
        )
        if count != 1:
            raise RuntimeError("Failed to inject VIBRATE permission into AndroidManifest.xml")

    MANIFEST_PATH.write_text(xml, encoding="utf-8")
    print("Patched AndroidManifest.xml (sensorLandscape + VIBRATE)")


def apply_launcher_icons_and_splash() -> None:
    if not ICON_SRC.exists():
        raise FileNotFoundError(f"Source icon missing: {ICON_SRC}")

    base = Image.open(ICON_SRC).convert("RGBA")

    # 1. Adaptive icon background color (#110b22)
    values_dir = RES_DIR / "values"
    values_dir.mkdir(parents=True, exist_ok=True)
    (values_dir / "ic_launcher_background.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        '    <color name="ic_launcher_background">#110b22</color>\n'
        "</resources>\n",
        encoding="utf-8",
    )

    # 2. Adaptive icon XML definitions for Android 8+ (API 26+)
    anydpi_dir = RES_DIR / "mipmap-anydpi-v26"
    anydpi_dir.mkdir(parents=True, exist_ok=True)
    adaptive_xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@color/ic_launcher_background" />\n'
        '    <foreground android:drawable="@mipmap/ic_launcher_foreground" />\n'
        "</adaptive-icon>\n"
    )
    (anydpi_dir / "ic_launcher.xml").write_text(adaptive_xml, encoding="utf-8")
    (anydpi_dir / "ic_launcher_round.xml").write_text(adaptive_xml, encoding="utf-8")

    # 3. Legacy icons + safe-zone padded adaptive foregrounds (66% scale inside 108dp canvas)
    for folder, px in MIPMAP_SIZES.items():
        out_dir = RES_DIR / folder
        out_dir.mkdir(parents=True, exist_ok=True)

        legacy = base.resize((px, px), Image.Resampling.LANCZOS)
        legacy.save(out_dir / "ic_launcher.png")
        legacy.save(out_dir / "ic_launcher_round.png")

        fg_size = ADAPTIVE_FG_SIZES[folder]
        inner = int(round(fg_size * 0.66))
        fg_canvas = Image.new("RGBA", (fg_size, fg_size), (0, 0, 0, 0))
        fg_art = base.resize((inner, inner), Image.Resampling.LANCZOS)
        offset = (fg_size - inner) // 2
        fg_canvas.alpha_composite(fg_art, (offset, offset))
        fg_canvas.save(out_dir / "ic_launcher_foreground.png")

    # 4. Replace default blue Capacitor splash PNGs with dark twilight #110b22 + centered icon
    for splash_png in RES_DIR.glob("drawable*/splash.png"):
        with Image.open(splash_png) as existing:
            sw, sh = existing.size
        splash = Image.new("RGBA", (sw, sh), (17, 11, 34, 255))
        badge = min(sw, sh) // 2
        art = base.resize((badge, badge), Image.Resampling.LANCZOS)
        splash.alpha_composite(art, ((sw - badge) // 2, (sh - badge) // 2))
        splash.convert("RGB").save(splash_png)

    # 5. Ensure AppTheme.NoActionBarLaunch uses fullscreen & dark background
    styles_path = values_dir / "styles.xml"
    if styles_path.exists():
        styles = styles_path.read_text(encoding="utf-8")
        if "android:windowFullscreen" not in styles:
            styles, count = re.subn(
                r'(<style\s+name="AppTheme\.NoActionBar"[^>]*>)',
                r'\1\n        <item name="android:windowFullscreen">true</item>\n        <item name="android:windowBackground">#110b22</item>',
                styles,
                count=1,
            )
            if count == 1:
                styles_path.write_text(styles, encoding="utf-8")

    print("Applied adaptive icons (#110b22 safe-zone), legacy mipmaps & twilight splash")


def patch_main_activity() -> None:
    java_files = list((APP_MAIN_DIR / "java").rglob("MainActivity.java"))
    if not java_files:
        raise FileNotFoundError("MainActivity.java not found in Capacitor android/ project")

    main_java = java_files[0]
    src = main_java.read_text(encoding="utf-8")
    pkg_match = re.search(r"^\s*package\s+([\w.]+);", src, re.MULTILINE)
    if not pkg_match:
        raise RuntimeError(f"Could not determine Java package in {main_java}")
    package_name = pkg_match.group(1)

    custom_activity = f"""package {package_name};

import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {{
    @Override
    public void onCreate(Bundle savedInstanceState) {{
        super.onCreate(savedInstanceState);
        applyImmersiveFullscreen();
        if (this.bridge != null && this.bridge.getWebView() != null) {{
            WebView webView = this.bridge.getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
        }}
    }}

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {{
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {{
            applyImmersiveFullscreen();
        }}
    }}

    private void applyImmersiveFullscreen() {{
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        View decor = getWindow().getDecorView();
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), decor);
        if (controller != null) {{
            controller.hide(WindowInsetsCompat.Type.systemBars());
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
        }}
    }}
}}
"""
    main_java.write_text(custom_activity, encoding="utf-8")
    print(f"Patched {main_java.name} (immersive fullscreen + mediaPlaybackRequiresUserGesture=false)")


def main() -> None:
    if not ANDROID_DIR.exists():
        raise SystemExit("android/ directory does not exist. Run 'npx cap add android' first.")
    patch_manifest()
    apply_launcher_icons_and_splash()
    patch_main_activity()


if __name__ == "__main__":
    main()
