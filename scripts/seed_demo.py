"""Initialize the local demo dataset when no previous initialization exists."""

from app.db import Settings, database, sessions
from app.seed import bootstrap, seed_if_new

settings = Settings.load()
with sessions(database(settings.database_url)).begin() as db:
    bootstrap(db, settings)
    seed_if_new(db)
