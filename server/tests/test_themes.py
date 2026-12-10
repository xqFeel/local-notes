from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import get_settings


def test_theme_listing_and_sanitizing(monkeypatch, tmp_path) -> None:
    vault = tmp_path / "vault"
    vault.mkdir()
    themes = tmp_path / "app" / "themes"
    themes.mkdir(parents=True)
    (themes / "ocean.css").write_text(
        """/* @name: 海洋 */
[data-theme="ocean"] {
  color-scheme: dark;
  --bg: #0b1220;
  --text: #dbe6f5;
  padding: 12px;
  font-family: serif;
}
""",
        encoding="utf-8",
    )
    (themes / "bad.css").write_text(
        """@import url("https://example.com/x.css");
[data-theme="bad"] { --bg: #000000; }
""",
        encoding="utf-8",
    )

    monkeypatch.setenv("NOTES_VAULT", str(vault))
    monkeypatch.setenv("NOTES_APP_DIR", str(tmp_path / "app"))
    monkeypatch.setenv("NOTES_INDEX_ON_STARTUP", "false")
    monkeypatch.setenv("NOTES_WATCH_ENABLED", "false")
    get_settings.cache_clear()

    from app.main import create_app

    try:
        with TestClient(create_app()) as client:
            listing = client.get("/api/themes")
            assert listing.status_code == 200
            names = {item["id"]: item["name"] for item in listing.json()["items"]}
            assert names["light"] == "浅色"
            assert names["ocean"] == "海洋"

            css = client.get("/api/themes/ocean.css")
            assert css.status_code == 200
            assert "text/css" in css.headers["content-type"]
            body = css.text
            assert "color-scheme: dark;" in body
            assert "--bg: #0b1220;" in body
            assert "--text: #dbe6f5;" in body
            assert "padding" not in body
            assert "font-family" not in body

            bad = client.get("/api/themes/bad.css")
            assert bad.status_code == 422

            builtin = client.get("/api/themes/light.css")
            assert builtin.status_code == 404

            invalid = client.get("/api/themes/Bad_ID.css")
            assert invalid.status_code == 400
    finally:
        get_settings.cache_clear()
