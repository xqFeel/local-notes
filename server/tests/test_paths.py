from __future__ import annotations

import os

import pytest

from app.vault.paths import (
    PathError,
    ensure_markdown_path,
    is_markdown_name,
    normalize_rel_path,
    resolve_in_vault,
)


def test_normalize_keeps_nested_relative_path() -> None:
    assert normalize_rel_path("工作/项目.md") == "工作/项目.md"


def test_normalize_converts_backslashes() -> None:
    assert normalize_rel_path("工作\\项目.md") == "工作/项目.md"


def test_normalize_collapses_redundant_segments() -> None:
    assert normalize_rel_path("./工作//项目.md") == "工作/项目.md"


@pytest.mark.parametrize(
    "raw",
    ["/etc/passwd", "C:\\Windows\\win.ini", "../secret.md", "a/../../b.md", "a/.."],
)
def test_normalize_rejects_escaping_paths(raw: str) -> None:
    with pytest.raises(PathError):
        normalize_rel_path(raw)


def test_normalize_rejects_empty_by_default() -> None:
    with pytest.raises(PathError):
        normalize_rel_path("   ")
    assert normalize_rel_path("   ", allow_empty=True) == ""


def test_resolve_in_vault_stays_inside(tmp_path) -> None:
    vault = tmp_path / "vault"
    (vault / "工作").mkdir(parents=True)
    target = resolve_in_vault(vault, "工作/项目.md")
    assert target == (vault / "工作" / "项目.md").resolve()


def test_resolve_in_vault_rejects_escape(tmp_path) -> None:
    vault = tmp_path / "vault"
    vault.mkdir()
    with pytest.raises(PathError):
        resolve_in_vault(vault, "../outside.md")


def test_resolve_in_vault_rejects_symlink_escape(tmp_path) -> None:
    vault = tmp_path / "vault"
    outside = tmp_path / "outside"
    vault.mkdir()
    outside.mkdir()
    link = vault / "link"
    try:
        os.symlink(outside, link, target_is_directory=True)
    except (OSError, NotImplementedError):
        pytest.skip("symlinks are not available on this platform")
    with pytest.raises(PathError):
        resolve_in_vault(vault, "link/secret.md")


@pytest.mark.parametrize("name", ["a.md", "A.MD", "note.markdown"])
def test_markdown_names(name: str) -> None:
    assert is_markdown_name(name)


def test_markdown_names_reject_others() -> None:
    assert not is_markdown_name("a.txt")
    assert not is_markdown_name("a.png")


def test_ensure_markdown_path() -> None:
    assert ensure_markdown_path("a.md") == "a.md"
    with pytest.raises(PathError):
        ensure_markdown_path("a.txt")
