"""
Подключает бота к Cloudflare Worker (или отключает обратно).

  python worker/setup_webhook.py https://имя.ник.workers.dev   — подключить облачного бота
  python worker/setup_webhook.py status                          — посмотреть, что подключено
  python worker/setup_webhook.py off                             — отключить (вернуть бота на компьютер)

Токен берётся из .env и никуда не печатается.
"""

import hashlib
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def token_from_env():
    for line in (ROOT / ".env").read_text(encoding="utf-8-sig").splitlines():
        if line.strip().startswith("TOKEN="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("В .env нет TOKEN.")


TOKEN = token_from_env()


def call(method, **params):
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{TOKEN}/{method}",
        data=json.dumps(params).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            result = json.load(resp)
    except urllib.error.HTTPError as e:
        result = json.load(e)
    if not result.get("ok"):
        raise SystemExit(f"{method}: {result.get('description')}")
    return result["result"]


def status():
    info = call("getWebhookInfo")
    url = info.get("url") or "(нет — бот работает с компьютера)"
    print("Вебхук:", url)
    print("Ждут доставки:", info.get("pending_update_count", 0))
    if info.get("last_error_message"):
        print("Последняя ошибка:", info["last_error_message"])


arg = sys.argv[1] if len(sys.argv) > 1 else "status"
if arg == "status":
    status()
elif arg == "off":
    call("deleteWebhook", drop_pending_updates=False)
    print("Вебхук отключён. Теперь можно снова запускать bot.py на компьютере.")
elif arg.startswith("https://"):
    # Тот же секрет считает worker.js — так Worker узнаёт, что запрос пришёл от Telegram.
    secret = hashlib.sha256(("lvsr-webhook:" + TOKEN).encode("utf-8")).hexdigest()[:48]
    call("setWebhook", url=arg.rstrip("/") + "/", secret_token=secret,
         allowed_updates=["message"], drop_pending_updates=True)
    print("Готово, бот подключён к облаку.")
    status()
else:
    raise SystemExit(__doc__)
