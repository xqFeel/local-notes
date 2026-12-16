from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


def _detect_base_dir() -> Path:
    candidate = Path(__file__).resolve().parents[2]
    if (candidate / "web").is_dir() or (candidate / "server").is_dir():
        return candidate
    # Installed packages live in site-packages; fall back to the working directory
    # (the Docker image keeps apps/web/dist next to it).
    cwd = Path.cwd()
    if (cwd / "web").is_dir() or (cwd / "apps" / "web").is_dir():
        return cwd
    return candidate


BASE_DIR = _detect_base_dir()


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="NOTES_",
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    vault: Path = BASE_DIR / "vault"
    app_dir: Path = BASE_DIR / ".notes"
    index_db: Path | None = None
    themes_dir: Path | None = None

    host: str = "127.0.0.1"
    port: int = 9777
    log_level: str = "info"
    cors_origins: str = "http://localhost:9888,http://127.0.0.1:9888"
    max_asset_mb: int = 20
    ignore_dirs: str = ".git,node_modules"
    index_on_startup: bool = True
    watch_enabled: bool = True
    watch_debounce_ms: int = 400
    reconcile_seconds: int = 600

    @property
    def index_db_path(self) -> Path:
        return self.index_db or self.app_dir / "index" / "notes.db"

    @property
    def themes_path(self) -> Path:
        return self.themes_dir or self.app_dir / "themes"

    @property
    def plugins_path(self) -> Path:
        return self.app_dir / "plugins"

    @property
    def web_dist(self) -> Path:
        return BASE_DIR / "apps" / "web" / "dist"

    @property
    def cors_origin_list(self) -> list[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    @property
    def ignore_dir_names(self) -> set[str]:
        return {item.strip() for item in self.ignore_dirs.split(",") if item.strip()}

    def _absolute(self, path: Path) -> Path:
        return path if path.is_absolute() else BASE_DIR / path

    def _stored_vault_path(self) -> Path | None:
        settings_file = self.app_dir / "settings.json"
        try:
            data = json.loads(settings_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None
        value = data.get("vault_path") if isinstance(data, dict) else None
        return Path(value) if isinstance(value, str) and value.strip() else None

    def prepare(self) -> None:
        """Resolve paths and make sure the writable directories exist."""
        self.app_dir = self._absolute(self.app_dir).expanduser().resolve()
        self.app_dir.mkdir(parents=True, exist_ok=True)

        # Explicit env/init values win; otherwise use the vault chosen in settings.json.
        if "vault" not in self.model_fields_set:
            stored = self._stored_vault_path()
            if stored is not None:
                self.vault = stored

        self.vault = self._absolute(self.vault).expanduser().resolve()
        if self.index_db is not None:
            self.index_db = self._absolute(self.index_db).expanduser().resolve()
        if self.themes_dir is not None:
            self.themes_dir = self._absolute(self.themes_dir).expanduser().resolve()

        self.app_dir.mkdir(parents=True, exist_ok=True)
        self.themes_path.mkdir(parents=True, exist_ok=True)
        self.plugins_path.mkdir(parents=True, exist_ok=True)
        self.index_db_path.parent.mkdir(parents=True, exist_ok=True)

        if self.vault.exists() and not self.vault.is_dir():
            raise RuntimeError(f"NOTES_VAULT is not a directory: {self.vault}")
        self.vault.mkdir(parents=True, exist_ok=True)


@lru_cache
def get_settings() -> Settings:
    return Settings()
