"""BlockSuite M0 interaction checks via CDP."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import time
import urllib.request
from typing import Any

from websockets.sync.client import connect

FRONT = "http://127.0.0.1:5173"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PORT = 9340

sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def main() -> None:
    chrome = subprocess.Popen(
        [
            CHROME,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            f"--remote-debugging-port={PORT}",
            f"--user-data-dir={tempfile.mkdtemp(prefix='bs-int-')}",
            "--window-size=1600,1200",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    ws = None
    try:
        page_ws = None
        for _ in range(60):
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

        def call(method: str, params: dict[str, Any] | None = None, timeout: float = 30) -> dict:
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

        def mouse_click(x: float, y: float) -> None:
            call(
                "Input.dispatchMouseEvent",
                {"type": "mouseMoved", "x": x, "y": y},
            )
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
        call("Page.navigate", {"url": FRONT + "/bs-lab"})

        for _ in range(60):
            if evaluate("!!document.querySelector('affine-editor-container')"):
                break
            time.sleep(0.5)
        time.sleep(3)

        # ---- code / formula rendering ----
        rendering = evaluate(
            """({
              katex: document.querySelectorAll('.katex').length,
              blockLatex: document.querySelectorAll('affine-latex').length,
              inlineLatex: document.querySelectorAll('affine-latex-node').length,
              codeBlocks: document.querySelectorAll('affine-code').length,
              codeColoredSpans: [...document.querySelectorAll('affine-code v-text')]
                .map(el => el.getAttribute('style')).filter(Boolean).slice(0, 10),
              codeLanguages: [...document.querySelectorAll('affine-code')].map(el => el.model?.language || null)
            })"""
        )
        print("RENDERING", json.dumps(rendering, ensure_ascii=False))

        # ---- task checkbox ----
        task_rect = evaluate(
            """(() => {
              const prefix = document.querySelector('.affine-list-block__todo-prefix');
              if (!prefix) return null;
              const rect = prefix.getBoundingClientRect();
              return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
            })()"""
        )
        task_before = evaluate("document.querySelector('#bs-markdown-output')?.textContent || ''")
        if task_rect:
            mouse_click(task_rect["x"], task_rect["y"])
            time.sleep(1.2)
        task_after = evaluate("document.querySelector('#bs-markdown-output')?.textContent || ''")
        task_lines = [
            line for line in task_after.splitlines() if line.strip().startswith(("- [", "* ["))
        ]
        print(
            "TASK_CLICK",
            json.dumps(
                {
                    "clicked": task_rect is not None,
                    "before_has_checked": "[x]" in task_before,
                    "after_task_lines": task_lines,
                },
                ensure_ascii=False,
            ),
        )

        # ---- slash menu ----
        added = evaluate(
            """(() => {
              const session = window.__bsLab?.session;
              if (!session) return null;
              const note = session.doc.getBlocksByFlavour('affine:note')[0];
              if (!note) return null;
              const id = session.doc.addBlock('affine:paragraph', {}, note);
              window.__newBlockId = id;
              return id;
            })()"""
        )
        time.sleep(0.8)
        evaluate(
            """document.querySelectorAll('affine-paragraph')[document.querySelectorAll('affine-paragraph').length - 1]?.scrollIntoView({block: 'center'})"""
        )
        time.sleep(0.6)
        paragraph_info = evaluate(
            """(() => {
              const paragraphs = [...document.querySelectorAll('affine-paragraph')];
              const target = paragraphs[paragraphs.length - 1];
              if (!target) return null;
              const editor = target.querySelector('.inline-editor');
              const rect = (editor || target).getBoundingClientRect();
              return {
                id: target.getAttribute('data-block-id'),
                text: target.textContent,
                rect: {x: rect.x, y: rect.y, width: rect.width, height: rect.height}
              };
            })()"""
        )
        print("NEW_PARAGRAPH", json.dumps(paragraph_info, ensure_ascii=False))
        if paragraph_info:
            rect = paragraph_info["rect"]
            mouse_click(rect["x"] + rect["width"] / 2, rect["y"] + rect["height"] / 2)
            time.sleep(0.3)
            focus_result = evaluate(
                """(async () => {
                  const host = document.querySelector('affine-editor-container')?.std;
                  if (!host) return {error: 'no-host'};
                  let ok = false;
                  try {
                    ok = await host.command.exec('focusBlockStart', {blockId: window.__newBlockId});
                  } catch (error) {
                    return {error: String(error)};
                  }
                  return {ok};
                })()"""
            )
            focused = evaluate(
                """({
                  focusResult: %s,
                  activeTag: document.activeElement?.tagName,
                  activeClass: document.activeElement?.className,
                  blockId: document.activeElement?.closest?.('[data-block-id]')?.getAttribute('data-block-id'),
                  selectionBlock: (() => {
                    try {
                      const selection = document.querySelector('affine-editor-container')?.std?.selection;
                      return selection?.find?.('text')?.blockId ?? null;
                    } catch { return null; }
                  })()
                })""" % json.dumps(focus_result, ensure_ascii=False)
            )
            print("FOCUSED", json.dumps(focused, ensure_ascii=False))
            call(
                "Input.dispatchKeyEvent",
                {
                    "type": "keyDown",
                    "key": "/",
                    "code": "Slash",
                    "text": "/",
                    "windowsVirtualKeyCode": 191,
                    "nativeVirtualKeyCode": 191,
                },
            )
            call(
                "Input.dispatchKeyEvent",
                {
                    "type": "keyUp",
                    "key": "/",
                    "code": "Slash",
                    "windowsVirtualKeyCode": 191,
                    "nativeVirtualKeyCode": 191,
                },
            )
            time.sleep(1.0)
            after_type = evaluate(
                """({
                  lastText: [...document.querySelectorAll('affine-paragraph')].at(-1)?.textContent,
                  slashMenus: [...document.querySelectorAll('.slash-menu, inner-slash-menu')].map(el => ({tag: el.tagName, cls: el.className, text: el.textContent.slice(0, 300)}))
                })"""
            )
            print("AFTER_SLASH_TYPE", json.dumps(after_type, ensure_ascii=False))
        slash = evaluate(
            """(() => {
              const widgets = [...document.querySelectorAll('affine-slash-menu-widget, [class*="slash-menu"]')];
              return widgets.map(el => ({
                tag: el.tagName,
                cls: el.className,
                display: getComputedStyle(el).display,
                text: el.textContent.slice(0, 200)
              }));
            })()"""
        )
        slash_detail = evaluate(
            """(() => {
              const widget = document.querySelector('affine-slash-menu-widget');
              if (!widget) return null;
              return {
                html: widget.outerHTML.slice(0, 1200),
                shadow: widget.shadowRoot ? widget.shadowRoot.innerHTML.slice(0, 1200) : null,
                children: [...widget.children].map(el => ({tag: el.tagName, cls: el.className, text: el.textContent.slice(0, 300)})),
                portalTexts: [...document.querySelectorAll('body > *')]
                  .map(el => el.textContent || '')
                  .filter(text => text.includes('标题') || text.includes('Heading') || text.includes('Table'))
                  .slice(0, 3)
              };
            })()"""
        )
        print("SLASH_MENU", json.dumps(slash, ensure_ascii=False))
        print("SLASH_DETAIL", json.dumps(slash_detail, ensure_ascii=False)[:2500])

        # ---- drag handle ----
        handle_rect = evaluate(
            """(() => {
              const target = [...document.querySelectorAll('affine-paragraph')]
                .find(el => el.textContent.includes('BlockSuite 实验'));
              if (!target) return null;
              const rect = target.getBoundingClientRect();
              return {x: rect.x + 40, y: rect.y + rect.height / 2};
            })()"""
        )
        if handle_rect:
            call("Input.dispatchMouseEvent", {"type": "mouseMoved", **handle_rect})
            time.sleep(0.6)
        handles = evaluate(
            """(() => {
              const widgets = [...document.querySelectorAll('affine-drag-handle-widget, .affine-drag-handle-widget')];
              return widgets.map(el => {
                const rect = el.getBoundingClientRect();
                return {
                  display: getComputedStyle(el).display,
                  visibility: getComputedStyle(el).visibility,
                  width: rect.width,
                  height: rect.height,
                  hasGrabber: !!el.querySelector('.affine-drag-handle-grabber')
                };
              });
            })()"""
        )
        handle_detail = evaluate(
            """(() => {
              const widget = document.querySelector('affine-drag-handle-widget');
              const container = document.querySelector('.affine-drag-handle-container');
              const grabber = document.querySelector('.affine-drag-handle-grabber');
              const describe = el => el ? (() => {
                const rect = el.getBoundingClientRect();
                const style = getComputedStyle(el);
                return {display: style.display, visibility: style.visibility, opacity: style.opacity, x: rect.x, y: rect.y, width: rect.width, height: rect.height};
              })() : null;
              return {
                widgetHTML: widget?.outerHTML?.slice(0, 1000),
                widgetShadow: widget?.shadowRoot?.innerHTML?.slice(0, 1000),
                container: describe(container),
                grabber: describe(grabber),
                portalHandles: [...document.querySelectorAll('body > *')]
                  .filter(el => el.className?.toString().includes('drag'))
                  .map(el => ({tag: el.tagName, cls: el.className, display: getComputedStyle(el).display}))
              };
            })()"""
        )
        print("DRAG_HANDLE", json.dumps(handles, ensure_ascii=False))
        print("DRAG_DETAIL", json.dumps(handle_detail, ensure_ascii=False)[:2500])

        exceptions = [
            event for event in events if event.get("method") == "Runtime.exceptionThrown"
        ]
        print("EXCEPTIONS", len(exceptions))
        for event in exceptions[:3]:
            print(json.dumps(event, ensure_ascii=False)[:500])

        ws.close()
    finally:
        subprocess.run(
            ["taskkill", "/PID", str(chrome.pid), "/T", "/F"], capture_output=True
        )


if __name__ == "__main__":
    main()
