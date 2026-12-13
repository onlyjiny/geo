"""Settings saved from the admin site (app_settings table).

Secret values are stored as "v1:" + base64(iv[12] | ciphertext | tag[16]), AES-256-GCM with
key = sha256(SETTINGS_SECRET). web/lib/settings.ts uses the same format.
A row in app_settings overrides the environment variable of the same name.
"""
import base64
import hashlib
import logging
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from . import config

log = logging.getLogger("geo_worker")


def _key() -> bytes:
    secret = config.env("SETTINGS_SECRET")
    if not secret:
        raise ValueError("SETTINGS_SECRET is not set")
    return hashlib.sha256(secret.encode()).digest()


def encrypt(plain: str) -> str:
    iv = os.urandom(12)
    return "v1:" + base64.b64encode(iv + AESGCM(_key()).encrypt(iv, plain.encode(), None)).decode()


def decrypt(stored: str) -> str:
    if not stored.startswith("v1:"):
        raise ValueError("unknown secret format")
    raw = base64.b64decode(stored[3:])
    return AESGCM(_key()).decrypt(raw[:12], raw[12:], None).decode()


def apply_from_db(c) -> list[str]:
    """Copy saved settings into os.environ and refresh config. Returns the keys applied."""
    try:
        rows = c.execute("select key, value, secret from app_settings").fetchall()
    except Exception:  # table not created yet
        return []
    applied = []
    for r in rows:
        try:
            os.environ[r["key"]] = decrypt(r["value"]) if r["secret"] else r["value"]
            applied.append(r["key"])
        except Exception as e:
            log.warning("setting %s not applied: %s", r["key"], e)
    config.refresh()
    if applied:
        log.info("settings from admin site: %s", ", ".join(sorted(applied)))
    return applied
