/**
 * net.js — Unified Multiplayer Transport for Ludo Arena
 * Supports Free4Talk postMessage (TCP/UDP), standalone WebSocket rooms (?room=CODE),
 * and Solo+Bots mode — plus real-time offline detection and Host Kick authority.
 */
(function (global) {
  'use strict';

  const OFFLINE_TIMEOUT_MS = 7000;

  class LudoNetManager {
    constructor(bridge) {
      this.bridge = bridge;
      this.ws = null;
      this.transport = 'solo'; // 'solo' | 'ws' | 'postmessage'
      this.connected = false;
      this.roomCode = '';
      this.clientId = 'local_' + Math.random().toString(36).slice(2, 8);
      this.ownerId = this.clientId;
      this.isHost = true;
      this.wasKicked = false;
      this.kickReason = '';

      // clientId -> { clientId, role, online, lastSeenAt, missedTurns, kicked, inRoomList }
      this.players = new Map();
      this.kickedIds = new Set();
      this.listeners = new Map();

      this._pingTimer = null;
      this._presenceTimer = null;
      this._wsReconnectClose = false;

      this._bindBridge();
      this._startPresenceWatchdog();
    }

    isStaticHost() {
      const proto = global.location.protocol;
      const host = global.location.hostname || '';
      return proto === 'file:' || host.endsWith('.github.io');
    }

    hasWsBackend() {
      const params = new URLSearchParams(global.location.search);
      if (params.get('ws') || global.LUDO_WS_URL) return true;
      return !this.isStaticHost();
    }

    on(event, fn) {
      if (!this.listeners.has(event)) this.listeners.set(event, new Set());
      this.listeners.get(event).add(fn);
      return () => this.listeners.get(event)?.delete(fn);
    }

    _emit(event, detail) {
      const set = this.listeners.get(event);
      if (!set) return;
      for (const fn of set) {
        try { fn(detail); } catch (_) {}
      }
    }

    _startPresenceWatchdog() {
      if (this._presenceTimer) global.clearInterval(this._presenceTimer);
      this._presenceTimer = global.setInterval(() => {
        if (this.transport === 'solo') return;
        const now = Date.now();
        let changed = false;
        for (const [id, p] of this.players.entries()) {
          if (id === this.clientId) {
            if (!p.online) {
              p.online = true;
              p.lastSeenAt = now;
              changed = true;
            }
            continue;
          }
          const isStale = now - (p.lastSeenAt || now) > OFFLINE_TIMEOUT_MS;
          const isAfk = (p.missedTurns || 0) >= 2;
          const nextOnline = p.inRoomList !== false && !isStale && !isAfk;
          if (p.online !== nextOnline) {
            p.online = nextOnline;
            changed = true;
          }
        }
        if (changed) this._emitPlayers();
      }, 1500);
    }

    _bindBridge() {
      if (!this.bridge) return;

      this.bridge.onParentConnect(() => {
        if (this.bridge.localId) this.clientId = this.bridge.localId;
        if (this.transport !== 'ws' && (this.bridge.parentRelayEnabled || this.bridge.inIframe)) {
          this._activatePostMessageTransport();
        }
      });

      this.bridge.onOwnerChange(({ isOwner, ownerId }) => {
        if (this.transport !== 'ws') {
          const prevHost = this.isHost;
          const prevOwner = this.ownerId;
          const prevClientId = this.clientId;
          if (this.bridge.localId && this.bridge.localId !== this.clientId) {
            this.clientId = this.bridge.localId;
            if (this.transport === 'postmessage') {
              const oldEntry = this.players.get(prevClientId);
              if (prevClientId.startsWith('local_')) this.players.delete(prevClientId);
              if (!this.players.has(this.clientId)) {
                this.players.set(this.clientId, {
                  clientId: this.clientId,
                  role: this.bridge.localRole || (isOwner ? 'OWNER' : 'GUEST'),
                  online: true,
                  inRoomList: true,
                  lastSeenAt: Date.now(),
                  missedTurns: oldEntry ? oldEntry.missedTurns : 0,
                  kicked: false,
                });
              }
              this._sendPmPacket({ kind: 'HELLO' }, null, 'TCP');
            }
          }
          this.isHost = isOwner;
          this.ownerId = ownerId || (isOwner ? this.clientId : this.ownerId);
          this._emitStatus();
          if (this.transport === 'postmessage' && (prevOwner !== this.ownerId || prevClientId !== this.clientId)) {
            this._emitPlayers();
          }
          if (prevHost !== this.isHost) {
            this._emit('hostChange', { isHost: this.isHost, ownerId: this.ownerId });
          }
        }
      });

      this.bridge.onPeersChange((peers) => {
        if (this.transport !== 'postmessage') return;
        this._syncPostMessagePeers(peers);
      });

      this.bridge.onRelayMessage((packet, sender) => {
        if (this.wasKicked) return;
        if (this.transport !== 'postmessage' && this.transport !== 'ws') {
          this._activatePostMessageTransport();
        }
        if (this.transport !== 'postmessage' || !packet || typeof packet !== 'object') return;
        const from = sender || packet.from;
        if (!from || from === this.clientId) return;

        // Ignore packets from players kicked by the Host (except clean REJOIN request if unblocked)
        if (this.kickedIds.has(from)) return;

        // Refresh heartbeat timestamp whenever any message arrives from this peer
        const existing = this.players.get(from);
        const now = Date.now();
        if (existing) {
          const isHeartbeat = packet.kind === 'PING';
          if (!isHeartbeat && existing.missedTurns) {
            existing.missedTurns = 0;
          }
          const wasOffline = !existing.online;
          existing.lastSeenAt = now;
          existing.inRoomList = true;
          existing.online = (existing.missedTurns || 0) < 2;
          if (wasOffline !== !existing.online) this._emitPlayers();
        }

        if (packet.kind === 'PING' || packet.kind === 'HELLO') {
          if (!existing) {
            this.players.set(from, {
              clientId: from,
              role: 'GUEST',
              online: true,
              inRoomList: true,
              lastSeenAt: now,
              missedTurns: 0,
              kicked: false,
            });
            this._emitPlayers();
          }
          if (packet.kind === 'HELLO') {
            this._emit('peerHello', { clientId: from });
          }
          return;
        }

        if (packet.kind === 'KICK' && packet.targetId === this.clientId) {
          if (from === this.ownerId || !this.isHost) {
            this.wasKicked = true;
            this.kickReason = packet.reason || 'Removed by Host (Offline / AFK)';
            this._emit('kicked', { reason: this.kickReason });
          }
          return;
        }

        this._emit('packet', { msg: packet, from });
      });
    }

    _activatePostMessageTransport() {
      if (this.transport === 'postmessage') return;
      this.transport = 'postmessage';
      this.connected = true;
      this.roomCode = 'F4T';
      if (this.bridge.localId) this.clientId = this.bridge.localId;
      this.isHost = this.bridge.isOwner;
      this.ownerId = this.bridge.ownerId || (this.isHost ? this.clientId : 'owner');

      const now = Date.now();
      this.players.clear();
      this.players.set(this.clientId, {
        clientId: this.clientId,
        role: this.bridge.localRole || (this.isHost ? 'OWNER' : 'GUEST'),
        online: true,
        inRoomList: true,
        lastSeenAt: now,
        missedTurns: 0,
        kicked: false,
      });

      if (Array.isArray(this.bridge.peers) && this.bridge.peers.length > 0) {
        this._syncPostMessagePeers(this.bridge.peers);
      }

      this._sendPmPacket({ kind: 'HELLO' }, null, 'TCP');
      if (this._pingTimer) global.clearInterval(this._pingTimer);
      this._pingTimer = global.setInterval(() => {
        if (this.transport === 'postmessage' && !this.wasKicked) {
          this._sendPmPacket({ kind: 'PING' }, null, 'UDP');
        }
      }, 2200);

      this._emitStatus();
      this._emitPlayers();
    }

    _syncPostMessagePeers(peers) {
      const now = Date.now();
      const prevMap = new Map(this.players);
      const nextMap = new Map();

      const merged = peers
        .map((p) => ({
          id: String(p.id || p.clientId || ''),
          role: String(p.role || 'GUEST').toUpperCase(),
        }))
        .filter((p) => p.id);

      if (this.clientId && !merged.some((p) => p.id === this.clientId)) {
        merged.push({
          id: this.clientId,
          role: this.isHost ? 'OWNER' : 'GUEST',
        });
      }

      const ordered = merged.sort((a, b) => {
        const aOwner = a.id === this.ownerId || a.role === 'OWNER';
        const bOwner = b.id === this.ownerId || b.role === 'OWNER';
        if (aOwner && !bOwner) return -1;
        if (bOwner && !aOwner) return 1;
        return a.id.localeCompare(b.id);
      });

      let addedNew = false;
      for (const p of ordered) {
        if (this.kickedIds.has(p.id) && p.id !== this.clientId) continue;
        const prev = prevMap.get(p.id);
        if ((!prev || prev.inRoomList === false) && p.id !== this.clientId) addedNew = true;
        const wasAfk = prev ? (prev.missedTurns || 0) >= 2 : false;
        nextMap.set(p.id, {
          clientId: p.id,
          role: p.id === this.ownerId ? 'OWNER' : p.role,
          online: !wasAfk,
          inRoomList: true,
          lastSeenAt: prev ? prev.lastSeenAt : now,
          missedTurns: prev ? prev.missedTurns : 0,
          kicked: false,
        });
      }

      // Preserve departed players briefly marked OFFLINE if still assigned in Lobby/Match until Host kicks or removes them
      for (const [oldId, oldP] of prevMap.entries()) {
        if (!nextMap.has(oldId) && !this.kickedIds.has(oldId) && oldId !== this.clientId && !oldId.startsWith('local_')) {
          nextMap.set(oldId, {
            ...oldP,
            online: false,
            inRoomList: false,
          });
        }
      }

      this.players = nextMap;
      this._emitPlayers();
      this._emitStatus();
      if (addedNew) {
        this._sendPmPacket({ kind: 'HELLO' }, null, 'TCP');
      }
    }

    _getRecipientIds(targetId = null) {
      if (targetId) {
        return targetId !== this.clientId ? [targetId] : [];
      }
      const list = [];
      for (const id of this.players.keys()) {
        if (id && id !== this.clientId && !this.kickedIds.has(id)) {
          list.push(id);
        }
      }
      return list;
    }

    _sendPmPacket(packet, targetId = null, protocol = 'TCP') {
      const recipients = this._getRecipientIds(targetId);
      if (recipients.length === 0) return false;
      return this.bridge.sendRelay(packet, recipients, protocol);
    }

    initSolo() {
      this.disconnectWs();
      if (this.transport === 'postmessage') return;
      this.transport = 'solo';
      this.connected = true;
      this.roomCode = '';
      this.isHost = true;
      this.ownerId = this.clientId;
      this.players.clear();
      this.players.set(this.clientId, {
        clientId: this.clientId,
        role: 'OWNER',
        online: true,
        inRoomList: true,
        lastSeenAt: Date.now(),
        missedTurns: 0,
        kicked: false,
      });
      this._emitStatus();
      this._emitPlayers();
    }

    _getWsUrl() {
      const params = new URLSearchParams(global.location.search);
      const override = params.get('ws') || global.LUDO_WS_URL;
      if (override) return override;
      const proto = global.location.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${proto}//${global.location.host}/ws`;
    }

    joinOrCreateRoom(roomCode = '') {
      if (!this.hasWsBackend()) {
        return Promise.reject(new Error('Online rooms require Free4Talk or server.py backend'));
      }
      this.disconnectWs();
      this.kickedIds.clear();
      this.wasKicked = false;
      const cleanRoom = String(roomCode || '').trim().toUpperCase().slice(0, 12);

      return new Promise((resolve, reject) => {
        let settled = false;
        let ws;
        try {
          ws = new WebSocket(this._getWsUrl());
        } catch (err) {
          reject(err);
          return;
        }
        this.ws = ws;
        this._wsReconnectClose = false;

        const timer = global.setTimeout(() => {
          if (!settled) {
            settled = true;
            try { ws.close(); } catch (_) {}
            reject(new Error('Connection timeout'));
          }
        }, 6000);

        ws.addEventListener('open', () => {
          ws.send(JSON.stringify({
            type: 'JOIN',
            room: cleanRoom,
            clientId: this.clientId,
            name: 'Player',
          }));
        });

        ws.addEventListener('message', (ev) => {
          let data;
          try { data = JSON.parse(ev.data); } catch (_) { return; }
          const mtype = data.type;

          if (mtype === 'JOINED') {
            settled = true;
            global.clearTimeout(timer);
            this.transport = 'ws';
            this.connected = true;
            this.roomCode = data.room;
            this.clientId = data.clientId;
            this.ownerId = data.ownerId;
            this.isHost = Boolean(data.isOwner);
            this._applyWsPlayers(data.players || []);
            this._emitStatus();
            this._emitPlayers();

            if (this._pingTimer) global.clearInterval(this._pingTimer);
            this._pingTimer = global.setInterval(() => {
              if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                this.ws.send(JSON.stringify({ type: 'PING' }));
                if (this.players.size > 1) {
                  this.ws.send(JSON.stringify({ type: 'RELAY', to: null, payload: { kind: 'PING' } }));
                }
              }
            }, 2200);
            if (this.players.size > 1) {
              this.sendPacket({ kind: 'HELLO' }, this.ownerId, 'TCP');
            }
            resolve({ roomCode: this.roomCode, isHost: this.isHost });
            return;
          }

          if (mtype === 'ROOM_PLAYERS') {
            const prevHost = this.isHost;
            if (data.ownerId) {
              this.ownerId = data.ownerId;
              this.isHost = this.ownerId === this.clientId;
            }
            this._applyWsPlayers(data.players || []);
            this._emitPlayers();
            this._emitStatus();
            if (prevHost !== this.isHost) {
              this._emit('hostChange', { isHost: this.isHost, ownerId: this.ownerId });
            }
            return;
          }

          if (mtype === 'OWNER') {
            const prevHost = this.isHost;
            this.ownerId = data.ownerId || this.ownerId;
            this.isHost = typeof data.isOwner === 'boolean' ? data.isOwner : this.ownerId === this.clientId;
            this._emitStatus();
            this._emitPlayers();
            if (prevHost !== this.isHost) {
              this._emit('hostChange', { isHost: this.isHost, ownerId: this.ownerId });
            }
            return;
          }

          if (mtype === 'RELAY' && data.payload) {
            if (this.wasKicked || this.kickedIds.has(data.from)) return;
            const p = this.players.get(data.from);
            if (p) {
              const isHeartbeat = data.payload.kind === 'PING';
              if (!isHeartbeat && p.missedTurns) p.missedTurns = 0;
              const wasOffline = !p.online;
              p.lastSeenAt = Date.now();
              p.online = (p.missedTurns || 0) < 2;
              if (wasOffline && p.online) this._emitPlayers();
            }
            if (data.payload.kind === 'PING') return;
            if (data.payload.kind === 'HELLO') {
              this._emit('peerHello', { clientId: data.from });
              return;
            }
            if (data.payload.kind === 'KICK' && data.payload.targetId === this.clientId) {
              this.wasKicked = true;
              this.kickReason = data.payload.reason || 'Removed by Host';
              this.disconnectWs();
              this._emit('kicked', { reason: this.kickReason });
              return;
            }
            this._emit('packet', { msg: data.payload, from: data.from });
          }
        });

        ws.addEventListener('close', () => {
          global.clearTimeout(timer);
          if (!settled) {
            settled = true;
            reject(new Error('Could not connect to server'));
          } else if (this.transport === 'ws' && !this._wsReconnectClose && !this.wasKicked) {
            this.connected = false;
            this._emit('error', { message: 'Disconnected from room' });
            this.initSolo();
          }
        });
      });
    }

    _applyWsPlayers(list) {
      const now = Date.now();
      const prevMap = new Map(this.players);
      const next = new Map();
      for (const p of list) {
        if (this.kickedIds.has(p.clientId) && p.clientId !== this.clientId) continue;
        const prev = prevMap.get(p.clientId);
        const wasAfk = prev ? (prev.missedTurns || 0) >= 2 : false;
        next.set(p.clientId, {
          clientId: p.clientId,
          role: p.clientId === this.ownerId ? 'OWNER' : 'GUEST',
          online: !wasAfk,
          inRoomList: true,
          lastSeenAt: prev ? prev.lastSeenAt : now,
          missedTurns: prev ? prev.missedTurns : 0,
          kicked: false,
        });
      }
      this.players = next;
    }

    disconnectWs() {
      this._wsReconnectClose = true;
      if (this._pingTimer && this.transport === 'ws') {
        global.clearInterval(this._pingTimer);
        this._pingTimer = null;
      }
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
        this.ws = null;
      }
    }

    leaveRoom() {
      this.disconnectWs();
      this.kickedIds.clear();
      this.wasKicked = false;
      this.initSolo();
    }

    sendPacket(packet, targetId = null, protocol = 'TCP') {
      if (this.transport === 'solo' || this.wasKicked) return false;
      if (this.transport === 'postmessage') {
        return this._sendPmPacket(packet, targetId, protocol);
      }
      if (this.transport === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({
          type: 'RELAY',
          to: targetId || null,
          payload: packet,
        }));
        return true;
      }
      return false;
    }

    /**
     * Mark missed turn count or offline flag explicitly (used by turn timer watchdog).
     */
    flagMissedTurn(playerId) {
      const p = this.players.get(playerId);
      if (!p || playerId === this.clientId) return;
      p.missedTurns = (p.missedTurns || 0) + 1;
      if (p.missedTurns >= 2) p.online = false;
      this._emitPlayers();
    }

    /**
     * Host-only: Kick an offline/AFK participant from the room & active match.
     */
    kickParticipant(targetId, reason = 'Removed by Host') {
      if (!this.isHost || !targetId || targetId === this.clientId) return false;
      this.sendPacket({ kind: 'KICK', targetId, reason }, targetId, 'TCP');
      this.kickedIds.add(targetId);
      this.players.delete(targetId);
      this._emitPlayers();
      return true;
    }

    restoreParticipant(targetId) {
      if (!this.isHost || !targetId) return false;
      this.kickedIds.delete(targetId);
      return true;
    }

    getPlayersArray() {
      return Array.from(this.players.values());
    }

    getStatus() {
      return {
        transport: this.transport,
        connected: this.connected,
        roomCode: this.roomCode,
        clientId: this.clientId,
        ownerId: this.ownerId,
        isHost: this.isHost,
      };
    }

    _emitPlayers() {
      this._emit('players', {
        players: this.getPlayersArray(),
        ownerId: this.ownerId,
      });
    }

    _emitStatus() {
      this._emit('status', this.getStatus());
    }
  }

  global.LudoNet = new LudoNetManager(global.F4TBridge);
})(window);
