"""MongoDB LangGraph checkpoint store.

Product graphs are not compiled here. The saver stays open for the process
lifetime so a later graph can be compiled with `checkpointer=store.saver`
and resume from `thread_id`.
"""

import logging

from langgraph.checkpoint.mongodb import MongoDBSaver
from pymongo import MongoClient
from pymongo.errors import PyMongoError

logger = logging.getLogger(__name__)

CHECKPOINT_COLLECTION = "workflow_checkpoints"
WRITES_COLLECTION = "workflow_checkpoint_writes"


class CheckpointStore:
    def __init__(self, uri: str, db_name: str) -> None:
        self.uri = uri
        self.db_name = db_name
        self.client: MongoClient | None = None
        self.saver: MongoDBSaver | None = None
        self.last_error: str | None = None

    def connect(self) -> None:
        client = MongoClient(self.uri, serverSelectionTimeoutMS=2000)
        try:
            client.admin.command("ping")
            saver = MongoDBSaver(
                client,
                db_name=self.db_name,
                checkpoint_collection_name=CHECKPOINT_COLLECTION,
                writes_collection_name=WRITES_COLLECTION,
            )
        except Exception:
            client.close()
            raise

        self.close()
        self.client = client
        self.saver = saver
        self.last_error = None
        logger.info("LangGraph checkpoint store is ready")

    def ensure(self) -> None:
        if self.saver is not None and self.client is not None:
            return
        try:
            self.connect()
        except Exception as exc:
            self.last_error = exc.__class__.__name__
            logger.warning("Checkpoint store is unavailable: %s", exc.__class__.__name__)

    def status(self) -> dict:
        self.ensure()
        if self.client is None or self.saver is None:
            return {
                "status": "down",
                "backend": "mongodb",
                "resumable": False,
                "message": self.last_error or "not connected",
            }

        try:
            self.client.admin.command("ping")
            return {
                "status": "up",
                "backend": "mongodb",
                "database": self.db_name,
                "collections": [CHECKPOINT_COLLECTION, WRITES_COLLECTION],
                "resumable": True,
            }
        except PyMongoError:
            self.last_error = "PyMongoError"
            return {
                "status": "down",
                "backend": "mongodb",
                "resumable": False,
                "message": "checkpoint store unreachable",
            }

    def close(self) -> None:
        if self.client is not None:
            self.client.close()
        self.client = None
        self.saver = None
