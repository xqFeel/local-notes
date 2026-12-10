"""Inspect the BlockSuite lab page via CDP."""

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
PORT = 9335

sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def main() -> None:
    profile = tempfile.mkdtemp(prefix="bs-chrome-")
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
            return result.get("result", {}).get("value")

        call("Page.enable")
        call("Runtime.enable")
        call("Page.navigate", {"url": FRONT + "/bs-lab"})

        for _ in range(80):
            try:
                if evaluate("!!document.querySelector('#bs-markdown-output')"):
                    break
            except Exception:
                pass
            time.sleep(0.5)
        time.sleep(3.0)

        data = evaluate(
            """({
              status: document.querySelector('.bs-lab-status')?.textContent || '',
              defined: !!customElements.get('affine-editor-container'),
              containers: document.querySelectorAll('affine-editor-container').length,
              blockIds: document.querySelectorAll('[data-block-id]').length,
              tables: document.querySelectorAll('table').length,
              checkboxes: document.querySelectorAll('input[type="checkbox"]').length,
              images: [...document.images].map(i => i.src).slice(0, 5),
              bodyText: document.body.innerText.slice(0, 1200),
              output: (document.querySelector('#bs-markdown-output')?.textContent || '').slice(0, 600)
            })"""
        )
        print(json.dumps(data, ensure_ascii=False, indent=2))

        exceptions = [
            event for event in events if event.get("method") == "Runtime.exceptionThrown"
        ]
        print("EXCEPTIONS", len(exceptions))
        for event in exceptions[:5]:
            details = event.get("params", {}).get("exceptionDetails", {})
            print(json.dumps(details, ensure_ascii=False)[:700])

        ws.close()
    finally:
        subprocess.run(
            ["taskkill", "/PID", str(chrome.pid), "/T", "/F"], capture_output=True
        )


if __name__ == "__main__":
    main()
