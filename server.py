"""MOKO — локальний сервер демо-сайту.

Роздає статичні файли та надає API:
  GET    /api/health             стан сервера (чи налаштовано SMTP)
  POST   /api/register           реєстрація  {name, email, company, password, remember}
  POST   /api/login              вхід        {email, password, remember}
  POST   /api/logout             вихід
  GET    /api/me                 поточний користувач
  PATCH  /api/me                 оновити профіль {name, company}
  POST   /api/password           змінити пароль {current, next}
  GET    /api/state              обране й чернетка брифу
  PUT    /api/state              зберегти {favorites?, draft?}
  GET    /api/briefs             надіслані брифи
  POST   /api/briefs             надіслати бриф (і лист агенції, якщо налаштовано SMTP)
  DELETE /api/briefs/<id>        видалити бриф
  POST   /lead                   коротка заявка з контактів (лише з SMTP)

Дані — у data/moko.sqlite3 (створюється автоматично). Паролі — PBKDF2-HMAC-SHA256,
600 000 ітерацій, сіль 16 байт. Сесія — випадковий токен у HttpOnly-cookie, у базі зберігається
лише його HMAC-SHA256 (ключ — SESSION_SECRET).

Налаштування — у файлі .env у корені (або env/.env), див. .env.example.
Змінні середовища системи мають пріоритет над .env.

Запуск:  cp .env.example .env && python3 server.py   → http://127.0.0.1:8765/
"""

import hashlib
import hmac
import json
import os
import re
import secrets
import smtplib
import sqlite3
import ssl
import threading
import time
import uuid
from datetime import datetime, timezone
from email.message import EmailMessage
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from contextlib import contextmanager

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
DB_PATH = DATA_DIR / "moko.sqlite3"

_ENV_LINE = re.compile(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$")


def parse_env_file(path):
    """Мінімальний парсер .env: коментарі, export, лапки '...' і "..." (з \\n, \\", \\\\ у подвійних)."""
    values = {}
    try:
        lines = Path(path).read_text(encoding="utf-8-sig").splitlines()
    except (FileNotFoundError, IsADirectoryError):
        return values
    for raw in lines:
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        m = _ENV_LINE.match(raw)
        if not m:
            continue
        key, val = m.group(1), m.group(2).strip()
        if val[:1] in ("'", '"'):
            q = val[0]
            end = 1
            while end < len(val):
                if q == '"' and val[end] == "\\":
                    end += 2
                    continue
                if val[end] == q:
                    break
                end += 1
            body = val[1:end]
            if q == '"':
                body = re.sub(r"\\(.)", lambda mm: {"n": "\n", "t": "\t"}.get(mm.group(1), mm.group(1)), body)
            val = body
        else:
            val = re.split(r"\s+#", val, maxsplit=1)[0].strip()  # коментар у кінці рядка
        values[key] = val
    return values


def load_env():
    """Порядок пріоритету: системне середовище > .env > env/.env."""
    merged = {}
    for candidate in (ROOT / "env" / ".env", ROOT / ".env"):
        merged.update(parse_env_file(candidate))
    merged.update(os.environ)
    return merged


ENV = load_env()
APP_ENV = ENV.get("APP_ENV", "development").strip().lower()
PRODUCTION = APP_ENV == "production"
SMTP_PORT = int(ENV.get("SMTP_PORT") or 465)
SMTP_LIVE = all(ENV.get(k) for k in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_TO"))
SECURE_COOKIE = PRODUCTION or ENV.get("COOKIE_SECURE") == "1"
ALLOWED_ORIGINS = {o.strip().rstrip("/") for o in ENV.get("FRONTEND_ORIGIN", "").split(",") if o.strip()}
OAUTH_CONFIGURED = {"google": bool(ENV.get("GOOGLE_CLIENT_ID")), "github": bool(ENV.get("GITHUB_CLIENT_ID"))}

_secret = ENV.get("SESSION_SECRET", "")
if PRODUCTION and (len(_secret) < 32 or _secret.startswith("change-me")):
    raise SystemExit("APP_ENV=production: задайте SESSION_SECRET (щонайменше 32 випадкові символи) у .env")
if not _secret:
    _secret = secrets.token_hex(32)
    print("Увага: SESSION_SECRET не задано — згенеровано тимчасовий, сесії скинуться після перезапуску.")
SESSION_SECRET = _secret.encode("utf-8")
del _secret

PBKDF2_ITERATIONS = 600_000
SESSION_COOKIE = "moko_session"
SESSION_LONG = 30 * 24 * 3600  # «Запам'ятати мене»
SESSION_SHORT = 12 * 3600
MAX_BODY = 16_000

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$")
SLUG_RE = re.compile(r"^[a-z0-9-]{1,40}$")
LETTER_RE = re.compile(r"[A-Za-zА-Яа-яІіЇїЄєҐґ]")

STATIC_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".png": "image/png",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
}
STATIC_DIRS = ("assets", "css", "js")
ROOT_FILES = {"index.html", "404.html", "robots.txt"}  # усе інше в корені (.env, server.py, README…) недоступне
STATIC_PAGES = {"", "home", "index", "cases", "services", "about", "faq", "contact", "brief", "account"}


def known_slugs():
    """Slug-и кейсів і послуг з js/data.js — щоб для невідомого ?page= віддати справжній 404."""
    try:
        return set(re.findall(r'"slug":\s*"([a-z0-9-]+)"', (ROOT / "js" / "data.js").read_text(encoding="utf-8")))
    except OSError:
        return set()


VALID_PAGES = STATIC_PAGES | known_slugs()

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), interest-cohort=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Content-Security-Policy": (
        "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net https://unpkg.com; "
        "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; "
        "connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    ),
}
if PRODUCTION:
    SECURITY_HEADERS["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

BRIEF_LIMITS = {"brand": 80, "aud": 180, "goal": 680, "terms": 130}


class ApiError(Exception):
    def __init__(self, status, message, field=None):
        super().__init__(message)
        self.status, self.message, self.field = status, message, field


# ---------- база даних ----------
def db():
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def transaction():
    """Підключення на один запит: коміт при успіху, відкат при помилці, завжди закриття."""
    conn = db()
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def init_db():
    DATA_DIR.mkdir(exist_ok=True)
    with transaction() as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
              id TEXT PRIMARY KEY,
              email TEXT NOT NULL UNIQUE COLLATE NOCASE,
              name TEXT NOT NULL,
              company TEXT NOT NULL DEFAULT '',
              pw_salt BLOB NOT NULL,
              pw_hash BLOB NOT NULL,
              pw_iter INTEGER NOT NULL,
              created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
              token_hash TEXT PRIMARY KEY,
              user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS user_state (
              user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
              favorites TEXT NOT NULL DEFAULT '[]',
              draft TEXT,
              updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS briefs (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              data TEXT NOT NULL,
              status TEXT NOT NULL,
              created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS briefs_user ON briefs(user_id, created_at);
            """
        )
        conn.execute("DELETE FROM sessions WHERE expires_at < ?", (int(time.time()),))


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def hash_password(password, salt=None, iterations=PBKDF2_ITERATIONS):
    salt = salt or secrets.token_bytes(16)
    return salt, hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations), iterations


def token_digest(token):
    """У базі зберігається не токен сесії, а HMAC-SHA256(SESSION_SECRET, токен)."""
    return hmac.new(SESSION_SECRET, token.encode("utf-8"), hashlib.sha256).hexdigest()


def public_user(row):
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "company": row["company"],
        "createdAt": row["created_at"],
    }


# ---------- обмеження спроб входу ----------
_attempts = {}
_attempts_lock = threading.Lock()


def too_many_attempts(key, limit=6, window=300):
    with _attempts_lock:
        now = time.time()
        recent = [t for t in _attempts.get(key, []) if now - t < window]
        _attempts[key] = recent
        return len(recent) >= limit


def note_failure(key):
    with _attempts_lock:
        _attempts.setdefault(key, []).append(time.time())


# ---------- перевірка вхідних даних ----------
def text(data, key, limit, required=False, label="Поле"):
    value = data.get(key, "")
    if not isinstance(value, str):
        raise ApiError(400, f"{label}: неправильний формат.", key)
    value = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", value).strip()
    if required and not value:
        raise ApiError(400, f"{label}: заповніть поле.", key)
    if len(value) > limit:
        raise ApiError(400, f"{label}: до {limit} символів.", key)
    return value


def check_email(value):
    if not value or len(value) > 160 or not EMAIL_RE.match(value):
        raise ApiError(400, "Перевірте email — він має виглядати як name@company.com.", "email")
    return value.lower()


def check_new_password(pw, field="password"):
    if not isinstance(pw, str) or len(pw) < 8:
        raise ApiError(400, "Пароль має містити щонайменше 8 символів.", field)
    if len(pw) > 128:
        raise ApiError(400, "Пароль задовгий — до 128 символів.", field)
    if not LETTER_RE.search(pw) or not re.search(r"\d", pw):
        raise ApiError(400, "Додайте до пароля і літери, і цифри.", field)
    return pw


def send_mail(subject, body, reply_to=None):
    if not SMTP_LIVE:
        return False
    msg = EmailMessage()
    msg["From"], msg["To"] = ENV["SMTP_USER"], ENV["MAIL_TO"]
    if reply_to:
        msg["Reply-To"] = reply_to
    msg["Subject"] = re.sub(r"[\r\n\t]+", " ", subject)[:200]  # без переносів — захист від підміни заголовків
    msg.set_content(body)
    try:
        ctx = ssl.create_default_context()
        if SMTP_PORT == 465:
            smtp = smtplib.SMTP_SSL(ENV["SMTP_HOST"], SMTP_PORT, context=ctx, timeout=12)
        else:  # 587 тощо — STARTTLS
            smtp = smtplib.SMTP(ENV["SMTP_HOST"], SMTP_PORT, timeout=12)
            smtp.starttls(context=ctx)
        with smtp:
            smtp.login(ENV["SMTP_USER"], ENV["SMTP_PASSWORD"])
            smtp.send_message(msg)
        return True
    except (OSError, smtplib.SMTPException):
        return False


def brief_text(d):
    v = lambda x: (x or "").strip() or "Уточнимо разом"  # noqa: E731
    return "\n\n".join(
        [
            "Бренд — " + v(d.get("brand")),
            "Аудиторія — " + v(d.get("aud")),
            "Напрями — " + (", ".join(d.get("services") or []) or "Потрібна порада"),
            "Мета — " + v(d.get("goal")),
            "Терміни та бюджет — " + v(d.get("terms")),
        ]
    )


# ---------- HTTP ----------
class Site(BaseHTTPRequestHandler):
    server_version = "MOKO/2.0"
    sys_version = ""

    def log_message(self, fmt, *args):  # коротший журнал без тіла запитів
        print(f"{self.address_string()} {fmt % args}")

    # --- відповіді ---
    def send(self, status, body=b"", ctype="text/plain; charset=utf-8", headers=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in SECURITY_HEADERS.items():
            self.send_header(k, v)
        for k, v in (headers or {}).items():
            if isinstance(v, list):
                for item in v:
                    self.send_header(k, item)
            else:
                self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, status, payload, headers=None):
        h = {"Cache-Control": "no-store"}
        h.update(headers or {})
        self.send(status, json.dumps(payload, ensure_ascii=False).encode(), "application/json; charset=utf-8", h)

    # --- статичні файли ---
    def not_found(self):
        """Справжній HTTP 404 з HTML-сторінкою в стилі сайту."""
        page = ROOT / "404.html"
        body = page.read_bytes() if page.is_file() else b"<!doctype html><title>404</title><h1>404</h1>"
        self.send(404, body, "text/html; charset=utf-8", {"Cache-Control": "no-cache"})

    def resolve_static(self, path):
        """Шлях до дозволеного файлу або None. Блокує .env, server.py, приховані файли, data/ тощо."""
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        parts = rel.split("/")
        if any(p.startswith(".") or p in ("", "..") for p in parts):
            return None
        if len(parts) == 1 and rel not in ROOT_FILES:
            return None
        if len(parts) > 1 and parts[0] not in STATIC_DIRS:
            return None
        target = (ROOT / rel).resolve()
        if ROOT not in target.parents or not target.is_file() or target.suffix.lower() not in STATIC_TYPES:
            return None
        return target

    def serve_static(self, path, query=""):
        target = self.resolve_static(path)
        if not target:
            return self.not_found()
        status = 404 if target.name == "404.html" else 200
        if target.name == "index.html":
            page = (dict(p.split("=", 1) for p in query.split("&") if "=" in p).get("page") or "").lower()
            if page not in VALID_PAGES:
                status = 404  # клієнт покаже сторінку 404, а пошуковик отримає справжній код
        cache = "no-cache" if target.suffix in (".html", ".js", ".css", ".txt") else "public, max-age=604800"
        self.send(status, target.read_bytes(), STATIC_TYPES[target.suffix.lower()], {"Cache-Control": cache})

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        path, _, query = self.path.partition("?")
        if path == "/mode":  # сумісність зі старою версією
            return self.json(200, {"live": SMTP_LIVE})
        if path.startswith("/api/"):
            return self.api("GET", path)
        self.serve_static(path, query)

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path == "/lead":
            return self.lead()
        if path.startswith("/api/"):
            return self.api("POST", path)
        self.not_found()

    def do_PUT(self):
        path = self.path.split("?", 1)[0]
        if not path.startswith("/api/"):
            return self.send(405, b"Method not allowed", headers={"Allow": "GET, HEAD, POST"})
        self.api("PUT", path)

    def do_PATCH(self):
        path = self.path.split("?", 1)[0]
        if not path.startswith("/api/"):
            return self.send(405, b"Method not allowed", headers={"Allow": "GET, HEAD, POST"})
        self.api("PATCH", path)

    def do_DELETE(self):
        path = self.path.split("?", 1)[0]
        if not path.startswith("/api/"):
            return self.send(405, b"Method not allowed", headers={"Allow": "GET, HEAD, POST"})
        self.api("DELETE", path)

    # --- допоміжне ---
    def read_json(self):
        if self.headers.get_content_type() != "application/json":
            raise ApiError(415, "Очікується JSON.")
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ApiError(400, "Неправильний запит.")
        if not 0 < size <= MAX_BODY:
            raise ApiError(413, "Запит завеликий.")
        try:
            data = json.loads(self.rfile.read(size))
        except (ValueError, UnicodeDecodeError):
            raise ApiError(400, "Неправильний JSON.")
        if not isinstance(data, dict):
            raise ApiError(400, "Неправильний запит.")
        return data

    def same_origin(self):
        """Захист від CSRF: змінювати дані можна лише зі сторінок цього сайту або з FRONTEND_ORIGIN."""
        origin = (self.headers.get("Origin") or "").rstrip("/")
        if not origin:
            return not PRODUCTION  # у production браузерний запит без Origin відхиляємо
        host = self.headers.get("Host", "")
        return origin in (f"http://{host}", f"https://{host}") or origin in ALLOWED_ORIGINS

    def token(self):
        raw = self.headers.get("Cookie")
        if not raw:
            return None
        jar = cookies.SimpleCookie()
        try:
            jar.load(raw)
        except cookies.CookieError:
            return None
        m = jar.get(SESSION_COOKIE)
        return m.value if m else None

    def current_user(self, conn):
        tok = self.token()
        if not tok:
            return None
        row = conn.execute(
            "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
            (token_digest(tok), int(time.time())),
        ).fetchone()
        return row

    def require_user(self, conn):
        user = self.current_user(conn)
        if not user:
            raise ApiError(401, "Сесія завершилась. Увійдіть знову.")
        return user

    def session_cookie(self, conn, user_id, remember):
        tok = secrets.token_urlsafe(32)
        ttl = SESSION_LONG if remember else SESSION_SHORT
        conn.execute(
            "INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)",
            (token_digest(tok), user_id, int(time.time()) + ttl),
        )
        parts = [f"{SESSION_COOKIE}={tok}", "Path=/", "HttpOnly", "SameSite=Lax"]
        if remember:
            parts.append(f"Max-Age={ttl}")
        if SECURE_COOKIE:
            parts.append("Secure")
        return "; ".join(parts)

    def clear_cookie(self):
        return f"{SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"

    # --- API ---
    def api(self, method, path):
        """Обробник повертає (статус, json, заголовки); відповідь надсилається вже після коміту."""
        try:
            if method != "GET" and not self.same_origin():
                raise ApiError(403, "Запит з іншого сайту відхилено.")
            with transaction() as conn:
                status, payload, headers = self.dispatch(method, path, conn)
            self.json(status, payload, headers)
        except ApiError as e:
            payload = {"error": e.message}
            if e.field:
                payload["field"] = e.field
            self.json(e.status, payload)
        except sqlite3.Error as e:
            print("DB error:", e)
            self.json(500, {"error": "Помилка бази даних. Спробуйте ще раз."})

    def dispatch(self, method, path, conn):
        route = (method, path)
        if route == ("GET", "/api/health"):
            return 200, {"ok": True, "app": "moko", "smtp": SMTP_LIVE, "oauth": OAUTH_CONFIGURED}, None
        if route == ("POST", "/api/register"):
            return self.register(conn)
        if route == ("POST", "/api/login"):
            return self.login(conn)
        if route == ("POST", "/api/logout"):
            tok = self.token()
            if tok:
                conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_digest(tok),))
            return 200, {"ok": True}, {"Set-Cookie": self.clear_cookie()}
        if route == ("GET", "/api/me"):
            user = self.current_user(conn)
            return 200, {"user": public_user(user) if user else None}, None
        if route == ("PATCH", "/api/me"):
            return self.update_me(conn)
        if route == ("POST", "/api/password"):
            return self.change_password(conn)
        if route == ("GET", "/api/state"):
            return self.get_state(conn)
        if route == ("PUT", "/api/state"):
            return self.put_state(conn)
        if route == ("GET", "/api/briefs"):
            return self.list_briefs(conn)
        if route == ("POST", "/api/briefs"):
            return self.create_brief(conn)
        m = re.fullmatch(r"/api/briefs/([0-9a-f-]{36})", path)
        if method == "DELETE" and m:
            user = self.require_user(conn)
            cur = conn.execute("DELETE FROM briefs WHERE id = ? AND user_id = ?", (m.group(1), user["id"]))
            if not cur.rowcount:
                raise ApiError(404, "Бриф не знайдено.")
            return 200, {"ok": True}, None
        raise ApiError(404, "Not found")

    def register(self, conn):
        data = self.read_json()
        ip = self.client_address[0]
        if too_many_attempts("reg:" + ip, limit=10, window=600):
            raise ApiError(429, "Забагато спроб реєстрації. Спробуйте пізніше.")
        name = text(data, "name", 60, True, "Ім’я")
        if len(name) < 2:
            raise ApiError(400, "Ім’я має містити щонайменше 2 символи.", "name")
        email = check_email(text(data, "email", 160, True, "Email"))
        company = text(data, "company", 80, False, "Компанія")
        password = check_new_password(data.get("password"))
        note_failure("reg:" + ip)  # рахуємо всі спроби реєстрації з IP
        if conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
            raise ApiError(409, "Акаунт із цим email уже існує. Увійдіть або відновіть пароль.", "email")
        salt, digest, it = hash_password(password)
        uid = str(uuid.uuid4())
        conn.execute(
            "INSERT INTO users(id, email, name, company, pw_salt, pw_hash, pw_iter, created_at) VALUES (?,?,?,?,?,?,?,?)",
            (uid, email, name, company, salt, digest, it, now_iso()),
        )
        conn.execute("INSERT INTO user_state(user_id, updated_at) VALUES (?, ?)", (uid, now_iso()))
        cookie = self.session_cookie(conn, uid, bool(data.get("remember", True)))
        user = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        return 201, {"user": public_user(user)}, {"Set-Cookie": cookie}

    def login(self, conn):
        data = self.read_json()
        email = str(data.get("email", "")).strip().lower()
        password = data.get("password")
        key = f"login:{self.client_address[0]}:{email}"
        if too_many_attempts(key):
            raise ApiError(429, "Забагато невдалих спроб. Зачекайте 5 хвилин або відновіть пароль.")
        if not email or not isinstance(password, str) or not password:
            raise ApiError(400, "Вкажіть email і пароль.")
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if row:
            _, digest, _ = hash_password(password, row["pw_salt"], row["pw_iter"])
            ok = hmac.compare_digest(digest, row["pw_hash"])
        else:
            hash_password(password)  # вирівнюємо час відповіді
            ok = False
        if not ok:
            note_failure(key)
            raise ApiError(401, "Невірний email або пароль. Перевірте розкладку та Caps Lock.", "password")
        cookie = self.session_cookie(conn, row["id"], bool(data.get("remember")))
        return 200, {"user": public_user(row)}, {"Set-Cookie": cookie}

    def update_me(self, conn):
        user = self.require_user(conn)
        data = self.read_json()
        name = text(data, "name", 60, True, "Ім’я")
        if len(name) < 2:
            raise ApiError(400, "Ім’я має містити щонайменше 2 символи.", "name")
        company = text(data, "company", 80, False, "Компанія")
        conn.execute("UPDATE users SET name = ?, company = ? WHERE id = ?", (name, company, user["id"]))
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        return 200, {"user": public_user(row)}, None

    def change_password(self, conn):
        user = self.require_user(conn)
        data = self.read_json()
        current = data.get("current")
        key = f"pw:{user['id']}"
        if too_many_attempts(key):
            raise ApiError(429, "Забагато спроб. Зачекайте 5 хвилин.")
        if not isinstance(current, str):
            raise ApiError(400, "Введіть поточний пароль.", "current")
        _, digest, _ = hash_password(current, user["pw_salt"], user["pw_iter"])
        if not hmac.compare_digest(digest, user["pw_hash"]):
            note_failure(key)
            raise ApiError(400, "Поточний пароль введено неправильно.", "current")
        new = check_new_password(data.get("next"), "next")
        salt, digest, it = hash_password(new)
        conn.execute("UPDATE users SET pw_salt = ?, pw_hash = ?, pw_iter = ? WHERE id = ?", (salt, digest, it, user["id"]))
        # завершуємо інші сесії, поточну лишаємо
        tok = self.token()
        conn.execute(
            "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
            (user["id"], token_digest(tok or "")),
        )
        return 200, {"ok": True}, None

    def get_state(self, conn):
        user = self.require_user(conn)
        row = conn.execute("SELECT * FROM user_state WHERE user_id = ?", (user["id"],)).fetchone()
        favorites = json.loads(row["favorites"]) if row else []
        draft = json.loads(row["draft"]) if row and row["draft"] else None
        return 200, {"favorites": favorites, "draft": draft}, None

    def put_state(self, conn):
        user = self.require_user(conn)
        data = self.read_json()
        conn.execute("INSERT OR IGNORE INTO user_state(user_id, updated_at) VALUES (?, ?)", (user["id"], now_iso()))
        if "favorites" in data:
            fav = data["favorites"]
            if not isinstance(fav, list) or len(fav) > 200 or not all(isinstance(s, str) and SLUG_RE.match(s) for s in fav):
                raise ApiError(400, "Неправильний список обраного.")
            conn.execute(
                "UPDATE user_state SET favorites = ?, updated_at = ? WHERE user_id = ?",
                (json.dumps(list(dict.fromkeys(fav))), now_iso(), user["id"]),
            )
        if "draft" in data:
            draft = data["draft"]
            if draft is not None:
                if not isinstance(draft, dict):
                    raise ApiError(400, "Неправильна чернетка.")
                clean = {k: text(draft, k, lim) for k, lim in BRIEF_LIMITS.items()}
                services = draft.get("services") or []
                if not isinstance(services, list) or len(services) > 10 or not all(isinstance(s, str) and len(s) <= 40 for s in services):
                    raise ApiError(400, "Неправильний список напрямів.")
                clean["services"] = services
                step = draft.get("step", 0)
                clean["step"] = step if isinstance(step, int) and 0 <= step <= 2 else 0
                clean["updatedAt"] = str(draft.get("updatedAt") or now_iso())[:40]
                draft = json.dumps(clean, ensure_ascii=False)
            conn.execute("UPDATE user_state SET draft = ?, updated_at = ? WHERE user_id = ?", (draft, now_iso(), user["id"]))
        return 200, {"ok": True}, None

    def list_briefs(self, conn):
        user = self.require_user(conn)
        rows = conn.execute(
            "SELECT * FROM briefs WHERE user_id = ? ORDER BY created_at DESC LIMIT 100", (user["id"],)
        ).fetchall()
        out = []
        for r in rows:
            d = json.loads(r["data"])
            d.update({"id": r["id"], "status": r["status"], "createdAt": r["created_at"]})
            out.append(d)
        return 200, {"briefs": out}, None

    def create_brief(self, conn):
        user = self.require_user(conn)
        data = self.read_json()
        brief = {k: text(data, k, lim, k in ("brand", "goal"), {"brand": "Назва бренду", "goal": "Мета"}.get(k, "Поле")) for k, lim in BRIEF_LIMITS.items()}
        services = data.get("services") or []
        if not isinstance(services, list) or len(services) > 10 or not all(isinstance(s, str) and len(s) <= 40 for s in services):
            raise ApiError(400, "Неправильний список напрямів.")
        brief["services"] = services
        if conn.execute(
            "SELECT COUNT(*) FROM briefs WHERE user_id = ? AND created_at > ?",
            (user["id"], datetime.fromtimestamp(time.time() - 3600, timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")),
        ).fetchone()[0] >= 20:
            raise ApiError(429, "Забагато брифів за годину. Спробуйте пізніше.")
        emailed = send_mail(
            f"MOKO — бриф від {user['name']} ({brief['brand']})",
            f"{user['name']} · {user['email']}" + (f" · {user['company']}" if user["company"] else "") + "\n\n" + brief_text(brief),
            reply_to=user["email"],
        )
        bid, created = str(uuid.uuid4()), now_iso()
        status = "emailed" if emailed else "saved"
        conn.execute(
            "INSERT INTO briefs(id, user_id, data, status, created_at) VALUES (?,?,?,?,?)",
            (bid, user["id"], json.dumps(brief, ensure_ascii=False), status, created),
        )
        conn.execute("UPDATE user_state SET draft = NULL, updated_at = ? WHERE user_id = ?", (now_iso(), user["id"]))
        return 201, {"brief": {**brief, "id": bid, "status": status, "createdAt": created}}, None

    # --- коротка заявка (як у попередній версії) ---
    def lead(self):
        try:
            if not self.same_origin():
                raise ApiError(403, "Запит з іншого сайту відхилено.")
            if not SMTP_LIVE:
                raise ApiError(503, "Пошту не налаштовано. Напишіть на info@moko.digital.")
            key = "lead:" + self.client_address[0]
            if too_many_attempts(key, limit=5, window=600):
                raise ApiError(429, "Забагато заявок. Спробуйте пізніше.")
            data = self.read_json()
            name = text(data, "name", 100, True, "Ім’я")
            email = check_email(text(data, "email", 160, True, "Email"))
            body = text(data, "message", 1500, True, "Повідомлення")
            note_failure(key)  # рахуємо всі заявки з IP
            if not send_mail("MOKO — нова заявка", f"{name}\n{email}\n\n{body}", reply_to=email):
                raise ApiError(502, "Не вдалося надіслати лист. Спробуйте пізніше.")
            self.json(200, {"ok": True})
        except ApiError as e:
            self.json(e.status, {"error": e.message, **({"field": e.field} if e.field else {})})


def main():
    init_db()
    host = ENV.get("APP_HOST") or ENV.get("HOST") or "127.0.0.1"
    port = int(ENV.get("APP_PORT") or ENV.get("PORT") or 8765)
    server = ThreadingHTTPServer((host, port), Site)
    mode = f"{APP_ENV}; " + ("SMTP увімкнено" if SMTP_LIVE else "без пошти")
    print(f"MOKO: http://{'127.0.0.1' if host == '0.0.0.0' else host}:{port}/  ({mode}; база: {DB_PATH})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nЗупинено.")


if __name__ == "__main__":
    main()
