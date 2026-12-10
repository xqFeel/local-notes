"""Round-trip the full reference corpus through BlockSuite via CDP."""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
from collections import Counter
from pathlib import Path
from typing import Any

from websockets.sync.client import connect

FRONT = os.environ.get("NOTES_FRONT", "http://127.0.0.1:5173")
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
ROOT = Path(r"E:\A-tools\custom-notes")
VAULT = ROOT / "vault"
FIXTURES = ROOT / "scripts" / "fixtures" / "blocksuite"
PORT = 9337

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

IMAGE_RE = re.compile(r"!\[[^\]]*\]\(([^)\s]+)")
WIKI_RE = re.compile(r"!?\[\[([^\[\]\n]+?)\]\]")
BLOCK_RE = re.compile(r"\^[A-Za-z0-9-]+")
FRONTMATTER_RE = re.compile(r"^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)")
HEADING_RE = re.compile(r"^#{1,6} ", re.M)
TASK_RE = re.compile(r"^\s*[-*] \[[ xX]\]", re.M)
FENCE_RE = re.compile(r"^```([^\n`]*)$", re.M)
TABLE_LINE_RE = re.compile(r"^\|.*\|\s*$", re.M)
TOKEN_RE = re.compile(r"[A-Za-z0-9_]{2,}|[\u4e00-\u9fff]")
AUTOLINK_RE = re.compile(r"\[([^\]]+)\]\(\1\)")


def collect_documents() -> list[tuple[str, str]]:
    documents: list[tuple[str, str]] = []
    for path in sorted(VAULT.rglob("*.md")):
        relative = path.relative_to(VAULT).as_posix()
        if relative.startswith("_") or "/_" in relative:
            continue
        documents.append((relative, path.read_text(encoding="utf-8")))

    if FIXTURES.is_dir():
        for path in sorted(FIXTURES.rglob("*.md")):
            relative = f"_fixture/{path.relative_to(FIXTURES).as_posix()}"
            documents.append((relative, path.read_text(encoding="utf-8")))
    return documents


def table_tokens(markdown: str) -> Counter[str]:
    text = "\n".join(TABLE_LINE_RE.findall(markdown)).replace("\\", "")
    return Counter(TOKEN_RE.findall(text))


def check_document(source: str, output: str) -> dict[str, Any]:
    source_images = IMAGE_RE.findall(source)
    output_images = IMAGE_RE.findall(output)
    source_wiki = WIKI_RE.findall(source)
    output_wiki = WIKI_RE.findall(output)
    source_blocks = BLOCK_RE.findall(source)
    output_blocks = BLOCK_RE.findall(output)
    source_tokens = Counter(TOKEN_RE.findall(AUTOLINK_RE.sub(r"\1", source)))
    output_tokens = Counter(TOKEN_RE.findall(AUTOLINK_RE.sub(r"\1", output)))
    missing_tokens = sum((source_tokens - output_tokens).values())
    extra_tokens = sum((output_tokens - source_tokens).values())
    source_table_tokens = table_tokens(source)
    output_table_tokens = table_tokens(output)
    tables_ok = not (source_table_tokens - output_table_tokens)

    frontmatter = FRONTMATTER_RE.match(source)
    frontmatter_ok = not frontmatter or output.startswith(frontmatter.group(0))

    source_langs = [lang.strip() for lang in FENCE_RE.findall(source)]
    output_langs = [lang.strip() for lang in FENCE_RE.findall(output)]

    checks = {
        "noUntitled": "# Untitled" not in output,
        "frontmatter": frontmatter_ok,
        "wikiCount": len(source_wiki) == len(output_wiki),
        "blockIdCount": len(source_blocks) == len(output_blocks),
        "imageCount": len(source_images) == len(output_images),
        "imagePaths": set(source_images) == set(output_images),
        "headings": len(HEADING_RE.findall(source)) == len(HEADING_RE.findall(output)),
        "tasks": len(TASK_RE.findall(source)) == len(TASK_RE.findall(output)),
        "tables": tables_ok,
        "codeLangs": source_langs == output_langs,
        "tokens": missing_tokens == 0,
    }
    return {
        "checks": checks,
        "missing_tokens": missing_tokens,
        "extra_tokens": extra_tokens,
        "source_images": source_images,
        "output_images": output_images,
        "output_head": output[:160],
    }


def main() -> None:
    filters = sys.argv[1:]
    documents = collect_documents()
    if filters:
        documents = [
            (relative, source)
            for relative, source in documents
            if any(item in relative for item in filters)
        ]
    print("DOCUMENTS", len(documents))

    profile = tempfile.mkdtemp(prefix="bs-rt-")
    chrome = subprocess.Popen(
        [
            CHROME,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            f"--remote-debugging-port={PORT}",
            f"--user-data-dir={profile}",
            "--window-size=1600,1000",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    ws = None
    try:
        page_ws = None
        for _ in range(80):
            try:
                with urllib.request.urlopen(
                    f"http://127.0.0.1:{PORT}/json/list", timeout=2
                ) as response:
                    targets = json.load(response)
                pages = [target for target in targets if target.get("type") == "page"]
                if pages:
                    page_ws = pages[0]["webSocketDebuggerUrl"]
                    break
            except Exception:
                pass
            time.sleep(0.25)
        if not page_ws:
            raise SystemExit("chrome devtools not ready")

        ws = connect(page_ws, open_timeout=10)
        counter = 0
        events: list[dict[str, Any]] = []

        def call(method: str, params: dict[str, Any] | None = None, timeout: float = 120) -> dict:
            nonlocal counter
            counter += 1
            message_id = counter
            ws.send(
                json.dumps({"id": message_id, "method": method, "params": params or {}})
            )
            while True:
                message = json.loads(ws.recv(timeout=timeout))
                if message.get("id") == message_id:
                    if "error" in message:
                        raise RuntimeError(f"{method}: {message['error']}")
                    return message.get("result", {})
                events.append(message)

        def evaluate(expression: str) -> Any:
            result = call(
                "Runtime.evaluate",
                {"expression": expression, "returnByValue": True, "awaitPromise": True},
            )
            if result.get("exceptionDetails"):
                raise RuntimeError(json.dumps(result["exceptionDetails"], ensure_ascii=False))
            return result.get("result", {}).get("value")

        call("Page.enable")
        call("Runtime.enable")
        call("Page.navigate", {"url": FRONT + "/doc/%E5%AE%9E%E6%97%B6%E9%A2%84%E8%A7%88%E7%A4%BA%E4%BE%8B.md"})

        for _ in range(80):
            try:
                if evaluate("typeof window.__bsRoundTrip === 'function'"):
                    break
            except Exception:
                pass
            time.sleep(0.5)
        else:
            raise SystemExit("round-trip helper not ready")

        failures = 0
        for relative, source in documents:
            expression = (
                f"window.__bsRoundTrip({json.dumps(source, ensure_ascii=False)}, "
                f"{json.dumps(relative, ensure_ascii=False)})"
            )
            try:
                output = evaluate(expression)
            except Exception as error:
                print("FAIL", relative, "exception:", str(error)[:300])
                failures += 1
                continue

            report = check_document(source, output)
            failed_checks = [name for name, passed in report["checks"].items() if not passed]
            passed = not failed_checks
            failures += 0 if passed else 1
            print(
                json.dumps(
                    {
                        "path": relative,
                        "pass": passed,
                        "failed": failed_checks,
                        "missing_tokens": report["missing_tokens"],
                        "extra_tokens": report["extra_tokens"],
                        "source_len": len(source),
                        "output_len": len(output),
                        "source_images": report["source_images"],
                        "output_images": report["output_images"],
                    },
                    ensure_ascii=False,
                )
            )
            if not passed:
                debug_dir = Path(tempfile.gettempdir()) / "bs-rt-debug"
                debug_dir.mkdir(parents=True, exist_ok=True)
                slug = re.sub(r"[^A-Za-z0-9._-]+", "_", relative)[-80:]
                (debug_dir / f"{slug}.source.md").write_text(source, encoding="utf-8")
                (debug_dir / f"{slug}.output.md").write_text(output, encoding="utf-8")
                print("  DEBUG", str(debug_dir / f"{slug}.output.md"))

        exceptions = [
            event for event in events if event.get("method") == "Runtime.exceptionThrown"
        ]
        print("EXCEPTIONS", len(exceptions))
        for event in exceptions[:2]:
            print("  EXC", json.dumps(event, ensure_ascii=False)[:500])
        console_events = [
            event
            for event in events
            if event.get("method") == "Runtime.consoleAPICalled"
        ]
        for event in console_events:
            args = [
                str(item.get("value", item.get("description")))
                for item in event.get("params", {}).get("args", [])
            ]
            text = " ".join(args)
            if "[snapshot-tree]" in text or "[table-matcher]" in text or event.get("params", {}).get("type") == "error":
                print("  CONSOLE", event.get("params", {}).get("type"), text[:1800])
        print(f"PASS {len(documents) - failures}/{len(documents)}")
        print("FAILURES", failures)
        ws.close()
    finally:
        subprocess.run(
            ["taskkill", "/PID", str(chrome.pid), "/T", "/F"], capture_output=True
        )


if __name__ == "__main__":
    main()
