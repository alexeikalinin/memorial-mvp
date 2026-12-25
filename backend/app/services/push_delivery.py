"""Native alert delivery. Never include names, memory text or private URLs."""
from functools import lru_cache
import json
import re
import time

import httpx
from jose import jwt

from app.config import settings

TOPIC = "ai.vspomin.mobile"
CHANNEL = "vspomin"
ALERT = {"title": "Вспоминай", "body": "У вас новое уведомление. Откройте приложение, чтобы посмотреть."}
OAUTH = "https://oauth2.googleapis.com/token"


@lru_cache(maxsize=1)
def credentials():
    if not settings.PUSH_ENABLED:
        return {}
    keys = {}
    for key in ("APNS_TEAM_ID", "APNS_KEY_ID", "APNS_PRIVATE_KEY"):
        if getattr(settings, key):
            keys[key] = getattr(settings, key).replace("\\n", "\n")
    try:
        account = json.loads(settings.FCM_SERVICE_ACCOUNT_JSON or "{}")
        if (account.get("client_email") and account.get("private_key")
                and re.fullmatch("[a-z0-9-]+", account.get("project_id", ""))):
            keys["google"] = account
    except (ValueError, AttributeError, TypeError):
        pass
    return keys


def status():
    keys = credentials()
    apple = all(keys.get(k) for k in ("APNS_TEAM_ID", "APNS_KEY_ID", "APNS_PRIVATE_KEY"))
    mode = settings.APNS_ENVIRONMENT
    return {"ios": apple and mode in ("both", "production"),
            "ios_development": apple and mode in ("both", "development"),
            "android": "google" in keys}


def available(platform, environment):
    return status()["ios_development" if platform == "ios" and environment == "development" else platform]


class Provider:
    """Reuse HTTP connections and provider credentials across scans."""
    def __init__(self, client):
        self.client = client
        self.auth = {}

    def bearer(self, platform):
        now = int(time.time())
        token, expires = self.auth.get(platform, (None, 0))
        if now < expires:
            return token
        keys = credentials()
        if platform == "ios":
            token = jwt.encode({"iss": keys["APNS_TEAM_ID"], "iat": now},
                               keys["APNS_PRIVATE_KEY"], algorithm="ES256",
                               headers={"kid": keys["APNS_KEY_ID"]})
            expires = now + 2700
        else:
            account = keys["google"]
            assertion = jwt.encode({
                "iss": account["client_email"], "aud": OAUTH, "iat": now, "exp": now + 3600,
                "scope": "https://www.googleapis.com/auth/firebase.messaging",
            }, account["private_key"], algorithm="RS256")
            response = self.client.post(OAUTH, data={
                "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": assertion})
            response.raise_for_status()
            data = response.json()
            token = data["access_token"]
            expires = now + int(data["expires_in"]) - 120
        self.auth[platform] = token, expires
        return token

    def deliver(self, device, event_id):
        extra = {"event_id": event_id, "installation": device.installation}
        headers = {"authorization": "Bearer " + self.bearer(device.platform)}
        if device.platform == "ios":
            host = "api.sandbox.push.apple.com" if device.environment == "development" else "api.push.apple.com"
            headers.update({"apns-topic": TOPIC, "apns-push-type": "alert", "apns-priority": "10",
                            "apns-expiration": str(int(time.time()) + 3600)})
            # Expo SDK 58 serializes remote userInfo["body"] as content.data on iOS.
            body = {"aps": {"alert": ALERT, "sound": "default"}, "body": extra, **extra}
            url = f"https://{host}/3/device/{device.token}"
        else:
            project = credentials()["google"]["project_id"]
            url = f"https://fcm.googleapis.com/v1/projects/{project}/messages:send"
            extra = {**extra, "body": json.dumps(extra), "channelId": CHANNEL, "message": ALERT["body"]}
            body = {"message": {"token": device.token, "notification": ALERT, "data": extra,
                                "android": {"priority": "high", "ttl": "3600s",
                                            "notification": {"channel_id": CHANNEL, "sound": "default"}}}}
        response = self.client.post(url, json=body, headers=headers)
        if response.is_success:
            return "sent"
        if response.status_code == 401:
            self.auth.pop(device.platform, None)
        if device.platform == "ios" and response.status_code == 410:
            return "expired"
        if device.platform == "android" and response.status_code == 404:
            if any(d.get("errorCode") == "UNREGISTERED" for d in response.json().get("error", {}).get("details", [])):
                return "expired"
        return "retry"


def transport():
    return httpx.Client(http2=True, timeout=8, trust_env=False)
