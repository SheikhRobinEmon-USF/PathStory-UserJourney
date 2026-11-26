"""Create fresh, untracked credentials for the private Compose demo."""

import json
from pathlib import Path
from secrets import token_urlsafe

config = Path(".env")
if not config.exists():
    credentials = {
        "PATHSTORY_DB_PASSWORD": token_urlsafe(24),
        "PATHSTORY_SIGNING_KEY": token_urlsafe(48),
        "PATHSTORY_ACCOUNTS": json.dumps(
            {"operator": {"password": token_urlsafe(24), "tenant": "demo", "role": "admin"}},
            separators=(",", ":"),
        ),
    }
    with config.open("x") as output:
        config.chmod(0o600)
        for name, value in credentials.items():
            output.write(f"{name}={value}\n")
    print("Created a private .env file for the local demo.")
