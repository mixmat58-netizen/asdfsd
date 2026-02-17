import ctypes
import json
import multiprocessing
import os
import re
import threading
import time
from pathlib import Path

import tkinter as tk
from tkinter import messagebox, simpledialog

import webview


TITLE = 'okmess'
DEFAULT_WIDTH = 1280
DEFAULT_HEIGHT = 850
DEFAULT_URL = 'https://localhost:5000'
URL_RE = re.compile(r'^https?://', re.IGNORECASE)
VK_F11 = 0x7A
DWMWA_USE_IMMERSIVE_DARK_MODE = 20
DWMWA_USE_IMMERSIVE_DARK_MODE_OLD = 19
DWMWA_CAPTION_COLOR = 35
DWMWA_TEXT_COLOR = 36


def app_config_dir() -> Path:
    base = os.environ.get('APPDATA') or str(Path.home())
    p = Path(base) / 'okmess'
    p.mkdir(parents=True, exist_ok=True)
    return p


def config_path() -> Path:
    return app_config_dir() / 'launcher.json'


def load_saved_url() -> str:
    p = config_path()
    if not p.exists():
        return ''
    try:
        data = json.loads(p.read_text(encoding='utf-8'))
        return str(data.get('server_url', '')).strip()
    except Exception:
        return ''


def save_url(url: str) -> None:
    p = config_path()
    p.write_text(json.dumps({'server_url': url}, ensure_ascii=False, indent=2), encoding='utf-8')


def normalize_url(raw: str) -> str:
    u = (raw or '').strip()
    if not u:
        return ''
    if not URL_RE.match(u):
        u = 'https://' + u
    return u.rstrip('/')


def ask_server_url(initial: str) -> str:
    root = tk.Tk()
    root.withdraw()
    try:
        while True:
            entered = simpledialog.askstring(
                TITLE,
                'Введите адрес сервера (http:// или https://):',
                initialvalue=initial or DEFAULT_URL,
                parent=root,
            )
            if entered is None:
                raise SystemExit(0)
            url = normalize_url(entered)
            if URL_RE.match(url):
                return url
            messagebox.showerror(TITLE, 'Неверный адрес. Укажите http:// или https://')
    finally:
        root.destroy()


def resolve_server_url() -> str:
    env_url = normalize_url(os.environ.get('OKMESS_SERVER_URL', ''))
    if env_url:
        save_url(env_url)
        return env_url
    saved = normalize_url(load_saved_url())
    if saved:
        return saved
    chosen = ask_server_url(saved or DEFAULT_URL)
    save_url(chosen)
    return chosen


def _try_hwnd(window) -> int:
    native = getattr(window, 'native', None)
    candidates = [
        getattr(native, 'Handle', None),
        getattr(native, 'handle', None),
        getattr(native, 'hwnd', None),
        getattr(window, 'hwnd', None),
    ]
    for v in candidates:
        if isinstance(v, int) and v:
            return v
        if hasattr(v, 'ToInt64'):
            try:
                iv = int(v.ToInt64())
                if iv:
                    return iv
            except Exception:
                pass
    try:
        hwnd = ctypes.windll.user32.FindWindowW(None, TITLE)
        return int(hwnd or 0)
    except Exception:
        return 0


def _apply_windows_title_theme(window) -> None:
    if os.name != 'nt':
        return
    hwnd = _try_hwnd(window)
    if not hwnd:
        return
    try:
        dark = ctypes.c_int(1)
        dwm = ctypes.windll.dwmapi
        size_i = ctypes.sizeof(dark)
        for attr in (DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_USE_IMMERSIVE_DARK_MODE_OLD):
            try:
                dwm.DwmSetWindowAttribute(hwnd, attr, ctypes.byref(dark), size_i)
            except Exception:
                pass
        caption_color = ctypes.c_uint32(0x001B140F)  # #0f141b in COLORREF
        text_color = ctypes.c_uint32(0x00F6EEF0)  # #f0eef6 in COLORREF
        size_c = ctypes.sizeof(caption_color)
        try:
            dwm.DwmSetWindowAttribute(hwnd, DWMWA_CAPTION_COLOR, ctypes.byref(caption_color), size_c)
        except Exception:
            pass
        try:
            dwm.DwmSetWindowAttribute(hwnd, DWMWA_TEXT_COLOR, ctypes.byref(text_color), size_c)
        except Exception:
            pass
    except Exception:
        return


def _start_f11_hotkey(window) -> None:
    if os.name != 'nt':
        return
    stop_event = threading.Event()
    try:
        window.events.closed += lambda: stop_event.set()
    except Exception:
        pass

    def loop() -> None:
        pressed_prev = False
        while not stop_event.is_set():
            try:
                pressed = bool(ctypes.windll.user32.GetAsyncKeyState(VK_F11) & 0x8000)
                if pressed and not pressed_prev:
                    window.toggle_fullscreen()
                pressed_prev = pressed
            except Exception:
                pass
            time.sleep(0.05)

    threading.Thread(target=loop, daemon=True).start()


def run() -> None:
    server_url = resolve_server_url()
    window = webview.create_window(
        TITLE,
        url=server_url,
        width=DEFAULT_WIDTH,
        height=DEFAULT_HEIGHT,
        min_size=(1000, 700),
        background_color='#0f141b',
    )

    def on_start(win) -> None:
        _apply_windows_title_theme(win)
        _start_f11_hotkey(win)

    webview.start(
        on_start,
        args=(window,),
        gui='edgechromium',
        debug=False,
        private_mode=False,
        storage_path=str(app_config_dir()),
    )


if __name__ == '__main__':
    multiprocessing.freeze_support()
    run()
