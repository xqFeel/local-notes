"""Check the build-time Chinese patch in the running editor."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from typing import Any

from websockets.sync.client import connect

import os
FRONT = os.environ.get("NOTES_FRONT", "http://127.0.0.1:5173")
API = "http://127.0.0.1:8788/api"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PORT = 9345
DOC = "_zh-patch-test.md"

SOURCE = """---
title: 中文补丁测试
tags: [test]
---

中文补丁段落。

## 表格

| 名称 | 值 |
|---|---|
| A | 1 |

末尾段落。
"""

sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def api(method: str, path: str, payload: dict[str, Any] | None = None) -> Any:
    data = None if payload is None else json.dumps(payload).encode()
    request = urllib.request.Request(
        API + path,
        data=data,
        headers={"Content-Type": "application/json"},
        method=method,
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            body = response.read().decode()
            return json.loads(body) if body else None
    except urllib.error.HTTPError as error:
        return {"error": error.read().decode(), "status": error.code}


def cleanup() -> None:
    api("DELETE", f"/files?path={DOC}")


def main() -> None:
    cleanup()
    created = api("POST", "/files", {"path": DOC, "content": SOURCE})
    if not isinstance(created, dict) or "error" in created:
        raise SystemExit(f"create failed: {created}")

    chrome = subprocess.Popen(
        [
            CHROME,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            f"--remote-debugging-port={PORT}",
            f"--user-data-dir={tempfile.mkdtemp(prefix='bs-zh-')}",
            "--window-size=1600,1200",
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

        def call(method: str, params: dict[str, Any] | None = None, timeout: float = 60) -> dict:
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

        def click(x: float, y: float) -> None:
            call("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y})
            call(
                "Input.dispatchMouseEvent",
                {"type": "mousePressed", "x": x, "y": y, "button": "left", "clickCount": 1},
            )
            call(
                "Input.dispatchMouseEvent",
                {"type": "mouseReleased", "x": x, "y": y, "button": "left", "clickCount": 1},
            )

        call("Page.enable")
        call("Runtime.enable")
        call("Page.navigate", {"url": f"{FRONT}/doc/{DOC}"})

        for _ in range(240):
            if evaluate("!!document.querySelector('editor-host')"):
                break
            time.sleep(0.5)
        time.sleep(2.5)

        state = evaluate(
            """({
              bodyText: document.querySelector('editor-host')?.innerText || '',
              databaseText: document.querySelector('affine-table')?.innerText || '',
              nativeTables: document.querySelectorAll('affine-table').length,
              databases: document.querySelectorAll('affine-database').length,
              docTitles: document.querySelectorAll('doc-title').length,
              tableHtml: (document.querySelector('affine-table')?.innerHTML || '').slice(0, 1500),
              placeholder: [...document.querySelectorAll('.affine-paragraph-placeholder, [data-placeholder]')]
                .map(el => el.getAttribute('data-placeholder') || el.textContent)
                .filter(Boolean).slice(0, 5)
            })"""
        )
        print(
            "UI",
            json.dumps(
                {
                    "nativeTables": state.get("nativeTables"),
                    "databases": state.get("databases"),
                    "docTitles": state.get("docTitles"),
                    "tableHtml": state.get("tableHtml"),
                    "placeholder": state["placeholder"],
                    "bodyHasZh": '表格视图' in state["bodyText"],
                    "databaseText": state["databaseText"][:300],
                },
                ensure_ascii=False,
            ),
        )

        # Select text and inspect the format bar.
        selection_rect = evaluate(
            """(() => {
              const target = [...document.querySelectorAll('affine-paragraph')]
                .find(el => el.textContent.includes('中文补丁段落'));
              if (!target) return null;
              const editor = target.querySelector('.inline-editor') || target;
              const rect = editor.getBoundingClientRect();
              return {x1: rect.x + 2, x2: rect.x + rect.width - 2, y: rect.y + rect.height / 2};
            })()"""
        )
        if selection_rect:
            call(
                "Input.dispatchMouseEvent",
                {
                    "type": "mousePressed",
                    "x": selection_rect["x1"],
                    "y": selection_rect["y"],
                    "button": "left",
                    "clickCount": 1,
                },
            )
            call(
                "Input.dispatchMouseEvent",
                {
                    "type": "mouseMoved",
                    "x": selection_rect["x2"],
                    "y": selection_rect["y"],
                    "button": "left",
                    "buttons": 1,
                },
            )
            call(
                "Input.dispatchMouseEvent",
                {
                    "type": "mouseReleased",
                    "x": selection_rect["x2"],
                    "y": selection_rect["y"],
                    "button": "left",
                    "clickCount": 1,
                },
            )
            time.sleep(1.0)
        format_bar = evaluate(
            """(() => {
              const findBar = (root) => {
                for (const el of root.querySelectorAll('*')) {
                  if (el.tagName === 'AFFINE-TOOLBAR-WIDGET') return el;
                  if (el.shadowRoot) {
                    const nested = findBar(el.shadowRoot);
                    if (nested) return nested;
                  }
                }
                return null;
              };
              const bar = findBar(document);
              if (!bar) return {found: false};
              const root = bar.shadowRoot || bar;
              const buttons = [...root.querySelectorAll('editor-icon-button')];
              return {
                found: true,
                testids: [...root.querySelectorAll('[data-testid]')]
                  .map(el => el.getAttribute('data-testid')),
                tooltips: buttons.map(el => ({
                  id: el.getAttribute('data-testid'),
                  label: el.getAttribute('aria-label'),
                  tooltip: el.tooltip ?? null
                })),
                text: (root.textContent || '').slice(0, 500),
                html: (root.innerHTML || '').slice(0, 1200),
                outer: (bar.outerHTML || '').slice(0, 1200)
              };
            })()"""
        )
        print("FORMAT_BAR", json.dumps(format_bar, ensure_ascii=False))
        print("TOOLBAR_DEBUG", json.dumps(evaluate("globalThis.__bsToolbarActions ?? null"), ensure_ascii=False))

        highlight_rect = evaluate(
            """(() => {
              const findBar = (root) => {
                for (const el of root.querySelectorAll('*')) {
                  if (el.tagName === 'AFFINE-TOOLBAR-WIDGET') return el;
                  if (el.shadowRoot) {
                    const nested = findBar(el.shadowRoot);
                    if (nested) return nested;
                  }
                }
                return null;
              };
              const bar = findBar(document);
              const root = bar?.shadowRoot || bar;
              const button = root?.querySelector('.highlight-button');
              if (!button) return null;
              const rect = button.getBoundingClientRect();
              return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
            })()"""
        )
        if highlight_rect:
            call("Input.dispatchMouseEvent", {"type": "mouseMoved", **highlight_rect})
            time.sleep(1.0)
        color_menu = evaluate(
            """(() => {
              const findBar = (root) => {
                for (const el of root.querySelectorAll('*')) {
                  if (el.tagName === 'AFFINE-TOOLBAR-WIDGET') return el;
                  if (el.shadowRoot) {
                    const nested = findBar(el.shadowRoot);
                    if (nested) return nested;
                  }
                }
                return null;
              };
              const bar = findBar(document);
              const root = bar?.shadowRoot || bar;
              const panel = root?.querySelector('.highlight-panel');
              const text = panel?.textContent || '';
              return {
                visible: !!panel,
                text: text.slice(0, 300),
                hasChinese: text.includes('红色') && text.includes('红色背景'),
                hasEnglish: text.includes('Red') || text.includes('Red Background')
              };
            })()"""
        )
        print("COLOR_MENU", json.dumps(color_menu, ensure_ascii=False))

        slash_config = evaluate(
            """(() => {
              const config = window.__bsSlashConfig;
              if (!config) return null;
              const groups = [];
              const items = [];
              let group = null;
              for (const entry of config.items) {
                if (typeof entry === 'function') continue;
                if ('groupName' in entry) {
                  group = entry.groupName;
                  groups.push(group);
                } else if (entry.name) {
                  items.push(`${group}:${entry.name}`);
                }
              }
              return {groups, items};
            })()"""
        )
        print("SLASH_CONFIG", json.dumps(slash_config, ensure_ascii=False))

        # Click elsewhere to dismiss the format bar.
        if selection_rect:
            click(selection_rect["x2"], selection_rect["y"] + 120)
            time.sleep(0.5)

        # Create an empty paragraph and check the slash placeholder.
        point = evaluate(
            """(() => {
              const target = [...document.querySelectorAll('affine-paragraph')]
                .find(el => el.textContent.includes('末尾段落'));
              if (!target) return null;
              const editor = target.querySelector('.inline-editor') || target;
              const rect = editor.getBoundingClientRect();
              return {x: rect.x + rect.width - 2, y: rect.y + rect.height / 2};
            })()"""
        )
        if point:
            click(point["x"], point["y"])
            time.sleep(0.3)
            for kind in ("keyDown", "keyUp"):
                call(
                    "Input.dispatchKeyEvent",
                    {
                        "type": kind,
                        "key": "Enter",
                        "code": "Enter",
                        "windowsVirtualKeyCode": 13,
                        "nativeVirtualKeyCode": 13,
                    },
                )
            time.sleep(0.8)
        placeholder = evaluate(
            """({
              candidates: [...document.querySelectorAll('.affine-paragraph-placeholder, [data-placeholder], [class*="placeholder"]')]
                .map(el => el.getAttribute('data-placeholder') || el.textContent?.trim())
                .filter(Boolean).slice(0, 8),
              text: document.querySelector('editor-host')?.innerText || ''
            })"""
        )
        print(
            "PLACEHOLDER",
            json.dumps(
                {
                    "candidates": placeholder["candidates"],
                    "hasChinese": '输入 / 唤起命令' in placeholder["text"],
                    "hasEnglish": "Type '/' for commands" in placeholder["text"],
                },
                ensure_ascii=False,
            ),
        )


        exceptions = [
            event for event in events if event.get("method") == "Runtime.exceptionThrown"
        ]
        console_errors = [
            event
            for event in events
            if event.get("method") == "Runtime.consoleAPICalled"
            and event.get("params", {}).get("type") == "error"
        ]
        console_events = [
            event
            for event in events
            if event.get("method") == "Runtime.consoleAPICalled"
        ]
        for event in console_events[-20:]:
            args = [
                str(item.get("value", item.get("description")))
                for item in event.get("params", {}).get("args", [])
            ]
            print("  CONSOLE", " ".join(args)[:300])
        print("EXCEPTIONS", len(exceptions))
        print(
            "PAGE_STATE",
            json.dumps(
                evaluate(
                    """({
                      editor: !!document.querySelector('editor-host'),
                      state: document.querySelector('.bs-editor-state')?.textContent?.trim() ?? null,
                      status: document.querySelector('.doc-status')?.textContent?.trim() ?? null,
                      error: document.querySelector('.doc-error')?.textContent?.trim() ?? null,
                      blocks: document.querySelectorAll('[data-block-id]').length,
                      title: document.querySelector('doc-title .doc-title-container')?.textContent?.trim() ?? null,
                      textLength: (document.querySelector('editor-host')?.innerText || '').length
                    })"""
                ),
                ensure_ascii=False,
            ),
        )
        for event in exceptions[:3]:
            print(json.dumps(event, ensure_ascii=False)[:2500])
        print("CONSOLE_ERRORS", len(console_errors))

        ws.close()
    finally:
        subprocess.run(
            ["taskkill", "/PID", str(chrome.pid), "/T", "/F"], capture_output=True
        )
        cleanup()


if __name__ == "__main__":
    main()
