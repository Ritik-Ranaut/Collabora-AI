from importlib.metadata import PackageNotFoundError, version

import langchain
import langgraph


def package_version(name: str) -> str:
    try:
        return version(name)
    except PackageNotFoundError:
        return "unknown"


def library_status() -> dict:
    return {
        "langchain": package_version("langchain"),
        "langgraph": package_version("langgraph"),
        "langgraphCheckpointMongodb": package_version("langgraph-checkpoint-mongodb"),
        "imports": {
            "langchain": langchain.__name__ == "langchain",
            "langgraph": langgraph.__name__ == "langgraph",
        },
    }
