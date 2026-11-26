"""Execute the data retention policy once or on a scheduled interval."""

import argparse
import time

from app.db import Settings, database, sessions
from app.privacy import sweep


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--interval", type=int, default=0, help="Run repeatedly with this interval in seconds"
    )
    args = parser.parse_args()
    if args.interval < 0:
        parser.error("Interval must be nonnegative")
    db_session = sessions(database(Settings.load().database_url))
    while True:
        with db_session.begin() as db:
            sweep(db)
        if not args.interval:
            break
        time.sleep(args.interval)


if __name__ == "__main__":
    main()
