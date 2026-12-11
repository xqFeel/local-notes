from __future__ import annotations

from app.vault.parser import parse_markdown


def test_frontmatter_title_tags_and_note_id() -> None:
    text = """---
note_id: note-12345678
title: 项目笔记
tags: [project, "#笔记"]
---
# 一级标题

正文
"""
    parsed = parse_markdown(text, "工作/项目.md")

    assert parsed["title"] == "项目笔记"
    assert parsed["frontmatter_title"] == "项目笔记"
    assert parsed["note_id"] == "note-12345678"
    assert set(parsed["tags"]) == {"project", "笔记"}


def test_title_falls_back_to_first_h1_then_stem() -> None:
    parsed = parse_markdown("# 一级\n", "a.md")
    assert parsed["title"] == "一级"
    assert parse_markdown("正文", "a.md")["title"] == "a"


def test_invalid_note_id_warns() -> None:
    parsed = parse_markdown("---\nnote_id: bad id!\n---\n正文\n", "a.md")

    assert parsed["note_id"] is None
    assert parsed["warnings"][0]["code"] == "invalid_note_id"


def test_markdown_links_only_local() -> None:
    text = (
        "[需求](需求.md) 和 [外链](https://example.com) "
        "以及 [锚点](#标题) 与 [子目录](子目录/需求.md#设计)"
    )
    parsed = parse_markdown(text, "a.md")

    assert [link["target_raw"] for link in parsed["links"]] == [
        "需求.md",
        "子目录/需求.md",
    ]
    assert [link["target_norm"] for link in parsed["links"]] == [
        "需求",
        "子目录/需求",
    ]


def test_code_blocks_and_inline_code_are_excluded() -> None:
    text = """```markdown
[不解析](不解析.md)
#不解析标签
```

行内代码 `[也不解析](也不解析.md) #也不解析` 之后 [应解析](应解析.md) 和 #有效标签
"""
    parsed = parse_markdown(text, "a.md")

    assert [link["target_raw"] for link in parsed["links"]] == ["应解析.md"]
    assert parsed["tags"] == ["有效标签"]


def test_wiki_syntax_is_plain_text() -> None:
    parsed = parse_markdown("[[需求]] 和 [[需求#设计]]", "a.md")

    assert parsed["links"] == []
    assert "[[需求]]" in parsed["body_text"]
