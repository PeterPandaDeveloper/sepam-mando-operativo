import json
import time
import asyncio
from typing import Dict, Any, Set


class RealtimeHub:
    """
    Broker asíncrono de Server-Sent Events (SSE) para difusión en <20ms
    a todos los monitores del Puesto de Mando y celulares conectados.
    """

    def __init__(self):
        self._subscribers: Set[asyncio.Queue] = set()
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop):
        self._loop = loop

    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=64)
        self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue):
        self._subscribers.discard(q)

    def _push_to_queues(self, message: str):
        muertos = []
        for q in list(self._subscribers):
            try:
                if q.full():
                    try:
                        q.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                q.put_nowait(message)
            except Exception:
                muertos.append(q)
        for m in muertos:
            self._subscribers.discard(m)

    def broadcast(self, event_type: str, data: Dict[str, Any]):
        """Difunde un evento desde endpoints síncronos o asíncronos de FastAPI."""
        if not self._subscribers:
            return
        sobre = json.dumps(
            {"event": event_type, "timestamp": int(time.time() * 1000), "data": data},
            ensure_ascii=False
        )
        mensaje_sse = f"event: {event_type}\ndata: {sobre}\n\n"
        if self._loop and self._loop.is_running():
            self._loop.call_soon_threadsafe(self._push_to_queues, mensaje_sse)
        else:
            self._push_to_queues(mensaje_sse)

    @property
    def clientes_conectados(self) -> int:
        return len(self._subscribers)


realtime_hub = RealtimeHub()
