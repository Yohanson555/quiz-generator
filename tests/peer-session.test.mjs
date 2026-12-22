import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';

let server;
let startPeerHost, connectPlayer, connectRemote, createGameStore, FakePeer, FakeConnection;
const root = fileURLToPath(new URL('../', import.meta.url));

before(async () => {
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    resolve: { alias: { peerjs: fileURLToPath(new URL('./fixtures/fake-peer.mjs', import.meta.url)) } },
    define: { 'import.meta.env': JSON.stringify({
      VITE_PEER_HOST: 'primary.example.ru',
      VITE_PEER_BACKUP_HOST: 'backup.example.ru',
    }) },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  ({ default: FakePeer, FakeConnection } = await server.ssrLoadModule('/tests/fixtures/fake-peer.mjs'));
  ({ startPeerHost, connectPlayer, connectRemote } = await server.ssrLoadModule('/src/sync/peer.ts'));
  ({ createGameStore } = await server.ssrLoadModule('/src/store/store.ts'));
});
after(async () => { await server?.close(); });

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 100000 });
  const previous = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage };
  const values = new Map();
  const cleanups = [];
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  t.after(() => {
    for (const cleanup of cleanups.reverse()) cleanup();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  FakePeer.instances = [];
  const quiz = {
    id: 'test-quiz', title: 'Test', intro: null, outro: null,
    settings: { timerSeconds: 60, breakEvery: 0, autoStartTimer: false, sound: false },
    questions: [{ id: 'q01', question: { text: 'Public question' }, answer: { text: 'Private correct answer' } }],
  };
  const session = createGameStore(quiz, { mode: 'local' });
  const statuses = [];
  const stop = startPeerHost(session, quiz.id, 'room12', 'secret-key', (status) => statuses.push(status));
  cleanups.push(stop);
  assert.equal(FakePeer.instances.length, 2);
  const hosts = [...FakePeer.instances];
  hosts.forEach((peer) => peer.ready());
  return { quiz, session, hosts, statuses, cleanup: (callback) => cleanups.push(callback) };
}

function pair(clientPeer, hostPeer) {
  clientPeer.ready();
  const outgoing = clientPeer.connections[0];
  const incoming = new FakeConnection(outgoing.metadata);
  outgoing.partner = incoming;
  incoming.partner = outgoing;
  // В настоящем PeerJS входящие каналы также принадлежат принимающему peer.
  hostPeer.connections.push(incoming);
  hostPeer.emit('connection', incoming);
  incoming.ready();
  outgoing.ready();
  return { outgoing, incoming };
}

test('Капитан регистрируется и сдаёт ответ через резервный сервер, не получая состояние ведущего', (t) => {
  const f = fixture(t);
  f.session.store.dispatch(f.session.actions.setJoinOpen(true));
  const views = [];
  const errors = [];
  const client = connectPlayer(f.quiz.id, 'room12', 'device-token', {
    onView: (view) => views.push(view), onError: (error) => errors.push(error), onStatus() {},
  });
  f.cleanup(() => client.close());
  const primaryClient = FakePeer.instances[2];
  primaryClient.ready();
  primaryClient.emit('error', Object.assign(new Error('Host unavailable on primary'), { type: 'peer-unavailable' }));
  const backupClient = FakePeer.instances[3];
  assert.equal(backupClient.options.host, 'backup.example.ru');
  const { incoming } = pair(backupClient, f.hosts[1]);
  client.join('Team Alpha');
  assert.equal(views.at(-1).team.name, 'Team Alpha');
  assert.equal(f.session.store.getState().game.teams.length, 1);
  assert.equal(Object.keys(f.session.store.getState().game.presence).length, 1);
  client.answer('q01', 'Our answer');
  assert.equal(views.at(-1).answer.text, 'Our answer');
  assert.deepEqual(errors, []);
  assert.equal(incoming.sent.every((message) => message.type === 'p-view' || message.type === 'p-error'), true);
  assert.equal(JSON.stringify(incoming.sent).includes('Private correct answer'), false);

  f.hosts[0].disconnect();
  t.mock.timers.tick(2500);
  assert.equal(client.isOpen(), true);
  assert.equal(f.statuses.at(-1).state, 'ready');
  assert.equal(f.statuses.at(-1).players, 1);
  assert.equal(Object.keys(f.session.store.getState().game.presence).length, 1);
});

test('Правильный ключ пульта сохраняет управление через резервный сервер', (t) => {
  const f = fixture(t);
  const states = [];
  const client = connectRemote(f.quiz.id, 'room12', 'secret-key', {
    onState: (state) => states.push(state), onStatus() {},
  });
  f.cleanup(() => client.close());
  FakePeer.instances[2].emit('error', Object.assign(new Error('Network failed'), { type: 'network' }));
  pair(FakePeer.instances[3], f.hosts[1]);
  assert.equal(client.isOpen(), true);
  assert.ok(states.length > 0);
  client.send(f.session.actions.setJoinOpen(true));
  assert.equal(f.session.store.getState().game.joinOpen, true);
  assert.equal(f.statuses.at(-1).peers, 1);
});

test('После обрыва канала капитан находит прежнюю команду и принятый ответ через резервный сервер', (t) => {
  const f = fixture(t);
  f.session.store.dispatch(f.session.actions.setJoinOpen(true));
  const views = [];
  const client = connectPlayer(f.quiz.id, 'room12', 'same-device-token', {
    onView: (view) => views.push(view), onError() {}, onStatus() {},
  });
  f.cleanup(() => client.close());
  const primary = pair(FakePeer.instances[2], f.hosts[0]);
  client.join('Team Alpha');
  client.answer('q01', 'Saved answer');
  const originalTeamId = views.at(-1).team.id;
  primary.outgoing.close();
  pair(FakePeer.instances[3], f.hosts[1]);
  assert.equal(views.at(-1).team.id, originalTeamId);
  assert.equal(views.at(-1).answer.text, 'Saved answer');
  assert.equal(f.session.store.getState().game.teams.length, 1);
  assert.equal(f.session.store.getState().game.presence[originalTeamId], true);
  assert.equal(f.statuses.at(-1).players, 1);
  const updates = views.length;
  primary.incoming.ready();
  primary.incoming.emit('data', { type: 'p-join', token: 'same-device-token', name: 'Late duplicate' });
  assert.equal(views.length, updates);
  assert.equal(f.session.store.getState().game.teams[0].name, 'Team Alpha');
});

test('Отказ в доступе не обходит проверку ключа через резервный сервер', (t) => {
  const f = fixture(t);
  const statuses = [];
  const states = [];
  const client = connectRemote(f.quiz.id, 'room12', 'wrong-key', {
    onState: (state) => states.push(state), onStatus: (status) => statuses.push(status),
  });
  f.cleanup(() => client.close());
  pair(FakePeer.instances[2], f.hosts[0]);
  assert.equal(statuses.at(-1), 'denied');
  assert.equal(client.isOpen(), false);
  assert.deepEqual(states, []);
  client.send(f.session.actions.setJoinOpen(true));
  assert.equal(f.session.store.getState().game.joinOpen, false);
  const count = FakePeer.instances.length;
  t.mock.timers.tick(40000);
  assert.equal(FakePeer.instances.length, count);
  assert.equal(statuses.at(-1), 'denied');
});
