import process from 'node:process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'ava';
import esmock from 'esmock';

const generateSettings = (options = {}) => ({
	pkg: {
		name: 'update-notifier-tester',
		version: '0.0.2',
	},
	distTag: options.distTag,
});

let argv;
let configstorePaths;

test.beforeEach(() => {
	// Prevents NODE_ENV 'test' default behavior which disables `update-notifier`
	process.env.NODE_ENV = 'ava-test';

	argv = [...process.argv];
	configstorePaths = [];
});

test.afterEach(() => {
	delete process.env.NO_UPDATE_NOTIFIER;
	process.argv = argv;

	setTimeout(() => {
		for (const configstorePath of configstorePaths) {
			try {
				fs.unlinkSync(configstorePath);
			} catch {}
		}
	}, 10_000);
});

test('fetch info', async t => {
	const updateNotifier = await esmock('../index.js', undefined, {'is-in-ci': false});
	configstorePaths.push(updateNotifier(generateSettings()).config.path);
	const update = await updateNotifier(generateSettings()).fetchInfo();
	console.log(update);
	t.is(update.latest, '0.0.2');
});

test('fetch info with dist-tag', async t => {
	const updateNotifier = await esmock('../index.js', undefined, {'is-in-ci': false});
	configstorePaths.push(updateNotifier(generateSettings()).config.path);
	const update = await updateNotifier(generateSettings({distTag: '0.0.3-rc1'})).fetchInfo();
	t.is(update.latest, '0.0.3-rc1');
});

test('don\'t initialize configStore when NO_UPDATE_NOTIFIER is set', async t => {
	const updateNotifier = await esmock('../index.js', undefined, {'is-in-ci': false});
	configstorePaths.push(updateNotifier(generateSettings()).config.path);
	process.env.NO_UPDATE_NOTIFIER = '1';
	const notifier = updateNotifier(generateSettings());
	t.is(notifier.config, undefined);
});

test('don\'t initialize configStore when --no-update-notifier is set', async t => {
	const updateNotifier = await esmock('../index.js', undefined, {'is-in-ci': false});
	configstorePaths.push(updateNotifier(generateSettings()).config.path);
	process.argv.push('--no-update-notifier');
	const notifier = updateNotifier(generateSettings());
	t.is(notifier.config, undefined);
});

test('don\'t initialize configStore when NODE_ENV === "test"', async t => {
	process.env.NODE_ENV = 'test';
	const updateNotifier = await esmock('../index.js', undefined, {'is-in-ci': false});
	const notifier = updateNotifier(generateSettings());
	t.is(notifier.config, undefined);
});

test('check exposes cached update and clears it', async t => {
	const UpdateNotifier = await esmock('../update-notifier.js', {
		'is-in-ci': false,
	});
	const notifier = new UpdateNotifier({
		pkg: {
			name: 'update-notifier-cached-update-test',
			version: '1.0.0',
		},
	});
	configstorePaths.push(notifier.config.path);
	notifier.config.set('update', {
		latest: '2.0.0',
		current: '0.9.0',
		type: 'major',
		name: 'update-notifier-cached-update-test',
	});

	notifier.check();

	t.deepEqual(notifier.update, {
		latest: '2.0.0',
		current: '1.0.0',
		type: 'major',
		name: 'update-notifier-cached-update-test',
	});
	t.is(notifier.config.get('update'), undefined);
});

test('check skips background fetch while update interval has not elapsed', async t => {
	let spawnCalled = false;
	const UpdateNotifier = await esmock('../update-notifier.js', {
		'is-in-ci': false,
		'node:child_process': {
			spawn() {
				spawnCalled = true;
			},
		},
	});
	const notifier = new UpdateNotifier({
		pkg: {
			name: 'update-notifier-fresh-interval-test',
			version: '1.0.0',
		},
	});
	configstorePaths.push(notifier.config.path);

	notifier.check();

	t.false(spawnCalled);
});

test('check spawns detached background fetch when interval has elapsed', async t => {
	const spawnCalls = [];
	let unrefCalled = false;
	const UpdateNotifier = await esmock('../update-notifier.js', {
		'is-in-ci': false,
		'node:child_process': {
			spawn(...arguments_) {
				spawnCalls.push(arguments_);

				return {
					unref() {
						unrefCalled = true;
					},
				};
			},
		},
	});
	const notifier = new UpdateNotifier({
		pkg: {
			name: 'update-notifier-expired-interval-test',
			version: '1.0.0',
		},
		updateCheckInterval: 0,
	});
	configstorePaths.push(notifier.config.path);
	notifier.config.set('lastUpdateCheck', 0);

	notifier.check();

	t.is(spawnCalls.length, 1);
	const [command, arguments_, options] = spawnCalls[0];
	t.is(command, process.execPath);
	t.is(path.basename(arguments_[0]), 'check.js');
	t.deepEqual(JSON.parse(arguments_[1]), {
		pkg: {
			name: 'update-notifier-expired-interval-test',
			version: '1.0.0',
		},
		distTag: 'latest',
		updateCheckInterval: 0,
	});
	t.deepEqual(options, {
		detached: true,
		stdio: 'ignore',
	});
	t.true(unrefCalled);
});
