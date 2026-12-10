"""M3 main-path checks: BlockSuite in DocumentView, save, watcher, anchors, rollback."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from typing import Any

from websockets.sync.client import connect

FRONT = os.environ.get("NOTES_FRONT", "http://127.0.0.1:5173")
API = "http://127.0.0.1:8788/api"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PORT = 9343
DOC = "_m3-main-test.md"

SOURCE = """---
title: M3 主路径测试
tags: [test]
---

自动保存段落。

## 表格

| 名称 | 值 |
|---|---|
| A | 1 |

## 链接

[[实时预览示例#^blk-demo]]

块锚点段落。 ^blk-m3
"""
ANCHOR_LINE = SOURCE.splitlines().index("块锚点段落。 ^blk-m3") + 1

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


def read_file() -> str:
    data = api("GET", f"/files/content?path={DOC}")
    return data.get("content", "") if isinstance(data, dict) else ""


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
            f"--user-data-dir={tempfile.mkdtemp(prefix='bs-m3-')}",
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

        def rect_of(js: str) -> dict[str, float] | None:
            return evaluate(
                f"""(() => {{
                  const el = {js};
                  if (!el) return null;
                  const rect = el.getBoundingClientRect();
                  return {{x: rect.x + rect.width / 2, y: rect.y + rect.height / 2}};
                }})()"""
            )

        def click_button(label: str, scope: str = ".doc-toolbar button, .doc-notice button") -> bool:
            rect = rect_of(
                f"[...document.querySelectorAll({json.dumps(scope)})]"
                f".find(el => el.textContent.trim().includes({json.dumps(label, ensure_ascii=False)}))"
            )
            if not rect:
                return False
            click(rect["x"], rect["y"])
            return True

        def click_toggle(label: str) -> bool:
            rect = rect_of(
                f"[...document.querySelectorAll('.doc-toggle')]"
                f".find(el => el.textContent.includes({json.dumps(label, ensure_ascii=False)}))"
                f"?.querySelector('input')"
            )
            if not rect:
                return False
            click(rect["x"], rect["y"])
            return True

        def paragraph_rect(text: str) -> dict[str, float] | None:
            return evaluate(
                f"""(() => {{
                  const target = [...document.querySelectorAll('affine-paragraph')]
                    .find(el => el.textContent.includes({json.dumps(text, ensure_ascii=False)}));
                  if (!target) return null;
                  const editor = target.querySelector('.inline-editor') || target;
                  const rect = editor.getBoundingClientRect();
                  return {{x: rect.x + rect.width - 4, y: rect.y + rect.height / 2}};
                }})()"""
            )

        def press_ctrl_s() -> None:
            for kind in ("keyDown", "keyUp"):
                call(
                    "Input.dispatchKeyEvent",
                    {
                        "type": kind,
                        "key": "s",
                        "code": "KeyS",
                        "windowsVirtualKeyCode": 83,
                        "nativeVirtualKeyCode": 83,
                        "modifiers": 2,
                    },
                )

        def navigate(path: str) -> None:
            evaluate(
                f"""(async () => {{
                  const app = document.querySelector('#app')?.__vue_app__;
                  const router = app?.config?.globalProperties?.$router;
                  if (router) {{
                    await router.push({json.dumps(path)});
                    return true;
                  }}
                  history.pushState({{}}, '', {json.dumps(path)});
                  window.dispatchEvent(new PopStateEvent('popstate'));
                  return false;
                }})()"""
            )

        call("Page.enable")
        call("Runtime.enable")
        call("Page.navigate", {"url": f"{FRONT}/doc/{DOC}"})

        for _ in range(80):
            if evaluate("!!document.querySelector('editor-host')"):
                break
            time.sleep(0.5)
        time.sleep(2.5)

        initial = evaluate(
            """({
              editor: !!document.querySelector('editor-host'),
              codemirror: !!document.querySelector('.cm-editor'),
              title: document.querySelector('doc-title .doc-title-container')?.textContent?.trim() ?? null,
              status: document.querySelector('.doc-status')?.textContent?.trim() ?? null,
              blocks: document.querySelectorAll('[data-block-id]').length,
              wikiLinks: document.querySelectorAll('a[href^="wiki:"]').length
            })"""
        )
        print("INITIAL", json.dumps(initial, ensure_ascii=False))

        source_clicked = click_button("源码")
        time.sleep(0.5)
        source_state = evaluate(
            """({
              visible: !!document.querySelector('.doc-source-view'),
              hasFrontmatter: (document.querySelector('.doc-source-view')?.textContent || '').startsWith('---')
            })"""
        )
        click_button("编辑")
        for _ in range(25):
            if evaluate("!!document.querySelector('editor-host')"):
                break
            time.sleep(0.2)
        time.sleep(1.0)
        source_state["clicked"] = source_clicked
        print("SOURCE_VIEW", json.dumps(source_state, ensure_ascii=False))

        # Autosave is off by default: edits stay dirty until the user saves.
        point = paragraph_rect("自动保存段落")
        click(point["x"], point["y"])
        time.sleep(0.3)
        call("Input.insertText", {"text": " M3-NOSAVE"})
        time.sleep(2.0)
        no_save_text = read_file()
        print(
            "AUTOSAVE_DEFAULT_OFF",
            json.dumps(
                {
                    "checked": evaluate(
                        "document.querySelector('.doc-toggle input')?.checked ?? null"
                    ),
                    "notSaved": "M3-NOSAVE" not in no_save_text,
                    "status": evaluate(
                        "document.querySelector('.doc-status')?.textContent?.trim() ?? null"
                    ),
                },
                ensure_ascii=False,
            ),
        )

        # Enable autosave explicitly, then edit through the main DocumentView.
        click_toggle("自动保存")
        time.sleep(0.3)
        point = paragraph_rect("自动保存段落")
        click(point["x"], point["y"])
        call("Input.insertText", {"text": " M3-AUTOSAVE"})
        time.sleep(3.2)
        auto_text = read_file()
        print(
            "AUTOSAVE",
            json.dumps(
                {
                    "saved": "M3-AUTOSAVE" in auto_text,
                    "status": evaluate(
                        "document.querySelector('.doc-status')?.textContent?.trim() ?? null"
                    ),
                },
                ensure_ascii=False,
            ),
        )

        # Manual Ctrl+S with autosave off.
        click_toggle("自动保存")
        time.sleep(0.3)
        point = paragraph_rect("自动保存段落")
        click(point["x"], point["y"])
        call("Input.insertText", {"text": " M3-CTRLS"})
        time.sleep(1.8)
        before_ctrl_s = read_file()
        press_ctrl_s()
        time.sleep(1.5)
        after_ctrl_s = read_file()
        print(
            "CTRL_S",
            json.dumps(
                {
                    "notSavedBefore": "M3-CTRLS" not in before_ctrl_s,
                    "savedAfter": "M3-CTRLS" in after_ctrl_s,
                },
                ensure_ascii=False,
            ),
        )

        # External change while dirty: banner, no overwrite.
        time.sleep(1.8)
        point = paragraph_rect("自动保存段落")
        click(point["x"], point["y"])
        call("Input.insertText", {"text": " M3-DIRTY"})
        time.sleep(0.8)
        api("PUT", "/files/content", {"path": DOC, "content": read_file() + "\nEXTERNAL-A\n"})
        time.sleep(2.5)
        external_state = evaluate(
            """({
              banner: [...document.querySelectorAll('.doc-notice')]
                .map(el => el.textContent.trim()).join(' | '),
              editorText: document.querySelector('editor-host')?.innerText || ''
            })"""
        )
        external_text = read_file()
        print(
            "EXTERNAL_DIRTY",
            json.dumps(
                {
                    "banner": external_state["banner"],
                    "fileKeepsExternal": "EXTERNAL-A" in external_text,
                    "fileDidNotTakeEditor": "M3-DIRTY" not in external_text,
                },
                ensure_ascii=False,
            ),
        )

        reload_clicked = click_button("重新加载")
        time.sleep(2.0)
        reloaded = evaluate(
            "document.querySelector('editor-host')?.innerText || ''"
        )
        print(
            "EXTERNAL_RELOAD",
            json.dumps(
                {"clicked": reload_clicked, "hasExternal": "EXTERNAL-A" in reloaded},
                ensure_ascii=False,
            ),
        )

        # Conflict: dirty + external change + save without base_hash match.
        time.sleep(1.8)
        point = paragraph_rect("自动保存段落")
        click(point["x"], point["y"])
        call("Input.insertText", {"text": " M3-CONFLICT"})
        time.sleep(0.8)
        api("PUT", "/files/content", {"path": DOC, "content": read_file() + "\nEXTERNAL-B\n"})
        time.sleep(0.5)
        save_clicked = click_button("保存")
        time.sleep(1.5)
        conflict_state = evaluate(
            """({
              banner: [...document.querySelectorAll('.doc-notice')]
                .map(el => el.textContent.trim()).join(' | '),
              status: document.querySelector('.doc-status')?.textContent?.trim() ?? null
            })"""
        )
        conflict_text = read_file()
        print(
            "CONFLICT",
            json.dumps(
                {
                    "clicked": save_clicked,
                    **conflict_state,
                    "fileKeepsExternal": "EXTERNAL-B" in conflict_text,
                    "fileDidNotTakeEditor": "M3-CONFLICT" not in conflict_text,
                },
                ensure_ascii=False,
            ),
        )

        override_clicked = click_button("用当前内容覆盖磁盘")
        time.sleep(1.8)
        override_text = read_file()
        print(
            "OVERRIDE",
            json.dumps(
                {
                    "clicked": override_clicked,
                    "hasEditor": "M3-CONFLICT" in override_text,
                },
                ensure_ascii=False,
            ),
        )

        # Route anchor: scroll and highlight ^blk-m3.
        navigate(f"/doc/{DOC}#^blk-m3")
        time.sleep(1.2)
        anchor_state = evaluate(
            """({
              highlighted: document.querySelectorAll('.bs-anchor-highlight').length,
              text: document.querySelector('.bs-anchor-highlight')?.textContent?.trim() ?? null,
              hash: location.hash
            })"""
        )
        print("ANCHOR", json.dumps(anchor_state, ensure_ascii=False))

        # ?line= fallback.
        navigate(f"/doc/{DOC}?line={ANCHOR_LINE}")
        observed: list[dict[str, Any]] = []
        for _ in range(18):
            state = evaluate(
                """({
                  highlighted: document.querySelectorAll('.bs-anchor-highlight').length,
                  text: document.querySelector('.bs-anchor-highlight')?.textContent?.trim() ?? null,
                  error: document.querySelector('.doc-error')?.textContent?.trim() ?? null
                })"""
            )
            if state.get("highlighted"):
                observed.append(state)
                break
            time.sleep(0.2)
        line_state = {
            "url": evaluate("location.href"),
            "observed": observed,
            "fallback": evaluate(
                "document.querySelectorAll('.bs-anchor-highlight').length"
            ),
        }
        if not observed:
            call("Page.navigate", {"url": f"{FRONT}/doc/{DOC}?line={ANCHOR_LINE}"})
            for _ in range(25):
                state = evaluate(
                    """({
                      highlighted: document.querySelectorAll('.bs-anchor-highlight').length,
                      text: document.querySelector('.bs-anchor-highlight')?.textContent?.trim() ?? null,
                      error: document.querySelector('.doc-error')?.textContent?.trim() ?? null
                    })"""
                )
                if state.get("highlighted"):
                    observed.append(state)
                    break
                time.sleep(0.2)
            line_state["afterReload"] = observed[-1] if observed else None
        print("LINE", json.dumps(line_state, ensure_ascii=False))

        # Current block key in the Links panel.
        point = paragraph_rect("块锚点段落")
        click(point["x"], point["y"])
        time.sleep(0.5)
        tab_rect = rect_of(
            "[...document.querySelectorAll('.sidebar-tabs button')]"
            ".find(el => el.textContent.trim() === '链接')"
        )
        if tab_rect:
            click(tab_rect["x"], tab_rect["y"])
            time.sleep(0.8)
        links_state = evaluate(
            "document.querySelector('.links-panel')?.textContent || ''"
        )
        print(
            "LINKS_PANEL",
            json.dumps(
                {"hasBlockKey": "^blk-m3" in links_state},
                ensure_ascii=False,
            ),
        )

        # Cross-document wiki link from the main path.
        wiki_rect = rect_of("document.querySelector('a[href^=\"wiki:\"]')")
        if wiki_rect:
            click(wiki_rect["x"], wiki_rect["y"])
            time.sleep(3.0)
        wiki_state = evaluate(
            """({
              url: location.pathname,
              hash: location.hash,
              highlighted: document.querySelectorAll('.bs-anchor-highlight').length,
              title: document.querySelector('doc-title .doc-title-container')?.textContent?.trim() ?? null
            })"""
        )
        print("WIKI_NAV", json.dumps({"clicked": wiki_rect is not None, **wiki_state}, ensure_ascii=False))

        # Source mode fallback after the wiki navigation.
        source_mode = evaluate(
            """(() => {
              const button = [...document.querySelectorAll('.doc-toolbar button')]
                .find(el => el.textContent.trim() === '源码');
              button?.click();
              return !!button;
            })()"""
        )
        time.sleep(0.5)
        source_state = evaluate(
            """({
              clicked: %s,
              visible: !!document.querySelector('.doc-source-view'),
              editorGone: !document.querySelector('editor-host')
            })"""
            % json.dumps(source_mode)
        )
        print("SOURCE_MODE", json.dumps(source_state, ensure_ascii=False))

        exceptions = [
            event for event in events if event.get("method") == "Runtime.exceptionThrown"
        ]
        console_errors = [
            event
            for event in events
            if event.get("method") == "Runtime.consoleAPICalled"
            and event.get("params", {}).get("type") == "error"
        ]
        print("EXCEPTIONS", len(exceptions))
        for event in exceptions[:3]:
            print(json.dumps(event, ensure_ascii=False)[:600])
        print("CONSOLE_ERRORS", len(console_errors))

        ws.close()
    finally:
        subprocess.run(
            ["taskkill", "/PID", str(chrome.pid), "/T", "/F"], capture_output=True
        )
        cleanup()


if __name__ == "__main__":
    main()
