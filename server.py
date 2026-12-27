#!/usr/bin/env python3
"""
server.py — Zero-dependency HTTP static server + RFC 6455 WebSocket Room Relay for Ludo Arena.
Supports standalone cross-device rooms (?room=CODE) and local Free4Talk dev-harness testing.
"""
import argparse
import base64
import hashlib
import json
import mimetypes
import os
import random
import string
import struct
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_ROOM_PLAYERS = 8


class RoomHub:
    def __init__(self):
        self.lock = threading.Lock()
        self.rooms = {}
        self.conn_meta = {}

    def _gen_code(self):
        chars = string.ascii_uppercase + string.digits
        for _ in range(40):
            code = "".join(random.choice(chars) for _ in range(6))
            if code not in self.rooms:
                return code
        return "LUDO" + str(random.randint(10, 99))

    def join(self, conn, room_code, client_id):
        with self.lock:
            code = (room_code or "").strip().upper() or self._gen_code()
            if code not in self.rooms:
                self.rooms[code] = {"owner": client_id, "clients": {}}
            room = self.rooms[code]
            if client_id not in room["clients"] and len(room["clients"]) >= MAX_ROOM_PLAYERS:
                return None, "Room is full"
            if not room["clients"] or room["owner"] not in room["clients"]:
                room["owner"] = client_id
            room["clients"][client_id] = conn
            self.conn_meta[conn] = (code, client_id)
            return self._snapshot(code), None

    def leave(self, conn):
        with self.lock:
            meta = self.conn_meta.pop(conn, None)
            if not meta:
                return None, None
            code, cid = meta
            room = self.rooms.get(code)
            if not room:
                return None, None
            if room["clients"].get(cid) is conn:
                room["clients"].pop(cid, None)
            if not room["clients"]:
                self.rooms.pop(code, None)
                return None, None
            if room["owner"] == cid:
                room["owner"] = next(iter(room["clients"].keys()))
            return self._snapshot(code), list(room["clients"].values())

    def relay(self, conn, target_id, payload):
        with self.lock:
            meta = self.conn_meta.get(conn)
            if not meta:
                return None
            code, from_id = meta
            room = self.rooms.get(code)
            if not room:
                return None
            msg = json.dumps({"type": "RELAY", "from": from_id, "payload": payload})
            targets = []
            if target_id:
                c = room["clients"].get(target_id)
                if c:
                    targets.append(c)
            else:
                for cid, c in room["clients"].items():
                    if cid != from_id:
                        targets.append(c)
            return targets, msg

    def _snapshot(self, code):
        room = self.rooms[code]
        return {
            "room": code,
            "ownerId": room["owner"],
            "players": [{"clientId": cid} for cid in room["clients"].keys()],
            "conns": list(room["clients"].values()),
        }


HUB = RoomHub()
WS_SEND_LOCK = threading.Lock()


def ws_send(sock, text):
    data = text.encode("utf-8")
    n = len(data)
    if n < 126:
        header = struct.pack("!BB", 0x81, n)
    elif n < 65536:
        header = struct.pack("!BBH", 0x81, 126, n)
    else:
        header = struct.pack("!BBQ", 0x81, 127, n)
    try:
        with WS_SEND_LOCK:
            sock.sendall(header + data)
    except OSError:
        pass


def ws_recv_frame(sock):
    def read_exact(k):
        buf = bytearray()
        while len(buf) < k:
            chunk = sock.recv(k - len(buf))
            if not chunk:
                return None
            buf.extend(chunk)
        return bytes(buf)

    hdr = read_exact(2)
    if not hdr:
        return None, None
    opcode = hdr[0] & 0x0F
    masked = (hdr[1] & 0x80) != 0
    length = hdr[1] & 0x7F
    if length == 126:
        ext = read_exact(2)
        if not ext:
            return None, None
        length = struct.unpack("!H", ext)[0]
    elif length == 127:
        ext = read_exact(8)
        if not ext:
            return None, None
        length = struct.unpack("!Q", ext)[0]
    mask = read_exact(4) if masked else b""
    payload = read_exact(length) if length else b""
    if payload is None:
        return None, None
    if masked and mask:
        payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
    return opcode, payload


def handle_ws_client(sock):
    sock.settimeout(60.0)
    try:
        while True:
            opcode, payload = ws_recv_frame(sock)
            if opcode is None or opcode == 0x8:
                break
            if opcode == 0x9:
                if len(payload) <= 125:
                    try:
                        with WS_SEND_LOCK:
                            sock.sendall(struct.pack("!BB", 0x8A, len(payload)) + payload)
                    except OSError:
                        break
                continue
            if opcode != 0x1:
                continue
            try:
                msg = json.loads(payload.decode("utf-8"))
            except Exception:
                continue

            mtype = msg.get("type")
            if mtype == "JOIN":
                cid = str(msg.get("clientId") or f"p_{random.randint(100,999)}")
                snap, err = HUB.join(sock, msg.get("room"), cid)
                if err:
                    ws_send(sock, json.dumps({"type": "ERROR", "message": err}))
                    continue
                ws_send(sock, json.dumps({
                    "type": "JOINED",
                    "room": snap["room"],
                    "clientId": cid,
                    "ownerId": snap["ownerId"],
                    "isOwner": snap["ownerId"] == cid,
                    "players": snap["players"],
                }))
                update = json.dumps({
                    "type": "ROOM_PLAYERS",
                    "ownerId": snap["ownerId"],
                    "players": snap["players"],
                })
                for c in snap["conns"]:
                    if c is not sock:
                        ws_send(c, update)
            elif mtype == "RELAY":
                res = HUB.relay(sock, msg.get("to"), msg.get("payload"))
                if res:
                    targets, wire = res
                    for c in targets:
                        ws_send(c, wire)
    except Exception:
        pass
    finally:
        snap, remaining = HUB.leave(sock)
        if snap and remaining:
            update = json.dumps({
                "type": "ROOM_PLAYERS",
                "ownerId": snap["ownerId"],
                "players": snap["players"],
            })
            for c in remaining:
                ws_send(c, update)
        try:
            sock.close()
        except OSError:
            pass


def make_handler(root_dir):
    class LudoHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *args):
            return

        def _send_cors(self):
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
            self.send_header("Cache-Control", "no-cache")

        def do_OPTIONS(self):
            self.send_response(HTTPStatus.NO_CONTENT)
            self._send_cors()
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            parsed = urlparse(self.path)
            if parsed.path == "/ws" and self.headers.get("Upgrade", "").lower() == "websocket":
                key = self.headers.get("Sec-WebSocket-Key", "")
                accept = base64.b64encode(hashlib.sha1((key + GUID).encode()).digest()).decode()
                self.send_response(101, "Switching Protocols")
                self.send_header("Upgrade", "websocket")
                self.send_header("Connection", "Upgrade")
                self.send_header("Sec-WebSocket-Accept", accept)
                self.end_headers()
                self.close_connection = True
                handle_ws_client(self.connection)
                return

            if parsed.path == "/health":
                body = json.dumps({"ok": True}).encode()
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self._send_cors()
                self.end_headers()
                self.wfile.write(body)
                return

            rel = unquote(parsed.path).lstrip("/") or "index.html"
            real_root = os.path.realpath(root_dir)
            full = os.path.realpath(os.path.join(real_root, rel))
            if os.path.commonpath([real_root, full]) != real_root or not os.path.isfile(full):
                self.send_response(HTTPStatus.NOT_FOUND)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return

            ctype, _ = mimetypes.guess_type(full)
            with open(full, "rb") as f:
                data = f.read()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", ctype or "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self._send_cors()
            self.end_headers()
            self.wfile.write(data)

    return LudoHandler


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=7811)
    args = ap.parse_args()
    root_dir = os.path.dirname(os.path.abspath(__file__))
    srv = ThreadingHTTPServer((args.host, args.port), make_handler(root_dir))
    print(f"Ludo Arena running at http://{args.host}:{args.port}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
