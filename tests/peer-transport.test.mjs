import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';
import FakePeer, { FakeConnection } from './fixtures/fake-peer.mjs';

let server;
let listenOnPeerServers, connectViaPeerServers, PEER_CONNECT_TIMEOUT, PEER_RETRY_DELAY;
const servers = [
  { id: 'primary', label: 'Основной сервер', options: { host: 'primary.example.ru' } },
  { id: 'backup', label: 'Резервный сервер', options: { host: 'backup.example.ru' } },
];

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  ({ listenOnPeerServers, connectViaPeerServers, PEER_CONNECT_TIMEOUT, PEER_RETRY_DELAY } = await server.ssrLoadModule('/src/sync/peerTransport.ts'));
});
after(async () => { await server?.close(); });

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const peers = [];
  const statuses = [];
  const messages = [];
  let opened = 0;
  const createPeer = (options, id) => {
    const peer = id === undefined ? new FakePeer(options) : new FakePeer(id, options);
    peers.push(peer);
    return peer;
  };
  const handlers = {
    createPeer,
    onStatus: (...status) => statuses.push(status),
    onMessage: (message) => messages.push(message),
    onOpen: () => { opened++; },
  };
  return { peers, statuses, messages, handlers, opened: () => opened };
}

test('Ведущий доступен на обоих серверах; отказ основного не закрывает рабочие каналы', (t) => {
  const f = fixture(t);
  const accepted = [];
  const stop = listenOnPeerServers(servers, 'room-id', { ...f.handlers, onConnection: (connection) => accepted.push(connection) });
  t.after(stop);
  assert.deepEqual(f.peers.map((peer) => peer.id), ['room-id', 'room-id']);
  f.peers.forEach((peer) => peer.ready());
  const connection = new FakeConnection();
  f.peers[0].emit('connection', connection);
  connection.ready();
  f.peers[0].disconnect();
  assert.equal(connection.closed, false);
  assert.equal(f.peers[1].open, true);
  t.mock.timers.tick(PEER_RETRY_DELAY);
  assert.equal(f.peers[0].reconnectCalls, 1);
  f.peers[0].ready();
  assert.equal(connection.closed, false);
  assert.deepEqual(f.statuses.at(-1)[0].map((s) => s.state), ['ready', 'ready']);
  assert.deepEqual(accepted, [connection]);
  stop();
  assert.equal(connection.closed, true);
  const calls = f.statuses.length;
  t.mock.timers.tick(PEER_CONNECT_TIMEOUT * 3);
  assert.equal(f.peers.length, 2);
  assert.equal(f.statuses.length, calls);
});

test('Зависшая регистрация ведущего перезапускается отдельно от рабочего резервного сервера', (t) => {
  const f = fixture(t);
  const accepted = [];
  const stop = listenOnPeerServers(servers, 'room-id', { ...f.handlers, onConnection: (connection) => accepted.push(connection) });
  t.after(stop);
  const primary = f.peers[0];
  const backup = f.peers[1];
  backup.ready();
  t.mock.timers.tick(PEER_CONNECT_TIMEOUT);
  assert.equal(primary.destroyed, true);
  assert.equal(backup.destroyed, false);
  t.mock.timers.tick(PEER_RETRY_DELAY);
  assert.equal(f.peers.length, 3);
  assert.equal(f.peers[2].options.host, 'primary.example.ru');
  const late = new FakeConnection();
  primary.emit('connection', late);
  primary.ready();
  assert.equal(late.closed, true);
  assert.equal(accepted.length, 0);
});

test('Клиент предпочитает основной сервер и сохраняет P2P при потере сигналинга', (t) => {
  const f = fixture(t);
  const metadata = { role: 'admin', key: 'secret' };
  const client = connectViaPeerServers(servers, 'room-id', metadata, f.handlers);
  t.after(() => client.close());
  assert.equal(f.peers[0].options.host, 'primary.example.ru');
  f.peers[0].ready();
  const connection = f.peers[0].connections[0];
  assert.deepEqual(connection.metadata, metadata);
  connection.ready();
  client.send({ type: 'hello' });
  assert.deepEqual(connection.sent, [{ type: 'hello' }]);
  f.peers[0].disconnect();
  f.peers[0].emit('error', Object.assign(new Error('Signal server is down'), { type: 'network' }));
  t.mock.timers.tick(PEER_CONNECT_TIMEOUT * 2);
  connection.emit('data', { type: 'state' });
  assert.equal(client.isOpen(), true);
  assert.equal(f.peers.length, 1);
  assert.equal(f.opened(), 1);
  assert.deepEqual(f.messages, [{ type: 'state' }]);
});

test('Клиент ищет ведущего на резервном сервере, если основной доступен, но комнаты на нём нет', (t) => {
  const f = fixture(t);
  const metadata = { role: 'player' };
  const client = connectViaPeerServers(servers, 'room-id', metadata, f.handlers);
  t.after(() => client.close());
  const primary = f.peers[0];
  primary.ready();
  const oldConnection = primary.connections[0];
  primary.emit('error', Object.assign(new Error('Not found'), { type: 'peer-unavailable' }));
  assert.equal(primary.destroyed, true);
  assert.equal(f.peers[1].options.host, 'backup.example.ru');
  f.peers[1].ready();
  f.peers[1].connections[0].ready();
  oldConnection.ready();
  oldConnection.emit('data', 'late message');
  assert.equal(client.isOpen(), true);
  assert.equal(f.opened(), 1);
  assert.deepEqual(f.peers[1].connections[0].metadata, metadata);
  assert.deepEqual(f.messages, []);
});

test('Тайм-аут ограничивает и сигналинг, и открытие канала; после двух неудач поиск начинается заново', (t) => {
  const f = fixture(t);
  const client = connectViaPeerServers(servers, 'room-id', {}, f.handlers);
  t.after(() => client.close());
  const primary = f.peers[0];
  t.mock.timers.tick(PEER_CONNECT_TIMEOUT);
  assert.equal(f.peers.length, 2);
  primary.ready();
  assert.equal(primary.connections.length, 0);
  f.peers[1].ready();
  t.mock.timers.tick(PEER_CONNECT_TIMEOUT);
  assert.equal(f.peers[1].destroyed, true);
  assert.equal(f.statuses.at(-1)[0], 'error');
  t.mock.timers.tick(PEER_RETRY_DELAY);
  assert.equal(f.peers.length, 3);
  assert.equal(f.peers[2].options.host, 'primary.example.ru');
  client.close();
  t.mock.timers.tick(PEER_CONNECT_TIMEOUT * 3);
  assert.equal(f.peers.length, 3);
});

test('Обрыв рабочего канала переключает сервер, поздние события старого канала не мешают восстановлению', (t) => {
  const f = fixture(t);
  const client = connectViaPeerServers(servers, 'room-id', {}, f.handlers);
  t.after(() => client.close());
  f.peers[0].ready();
  const first = f.peers[0].connections[0];
  first.ready();
  first.close();
  assert.equal(f.statuses.at(-1)[0], 'reconnecting');
  f.peers[1].ready();
  const recovered = f.peers[1].connections[0];
  recovered.ready();
  first.emit('close');
  t.mock.timers.tick(PEER_CONNECT_TIMEOUT * 2);
  assert.equal(f.peers.length, 2);
  assert.equal(client.isOpen(), true);
  assert.equal(f.opened(), 2);
});

test('Ошибка несовместимого браузера не вызывает бесконечных перезапусков ведущего', (t) => {
  const f = fixture(t);
  const stop = listenOnPeerServers(servers.slice(0, 1), 'room-id', { ...f.handlers, onConnection() {} });
  t.after(stop);
  f.peers[0].emit('error', Object.assign(new Error('Unsupported'), { type: 'browser-incompatible' }));
  f.peers[0].destroy();
  t.mock.timers.tick(PEER_CONNECT_TIMEOUT * 3);
  assert.equal(f.peers.length, 1);
});
