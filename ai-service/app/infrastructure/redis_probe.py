import time

import redis
from redis.exceptions import RedisError


def redis_status(url: str) -> dict:
    client = redis.Redis.from_url(url, socket_connect_timeout=1, socket_timeout=1)
    try:
        started = time.perf_counter()
        if client.ping():
            latency_ms = round((time.perf_counter() - started) * 1000, 1)
            return {"status": "up", "latencyMs": latency_ms}
        return {"status": "down"}
    except RedisError:
        return {"status": "down", "message": "redis unreachable"}
    finally:
        client.close()
