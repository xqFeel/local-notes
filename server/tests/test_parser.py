from __future__ import annotations

from app.vault.parser import parse_markdown


def test_frontmatter_title_and_tags() -> None:
    text = """---
title: 项目笔记
tags: [project, "#笔记"]
---
# 一级标题

正文
"""
    parsed = parse_markdown(text, "工作/项目.md")

    assert parsed["title"] == "项目笔记"
    assert parsed["frontmatter_title"] == "项目笔记"
    assert set(parsed["tags"]) == {"project", "笔记"}
    assert parsed["headings"][0]["text"] == "一级标题"
    assert parsed["headings"][0]["level"] == 1


def test_title_falls_back_to_first_h1_then_stem() -> None:
    parsed = parse_markdown("# 一级\n", "a.md")
    assert parsed["title"] == "一级"
    assert parse_markdown("正文", "a.md")["title"] == "a"


def test_wiki_links_variants() -> None:
    text = "参见 [[需求]]、[[需求|别名]]、[[需求#设计]]、[[子目录/需求.md]] 和 ![[嵌入]]。"
    parsed = parse_markdown(text, "工作/项目.md")
    links = parsed["links"]

    assert [link["target_raw"] for link in links] == [
        "需求",
        "需求",
        "需求",
        "子目录/需求.md",
        "嵌入",
    ]
    assert links[2]["anchor_raw"] == "设计"
    assert links[2]["anchor_norm"] == "设计"
    assert links[3]["target_norm"] == "子目录/需求"
    assert links[4]["embed"] == 1


def test_same_document_anchor_targets_own_stem() -> None:
    parsed = parse_markdown("[[#本页标题]]", "工作/项目.md")
    assert parsed["links"][0]["target_raw"] == "项目"


def test_code_blocks_and_inline_code_are_excluded() -> None:
    text = """```markdown
[[不解析]]
#不解析标签
```

行内代码 `[[也不解析]] #也不解析` 之后 [[应解析]] 和 #有效标签
"""
    parsed = parse_markdown(text, "a.md")

    assert [link["target_raw"] for link in parsed["links"]] == ["应解析"]
    assert parsed["tags"] == ["有效标签"]


def test_markdown_links_only_local() -> None:
    text = "[需求](需求.md) 和 [外链](https://example.com) 以及 [锚点](#标题)"
    parsed = parse_markdown(text, "a.md")

    local = [link for link in parsed["links"] if link["kind"] == "markdown"]
    assert len(local) == 1
    assert local[0]["target_raw"] == "需求.md"
    assert local[0]["target_norm"] == "需求"


def test_block_ids() -> None:
    text = "段落内容 ^blk-001\n\n- 列表项 ^blk-002\n"
    parsed = parse_markdown(text, "a.md")

    blocks = {block["block_key"]: block for block in parsed["blocks"]}
    assert set(blocks) == {"blk-001", "blk-002"}
    assert blocks["blk-001"]["kind"] == "paragraph"
    assert blocks["blk-002"]["kind"] == "list_item"


def test_duplicate_block_ids_warn_and_keep_first() -> None:
    text = "第一段 ^blk-1\n第二段 ^blk-1\n"
    parsed = parse_markdown(text, "a.md")

    assert len(parsed["blocks"]) == 1
    assert parsed["blocks"][0]["text"] == "第一段"
    assert len(parsed["warnings"]) == 1
    assert parsed["warnings"][0]["code"] == "duplicate_block_id"
    assert parsed["warnings"][0]["line"] == 2


def test_line_offset_with_frontmatter() -> None:
    text = "---\ntitle: x\n---\n# 标题\n"
    parsed = parse_markdown(text, "a.md")
    assert parsed["headings"][0]["line"] == 4
