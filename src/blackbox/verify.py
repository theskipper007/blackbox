"""Re-check a run: every hash, every link, every checkpoint and its signature."""

from __future__ import annotations

from typing import Any

from .events import canonical, event_hash, genesis, merkle_root


def verify_events(
    run_id: str,
    events: list[dict[str, Any]],
    checkpoints: list[dict[str, Any]] | None = None,
    public_keys: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Return {"ok", "checked", "first_bad_seq", "reason", "checkpoints"}.

    `first_bad_seq` is the first event whose stored hash, recomputed hash or link
    to the previous event does not match. Everything after it is untrusted.
    """
    prev = genesis(run_id)
    hashes: list[str] = []
    result: dict[str, Any] = {"ok": True, "checked": 0, "first_bad_seq": None, "reason": None, "checkpoints": []}
    for i, ev in enumerate(sorted(events, key=lambda e: e["seq"])):
        reason = None
        if ev["seq"] != i:
            reason = f"missing event: expected seq {i}, found {ev['seq']}"
        elif ev["prev_hash"] != prev:
            reason = "link broken: prev_hash does not match the previous event"
        elif event_hash(ev) != ev["hash"]:
            reason = "content changed: recomputed hash does not match the stored hash"
        if reason:
            result.update(ok=False, first_bad_seq=i if ev["seq"] != i else ev["seq"], reason=reason)
            break
        prev = ev["hash"]
        hashes.append(ev["hash"])
        result["checked"] += 1

    for cp in checkpoints or []:
        n = cp["upto_seq"] + 1
        entry: dict[str, Any] = {"upto_seq": cp["upto_seq"], "root_ok": None, "sig_ok": None}
        if n <= len(hashes):
            entry["root_ok"] = merkle_root(hashes[:n]) == cp["root"]
        else:
            entry["root_ok"] = False
        if cp.get("sig") and public_keys and cp.get("key_id") in public_keys:
            body = {"run_id": run_id, "upto_seq": cp["upto_seq"], "root": cp["root"]}
            entry["sig_ok"] = _check_sig(public_keys[cp["key_id"]], canonical(body), cp["sig"])
        if entry["root_ok"] is False or entry["sig_ok"] is False:
            result["ok"] = False
            if result["reason"] is None:
                result["reason"] = f"checkpoint at seq {cp['upto_seq']} does not match the events"
        result["checkpoints"].append(entry)
    return result


def _check_sig(public_key: Any, data: bytes, sig_hex: str) -> bool:
    try:
        public_key.verify(bytes.fromhex(sig_hex), data)
        return True
    except Exception:
        return False


class Ed25519Signer:
    """Signs checkpoints. Needs `pip install blackbox-recorder[sign]` (the `cryptography` package)."""

    def __init__(self, private_key: Any = None, key_id: str | None = None) -> None:
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

        self._key = private_key or Ed25519PrivateKey.generate()
        self.public_key = self._key.public_key()
        raw = self.public_key.public_bytes(Encoding.Raw, PublicFormat.Raw)
        self.public_hex = raw.hex()
        self.key_id = key_id or f"ed25519:{raw.hex()[:16]}"

    @classmethod
    def from_seed(cls, seed: bytes, key_id: str | None = None) -> Ed25519Signer:
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

        return cls(Ed25519PrivateKey.from_private_bytes(seed[:32].ljust(32, b"\0")), key_id)

    def sign(self, data: bytes) -> str:
        return self._key.sign(data).hex()
