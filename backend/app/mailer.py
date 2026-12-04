"""Sends notification emails through Resend's HTTP API (https://resend.com, free tier 3,000 a month).

Off unless RESEND_API_KEY and MAIL_FROM are set: without them `send` returns False and the alerts
stay in the app's bell only. MAIL_FROM must be an address on a domain verified in Resend, or
Resend's test sender "onboarding@resend.dev" (which only delivers to the Resend account's own email).
"""
import logging

import requests

from app import config

log = logging.getLogger(__name__)

RESEND_URL = "https://api.resend.com/emails"


def configured() -> bool:
    return bool(config.RESEND_API_KEY and config.MAIL_FROM)


def send(to: str, subject: str, text: str) -> bool:
    """True when Resend accepted the email. Never raises: a failed email must not fail the caller."""
    if not configured():
        return False
    try:
        response = requests.post(
            RESEND_URL,
            headers={"Authorization": f"Bearer {config.RESEND_API_KEY}"},
            json={"from": config.MAIL_FROM, "to": [to], "subject": subject, "text": text},
            timeout=10,
        )
    except requests.RequestException as e:
        log.warning("email to %s failed: %s", to, e)
        return False
    if response.status_code >= 300:
        log.warning("email to %s refused: %s %s", to, response.status_code, response.text[:200])
        return False
    return True
