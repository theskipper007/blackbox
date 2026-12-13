"""Blackbox: a tamper-evident flight recorder for AI agents."""

from .recorder import HttpSink, MemorySink, Recorder, Run
from .store import Store
from .verify import verify_events

__version__ = "1.0.0"
__all__ = ["HttpSink", "MemorySink", "Recorder", "Run", "Store", "verify_events", "__version__"]
