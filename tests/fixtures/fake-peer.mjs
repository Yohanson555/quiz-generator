import { EventEmitter } from 'node:events';

export class FakeConnection extends EventEmitter {
  constructor(metadata = {}) {
    super();
    this.metadata = metadata;
    this.open = false;
    this.closed = false;
    this.sent = [];
    this.inbox = [];
  }
  ready() {
    this.open = true;
    this.emit('open');
    for (const data of this.inbox.splice(0)) if (!this.closed) this.emit('data', data);
  }
  send(data) {
    this.sent.push(data);
    if (this.partner?.open) this.partner.emit('data', data);
    else this.partner?.inbox.push(data);
  }
  close() {
    if (this.closed) return;
    this.open = false;
    this.closed = true;
    this.emit('close');
    this.partner?.close();
  }
}

export default class FakePeer extends EventEmitter {
  static instances = [];
  constructor(idOrOptions, options) {
    super();
    this.id = typeof idOrOptions === 'string' ? idOrOptions : 'client-' + FakePeer.instances.length;
    this.options = typeof idOrOptions === 'string' ? options : idOrOptions;
    this.open = false;
    this.destroyed = false;
    this.disconnected = false;
    this.connections = [];
    this.reconnectCalls = 0;
    FakePeer.instances.push(this);
  }
  ready() { this.open = true; this.disconnected = false; this.emit('open', this.id); }
  connect(id, options) {
    const connection = new FakeConnection(options.metadata);
    connection.peer = id;
    this.connections.push(connection);
    return connection;
  }
  disconnect() {
    if (this.disconnected) return;
    this.open = false;
    this.disconnected = true;
    this.emit('disconnected');
  }
  reconnect() { this.reconnectCalls++; this.disconnected = false; }
  destroy() {
    if (this.destroyed) return;
    this.disconnect();
    this.destroyed = true;
    this.connections.forEach((connection) => connection.close());
    this.emit('close');
  }
}
