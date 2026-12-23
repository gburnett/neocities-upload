'use strict';

// Characterisation tests: these pin down what the CLI does *today*, including
// behaviour that is arguably wrong. If a refactor changes one of these, the
// failure is a prompt to decide whether the change is intended.

var test = require('node:test'),
    assert = require('node:assert/strict'),
    childProcess = require('child_process'),
    fs = require('fs'),
    os = require('os'),
    path = require('path'),
    CLI = path.join(__dirname, '..', 'lib', 'index.js'),
    FAKE = path.join(__dirname, 'support', 'fake-environment.js'),
    CREDENTIALS = { username: 'alice', password: 's3cret' },
    SUCCESS = { result: 'success', message: 'your file(s) have been successfully uploaded' };

function tempDir(prefix) {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// Writes { 'relative/path': 'contents' } into dir, creating folders.
function writeFiles(dir, files) {
    Object.keys(files).forEach(function (name) {
        var file = path.join(dir, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, files[name]);
    });
}

// The environment for the CLI process. node --test sets FORCE_COLOR when its
// own output is a terminal; passed on, it would make console.log colour the
// CLI's output, so the colour variables are left out.
function cliEnv(extra) {
    var env = Object.assign({}, process.env, extra);
    delete env.FORCE_COLOR;
    delete env.NO_COLOR;
    delete env.NODE_DISABLE_COLORS;
    return env;
}

// Runs the CLI with the site folder as its working directory.
// setup(site) may add files, links or folders before the run.
function runCli(args, config, setup) {
    var logDir = tempDir('neocities-upload-log-'),
        site = tempDir('neocities-upload-site-'),
        logFile = path.join(logDir, 'log.json'),
        result,
        log;

    if (setup) {
        setup(site);
    }
    result = childProcess.spawnSync(process.execPath, ['--require', FAKE, CLI].concat(args), {
        cwd: site,
        encoding: 'utf8',
        timeout: 10000,
        env: cliEnv({
            FAKE_CONFIG: JSON.stringify(config),
            FAKE_LOG: logFile
        })
    });
    log = JSON.parse(fs.readFileSync(logFile, 'utf8'));

    fs.rmSync(logDir, { recursive: true, force: true });
    fs.rmSync(site, { recursive: true, force: true });

    return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
        prompts: log.promptSchemas,
        requests: log.events.filter(function (e) { return e.type === 'request'; })
    };
}

function ok(setup) {
    return runCli([], { credentials: CREDENTIALS, body: JSON.stringify(SUCCESS) }, setup);
}

// The uploaded parts as { name: content }, so file order doesn't matter.
function uploaded(run) {
    var files = {};
    run.requests[0].parts.forEach(function (part) {
        files[part.name] = part.content;
    });
    return files;
}

test('asks once for a required username and a hidden, required password', function () {
    var run = ok(function (site) { writeFiles(site, { 'index.html': 'hi' }); });

    assert.deepEqual(run.prompts, [{
        properties: {
            username: { message: 'Username please', required: true },
            password: { message: 'Password please', required: true, hidden: true }
        }
    }]);
});

test('uploads every visible file in one request, named by its path from the working folder', function () {
    var run = ok(function (site) {
        writeFiles(site, { 'index.html': '<h1>hi</h1>', 'css/site.css': 'body {}', 'a/b/c.txt': 'deep' });
    });

    assert.equal(run.status, 0);
    assert.equal(run.requests.length, 1);
    assert.deepEqual(
        { method: run.requests[0].method, host: run.requests[0].host, path: run.requests[0].path, auth: run.requests[0].auth },
        { method: 'post', host: 'neocities.org', path: '/api/upload', auth: 'alice:s3cret' }
    );
    assert.deepEqual(uploaded(run), { 'index.html': '<h1>hi</h1>', 'css/site.css': 'body {}', 'a/b/c.txt': 'deep' });
});

test('sends each file with its base name as the filename and a type guessed from its extension', function () {
    var run = ok(function (site) { writeFiles(site, { 'css/site.css': 'body {}' }); });

    assert.deepEqual(run.requests[0].parts, [
        { name: 'css/site.css', filename: 'site.css', contentType: 'text/css', content: 'body {}' }
    ]);
});

test('skips dotfiles and everything inside dot-folders', function () {
    var run = ok(function (site) {
        writeFiles(site, { 'index.html': 'hi', '.env': 'SECRET=1', '.git/config': 'x', 'css/.DS_Store': 'x' });
    });

    assert.deepEqual(Object.keys(uploaded(run)), ['index.html']);
});

test('skips node_modules folders at any depth, but uploads other files that are not hidden', function () {
    var run = ok(function (site) {
        writeFiles(site, {
            'index.html': 'hi',
            'package.json': '{}',
            'node_modules/x/index.js': 'm',
            'js/node_modules/y/index.js': 'm',
            'js/app.js': 'app'
        });
    });

    assert.deepEqual(Object.keys(uploaded(run)).sort(), ['index.html', 'js/app.js', 'package.json']);
});

test('skips a symlink to a file outside the working folder, and says so on stderr', function () {
    var outside = tempDir('neocities-upload-outside-'),
        run;

    fs.writeFileSync(path.join(outside, 'private.txt'), 'not for the site');
    run = ok(function (site) {
        writeFiles(site, { 'index.html': 'hi' });
        fs.symlinkSync(path.join(outside, 'private.txt'), path.join(site, 'linked.txt'));
    });
    fs.rmSync(outside, { recursive: true, force: true });

    assert.equal(run.status, 0);
    assert.deepEqual(uploaded(run), { 'index.html': 'hi' });
    assert.equal(run.stderr, 'Skipping symlink: linked.txt\n');
});

test('skips symlinks inside the working folder too, to files and to folders', function () {
    var run = ok(function (site) {
        writeFiles(site, { 'index.html': 'hi', 'real/page.html': 'page' });
        fs.symlinkSync(path.join(site, 'index.html'), path.join(site, 'home.html'));
        fs.symlinkSync(path.join(site, 'real'), path.join(site, 'alias'));
    });

    assert.deepEqual(uploaded(run), { 'index.html': 'hi', 'real/page.html': 'page' });
    assert.match(run.stderr, /^Skipping symlink: home\.html$/m);
    assert.match(run.stderr, /^Skipping symlink: alias$/m);
});

test('with nothing to upload, says so and exits 1 without sending a request', function () {
    var run = ok(function (site) { writeFiles(site, { '.env': 'hidden only' }); });

    assert.equal(run.status, 1);
    assert.deepEqual(run.requests, []);
    assert.equal(run.stdout, '');
    assert.match(run.stderr, /^neocities-upload: no files to upload in .*neocities-upload-site-.*\n$/);
});

test('prints the response as a single line of JSON and exits 0', function () {
    var run = ok(function (site) { writeFiles(site, { 'index.html': 'hi' }); });

    assert.equal(run.status, 0);
    assert.equal(run.stdout, JSON.stringify(SUCCESS) + '\n');
    assert.equal(run.stderr, '');
});

test('prints an API error response as ordinary output and still exits 0', function () {
    var error = { result: 'error', error_type: 'invalid_auth', message: 'invalid credentials' },
        run = runCli([], { credentials: CREDENTIALS, body: JSON.stringify(error) }, function (site) {
            writeFiles(site, { 'index.html': 'hi' });
        });

    assert.equal(run.status, 0);
    assert.equal(run.stdout, JSON.stringify(error) + '\n');
});

['-q', '--quiet'].forEach(function (flag) {
    test(flag + ' uploads as usual but prints nothing', function () {
        var run = runCli([flag], { credentials: CREDENTIALS, body: JSON.stringify(SUCCESS) }, function (site) {
            writeFiles(site, { 'index.html': 'hi' });
        });

        assert.equal(run.status, 0);
        assert.deepEqual(uploaded(run), { 'index.html': 'hi' });
        assert.equal(run.stdout, '');
    });
});

test('ignores positional arguments and uploads the working folder anyway', function () {
    var run = runCli(['some/other/dir'], { credentials: CREDENTIALS, body: JSON.stringify(SUCCESS) }, function (site) {
        writeFiles(site, { 'index.html': 'hi' });
    });

    assert.equal(run.status, 0);
    assert.deepEqual(uploaded(run), { 'index.html': 'hi' });
});

test('skips a broken symlink and uploads the rest', function () {
    var run = ok(function (site) {
        writeFiles(site, { 'index.html': 'hi' });
        fs.symlinkSync(path.join(site, 'nowhere'), path.join(site, 'broken'));
    });

    assert.equal(run.status, 0);
    assert.deepEqual(uploaded(run), { 'index.html': 'hi' });
    assert.equal(run.stderr, 'Skipping symlink: broken\n');
});

test('a prompt failure prints a one-line error and exits 1', function () {
    var run = runCli([], { promptError: 'canceled' }, function (site) { writeFiles(site, { 'index.html': 'hi' }); });

    assert.equal(run.status, 1);
    assert.equal(run.stdout, '');
    assert.equal(run.stderr, 'neocities-upload: canceled\n');
    assert.deepEqual(run.requests, []);
});

test('a response that is not JSON prints a one-line error and exits 1, after the upload was sent', function () {
    var run = runCli([], { credentials: CREDENTIALS, body: '<html>Service Unavailable</html>' }, function (site) {
        writeFiles(site, { 'index.html': 'hi' });
    });

    assert.equal(run.status, 1);
    assert.equal(run.requests.length, 1);
    assert.equal(run.stdout, '');
    assert.equal(run.stderr, 'neocities-upload: neocities.org sent a response that is not JSON\n');
});
