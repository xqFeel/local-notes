"""Verify the stock AFFiNE code block toolbar (language picker) via CDP."""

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

FRONT = "http://127.0.0.1:5173"
API = "http://127.0.0.1:8788/api"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PORT = 9350
DOC = "_code-lang-test.md"
SOURCE = """# Code

普通段落。

```mermaid
flowchart LR
  A --> B
```
"""

sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def api(method: str, path: str, payload: dict[str, Any] | None = None) -> Any:
    data = None if payload is None else json.dumps(payload).encode()
    request = urllib.request.Request(
        API + path, data=data, headers={"Content-Type": "application/json"}, method=method
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            body = response.read().decode()
            return json.loads(body) if body else None
    except urllib.error.HTTPError as error:
        return {"error": error.read().decode(), "status": error.code}


def main() -> None:
    api("DELETE", f"/files?path={DOC}")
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
            f"--user-data-dir={tempfile.mkdtemp(prefix='bs-code-')}",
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
                with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json/list", timeout=2) as response:
                    targets = json.load(response)
                pages = [target for target in targets if target.get("type") == "page"]
                if pages:
                    page_ws = pages[0]["webSocketDebuggerUrl"]
                    break
            except Exception:
                pass
            time.sleep(0.25)
        if not page_ws:
            raise SystemExit("devtools not ready")

        ws = connect(page_ws, open_timeout=10)
        counter = 0
        events: list[dict[str, Any]] = []

        def call(method: str, params: dict[str, Any] | None = None, timeout: float = 60) -> dict:
            nonlocal counter
            counter += 1
            message_id = counter
            ws.send(json.dumps({"id": message_id, "method": method, "params": params or {}}))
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
        call("Page.navigate", {"url": f"{FRONT}/doc/{DOC}"})
        for _ in range(160):
            if evaluate("!!document.querySelector('editor-host') && !!document.querySelector('affine-code')"):
                break
            time.sleep(0.5)
        time.sleep(2.5)

        print(
            "NATIVE_BLOCK",
            json.dumps(
                evaluate(
                    """(() => {
                      const code = document.querySelector('affine-code');
                      const host = document.querySelector('editor-host');
                      return {
                        code: !!code,
                        language: code?.model?.props?.language ?? null,
                        customToolbar: !!document.querySelector('.bs-code-toolbar'),
                        customPreview: !!document.querySelector('.bs-code-preview-loading, .bs-code-preview-empty, .bs-code-preview-error'),
                        children: [...(code?.children || [])].map(el => ({tag: el.tagName, cls: String(el.className).slice(0, 80)})),
                        widgets: code?.querySelectorAll('affine-code-toolbar-widget').length ?? 0,
                        widgetInDoc: document.querySelectorAll('affine-code-toolbar-widget').length,
                        toolbarDefined: !!customElements.get('affine-code-toolbar'),
                        selection: (() => {
                          try {
                            const sel = host?.std?.selection;
                            const text = sel?.find?.({type: 'text'});
                            return text ? {blockId: text.blockId, from: text.from?.length ?? 0, to: text.to ? (text.to.length ?? -1) : null} : null;
                          } catch (error) { return 'err'; }
                        })()
                      };
                    })()"""
                ),
                ensure_ascii=False,
            ),
        )

        code_rect = evaluate(
            """(() => {
              const code = document.querySelector('affine-code');
              if (!code) return null;
              const rect = code.getBoundingClientRect();
              return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
            })()"""
        )
        if code_rect:
            call(
                "Input.dispatchMouseEvent",
                {"type": "mouseMoved", "x": code_rect["x"], "y": code_rect["y"]},
            )
            evaluate(
                """(() => {
                  const el = document.querySelector('affine-code');
                  if (!el) return;
                  const rect = el.getBoundingClientRect();
                  const x = rect.x + rect.width / 2;
                  const y = rect.y + rect.height / 2;
                  for (const type of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointermove', 'mousemove']) {
                    el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, {
                      bubbles: type.endsWith('over') || type.endsWith('move'), clientX: x, clientY: y
                    }));
                  }
                })()"""
            )
            time.sleep(1.5)

        print(
            "AFTER_HOVER",
            json.dumps(
                evaluate(
                    """(() => {
                      const code = document.querySelector('affine-code');
                      const host = document.querySelector('editor-host');
                      return {
                        rect: code ? (() => { const r = code.getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height}; })() : null,
                        children: [...(code?.children || [])].map(el => ({tag: el.tagName, cls: String(el.className).slice(0, 80)})),
                        widgets: code?.querySelectorAll('affine-code-toolbar-widget').length ?? 0,
                        bars: document.querySelectorAll('affine-code-toolbar').length,
                        portals: [...(code?.querySelectorAll('.blocksuite-portal') || [])].map(el => ({
                          html: (el.innerHTML || '').slice(0, 1200),
                          shadow: (el.shadowRoot?.innerHTML || '').slice(0, 1200),
                          text: (el.textContent || '').trim().slice(0, 300)
                        })),
                        selection: (() => {
                          try {
                            const sel = host?.std?.selection;
                            const text = sel?.find?.({type: 'text'});
                            return text ? {blockId: text.blockId, from: text.from?.length ?? 0, to: text.to ? (text.to.length ?? -1) : null} : null;
                          } catch (error) { return 'err'; }
                        })()
                      };
                    })()"""
                ),
                ensure_ascii=False,
            ),
        )

        toolbar = evaluate(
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
              const bars = deepAll(document.querySelector('affine-code'), 'affine-code-toolbar');
              const bar = bars[0];
              return {
                count: bars.length,
                text: (bar?.shadowRoot?.textContent || bar?.textContent || '').trim().slice(0, 300),
                html: (bar?.outerHTML || '').slice(0, 500),
                shadow: bar ? String(bar.shadowRoot) : null,
                shadowHtml: (bar?.shadowRoot?.innerHTML || '').slice(0, 1200),
                hasContext: !!bar?.context,
                groups: { primary: bar?.primaryGroups?.length ?? null, more: bar?.moreGroups?.length ?? null },
                buttons: deepAll(bar || document, 'button')
                  .map(el => ({text: el.textContent.trim().slice(0, 60), aria: el.getAttribute('aria-label')})),
                hasLangButton: deepAll(bar || document, 'language-list-button').length > 0,
                hasPreviewButton: deepAll(bar || document, 'preview-button').length > 0,
                previewShadow: (deepAll(bar || document, 'preview-button')[0]?.shadowRoot?.innerHTML || '').slice(0, 800)
              };
            })()"""
        )
        print("CODE_TOOLBAR", json.dumps(toolbar, ensure_ascii=False))

        preview_clicked = evaluate(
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
              const bar = deepAll(document.querySelector('affine-code'), 'affine-code-toolbar')[0];
              const preview = deepAll(bar || document, 'preview-button')[0];
              const buttons = [...(preview?.shadowRoot?.querySelectorAll('.toggle-button') || [])];
              const target = buttons.find(el => el.textContent.trim() === 'Preview');
              if (!target) return {clicked: false, buttons: buttons.map(el => el.textContent.trim())};
              target.click();
              return {clicked: true, buttons: buttons.map(el => el.textContent.trim())};
            })()"""
        )
        print("PREVIEW_CLICK", json.dumps(preview_clicked, ensure_ascii=False))
        time.sleep(5.0)
        preview_state = evaluate(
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
              const component = deepAll(code || document, 'mermaid-code-preview')[0];
              return {
                preview: code?.model?.props?.preview ?? null,
                richDisplay: code?.querySelector('rich-text')?.style.display || '',
                previewDisplay: preview?.style.display || '',
                component: !!component,
                svg: deepAll(component || preview || document, 'svg').length > 0,
                status: (component?.shadowRoot?.textContent || '').trim().slice(0, 120)
              };
            })()"""
        )
        print("PREVIEW_STATE", json.dumps(preview_state, ensure_ascii=False))

        code_clicked = evaluate(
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
              const bar = deepAll(document.querySelector('affine-code'), 'affine-code-toolbar')[0];
              const preview = deepAll(bar || document, 'preview-button')[0];
              const target = [...(preview?.shadowRoot?.querySelectorAll('.toggle-button') || [])]
                .find(el => el.textContent.trim() === 'Code');
              if (!target) return false;
              target.click();
              return true;
            })()"""
        )
        time.sleep(1.2)
        code_state = evaluate(
            """(() => {
              const code = document.querySelector('affine-code');
              return {
                preview: code?.model?.props?.preview ?? null,
                richDisplay: code?.querySelector('rich-text')?.style.display || '',
                previewDisplay: code?.querySelector('.affine-code-block-preview')?.style.display || ''
              };
            })()"""
        )
        print("CODE_STATE", json.dumps({"clicked": code_clicked, **code_state}, ensure_ascii=False))

        clicked = evaluate(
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
              const bar = deepAll(document.querySelector('affine-code'), 'affine-code-toolbar')[0];
              const lang = deepAll(bar || document, 'language-list-button')[0];
              if (!lang) return {ok: false, reason: 'no-lang'};
              document.querySelector('.bs-editor-host')?.dispatchEvent(
                new PointerEvent('pointerdown', {bubbles: true, composed: true})
              );
              const icon = lang.shadowRoot?.querySelector('icon-button.lang-button');
              (icon || lang).click();
              return {
                ok: true,
                langShadow: (lang.shadowRoot?.innerHTML || '').slice(0, 800),
                target: (icon || lang).tagName,
                blockComponent: !!lang.blockComponent,
                langText: lang.textContent.trim()
              };
            })()"""
        )
        time.sleep(1.2)
        menu = evaluate(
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
              const lists = deepAll(document.body, 'affine-filterable-list');
              const list = lists[lists.length - 1];
              const items = list ? deepAll(list, '.filterable-item') : [];
              return {
                clicked: %s,
                open: !!list,
                count: items.length,
                labels: items.slice(0, 8).map(el => el.textContent.trim().slice(0, 40))
              };
            })()"""
            % json.dumps(clicked)
        )
        print("LANG_MENU", json.dumps(menu, ensure_ascii=False))

        selected = evaluate(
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
              const lists = deepAll(document.body, 'affine-filterable-list');
              const list = lists[lists.length - 1];
              const items = list ? deepAll(list, '.filterable-item') : [];
              const target = items.find(el => /^python$/i.test(el.textContent.trim())) || items.find(el => /python/i.test(el.textContent));
              if (!target) return null;
              const button = deepAll(target, 'button')[0];
              (button || target).click();
              return target.textContent.trim();
            })()"""
        )
        time.sleep(2.0)
        after = evaluate(
            """(() => {
              const code = document.querySelector('affine-code');
              const bar = document.querySelector('affine-code-toolbar');
              return {
                language: code?.model?.props?.language ?? null,
                signal: code?.model?.props?.language$?.value ?? null,
                toolbarText: bar?.textContent?.trim().slice(0, 200) ?? null,
                menuOpen: document.querySelectorAll('affine-filterable-list').length
              };
            })()"""
        )
        print("LANG_SELECT", json.dumps({"selected": selected, **after}, ensure_ascii=False))

        autosave_state = evaluate(
            """(() => {
              const toggle = document.querySelector('.doc-toggle input');
              const save = [...document.querySelectorAll('.doc-toolbar button')]
                .find(el => el.textContent.trim() === '保存');
              return {autosave: toggle?.checked ?? null, saveEnabled: !!save && !save.disabled, status: document.querySelector('.doc-status')?.textContent?.trim() ?? null};
            })()"""
        )
        save_clicked = evaluate(
            """(() => {
              const save = [...document.querySelectorAll('.doc-toolbar button')]
                .find(el => el.textContent.trim() === '保存');
              if (!save || save.disabled) return false;
              save.click();
              return true;
            })()"""
        )
        time.sleep(1.8)
        print("AUTOSAVE_AND_SAVE", json.dumps({"before": autosave_state, "clicked": save_clicked}, ensure_ascii=False))

        saved = api("GET", f"/files/content?path={DOC}")
        content = saved.get("content", "") if isinstance(saved, dict) else ""
        print("SAVED_FENCE", [line for line in content.splitlines() if line.startswith("```")][:2])

        exceptions = [event for event in events if event.get("method") == "Runtime.exceptionThrown"]
        print("EXCEPTIONS", len(exceptions))
        for exception in exceptions[:3]:
            print("EXC", json.dumps(exception, ensure_ascii=False)[:1200])
        ws.close()
    finally:
        subprocess.run(["taskkill", "/PID", str(chrome.pid), "/T", "/F"], capture_output=True)
        api("DELETE", f"/files?path={DOC}")


if __name__ == "__main__":
    main()
