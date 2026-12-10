from __future__ import annotations

import json

from app.config import Settings


def test_settings_json_vault_used_when_not_explicit(monkeypatch, tmp_path) -> None:
    monkeypatch.delenv("NOTES_VAULT", raising=False)

    app_dir = tmp_path / "app"
    app_dir.mkdir()
    vault = tmp_path / "stored-vault"
    vault.mkdir()
    (app_dir / "settings.json").write_text(
        json.dumps({"vault_path": str(vault)}),
        encoding="utf-8",
    )

    settings = Settings(app_dir=app_dir)
    settings.prepare()

    assert settings.vault == vault.resolve()
