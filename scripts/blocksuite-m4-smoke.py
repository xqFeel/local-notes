"""M4 checks: Mermaid preview and image drop/upload in the main editor."""

from __future__ import annotations

import base64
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
PORT = 9344
DOC = "_m4-main-test.md"

# 1x1 red PNG
PNG = base64.b64encode(
    base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    )
).decode()

SOURCE = """---
title: M4 测试
tags: [test]
---

图片粘贴段落。

## 表格

| 名称 | 值 |
|---|---|
| A | 1 |

## Mermaid

```mermaid
flowchart LR
  A[编辑] --> B[预览]
```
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
            f"--user-data-dir={tempfile.mkdtemp(prefix='bs-m4-')}",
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

        call("Page.enable")
        call("Runtime.enable")
        call("Page.navigate", {"url": f"{FRONT}/doc/{DOC}"})

        for _ in range(80):
            if evaluate("!!document.querySelector('editor-host')"):
                break
            time.sleep(0.5)
        time.sleep(2.5)

        # Mermaid preview uses AFFiNE's native preview state and renderer.
        evaluate(
            """(() => {
              const code = document.querySelector('affine-code');
              code?.setPreviewState?.(true);
              return code?.model?.props?.preview ?? null;
            })()"""
        )
        mermaid_state: dict[str, Any] = {"rendered": False}
        for _ in range(30):
            mermaid_state = evaluate(
                """(() => {
                  const deepAll = (root, selector) => {
                    const found = [];
                    const visit = (node) => {
                      if (node.shadowRoot) visit(node.shadowRoot);
                      for (const el of node.querySelectorAll('*')) {
                        if (el.matches(selector)) found.push(el);
                        if (el.shadowRoot) visit(el.shadowRoot);
                      }
                    };
                    visit(root);
                    return found;
                  };
                  const code = document.querySelector('affine-code');
                  const preview = code?.querySelector('.affine-code-block-preview');
                  return {
                    rendered: deepAll(preview || document, 'svg').length > 0,
                    previews: deepAll(code || document, 'mermaid-code-preview').length,
                    error: deepAll(preview || document, '.status.error').map(el => el.textContent).join(''),
                    preview: code?.model?.props?.preview ?? null,
                    codeLanguage: code?.model?.props?.language ?? null
                  };
                })()"""
            )
            if mermaid_state.get("rendered"):
                break
            time.sleep(0.4)
        mermaid_state["sourceIntact"] = "```mermaid" in read_file()
        print("MERMAID", json.dumps(mermaid_state, ensure_ascii=False))

        # Drop an image on the paragraph; it should upload and insert an image block.
        point = paragraph_rect("图片粘贴段落")
        if point:
            click(point["x"], point["y"])
            time.sleep(0.3)
        dropped = evaluate(
            f"""(() => {{
              const bytes = Uint8Array.from(atob({json.dumps(PNG)}), c => c.charCodeAt(0));
              const file = new File([bytes], 'pasted-test.png', {{type: 'image/png'}});
              const dt = new DataTransfer();
              dt.items.add(file);
              const target = document.querySelector('editor-host');
              const event = new DragEvent('drop', {{
                bubbles: true,
                cancelable: true,
                dataTransfer: dt
              }});
              return target.dispatchEvent(event);
            }})()"""
        )
        time.sleep(4.0)
        image_state = evaluate(
            """({
              images: document.querySelectorAll('affine-image').length,
              imgSrc: document.querySelector('affine-image img')?.getAttribute('src') ?? null,
              editorText: document.querySelector('editor-host')?.innerText || ''
            })"""
        )
        saved = read_file()
        image_state["dropped"] = dropped
        image_state["savedImage"] = "pasted-test.png" in saved and "assets/image-" in saved
        image_state["savedLine"] = next(
            (line for line in saved.splitlines() if "pasted-test.png" in line), None
        )
        print("IMAGE_DROP", json.dumps(image_state, ensure_ascii=False))

        pasted = evaluate(
            f"""(() => {{
              const bytes = Uint8Array.from(atob({json.dumps(PNG)}), c => c.charCodeAt(0));
              const file = new File([bytes], 'pasted-clip.png', {{type: 'image/png'}});
              const dt = new DataTransfer();
              dt.items.add(file);
              const target = document.querySelector('editor-host');
              const event = new ClipboardEvent('paste', {{
                bubbles: true,
                cancelable: true,
                clipboardData: dt
              }});
              return target.dispatchEvent(event);
            }})()"""
        )
        time.sleep(4.0)
        paste_state = evaluate(
            """({
              images: document.querySelectorAll('affine-image').length,
              count: document.querySelectorAll('affine-image img').length
            })"""
        )
        paste_saved = read_file()
        paste_state["dispatched"] = pasted
        paste_state["savedImage"] = "pasted-clip.png" in paste_saved
        print("IMAGE_PASTE", json.dumps(paste_state, ensure_ascii=False))

        # Native affine-table (not the database block).
        table_state = evaluate(
            """({
              nativeTables: document.querySelectorAll('affine-table').length,
              databases: document.querySelectorAll('affine-database').length,
              rows: document.querySelectorAll('affine-table tr[data-row-id]').length,
              addButton: !!document.querySelector('affine-table-add-button')
            })"""
        )
        print("TABLE_UI", json.dumps(table_state, ensure_ascii=False))

        add_rect = rect_of("document.querySelector('affine-table-add-button')")
        rows_before = table_state.get("rows", 0)
        if add_rect:
            click(add_rect["x"], add_rect["y"])
            time.sleep(1.0)
            evaluate(
                """(() => {
                  const el = document.querySelector('affine-table-add-button');
                  el?.click();
                  return !!el;
                })()"""
            )
            time.sleep(2.2)
        table_after = evaluate(
            """({
              rows: document.querySelectorAll('affine-table tr[data-row-id]').length,
              text: document.querySelector('affine-table')?.innerText || ''
            })"""
        )
        table_after["clicked"] = add_rect is not None
        table_after["addedRow"] = table_after.get("rows", 0) > rows_before
        print("TABLE_ADD_ROW", json.dumps(table_after, ensure_ascii=False))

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
