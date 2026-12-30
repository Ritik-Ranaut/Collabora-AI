The AI service is the internal workflow runtime for COLLABORA AI.

Node.js is the only caller. Product workflows are not defined in this phase. The service exposes health, internal authentication, and a MongoDB LangGraph checkpointer so later graphs can persist and resume.

See the repository [README](../README.md) and [service communication](../docs/service-communication.md).
