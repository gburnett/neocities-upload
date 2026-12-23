'use strict';

// Preloaded (node --require) into the CLI process under test.
// It replaces the interactive `prompt` module and the network layer used by
// the `neocities` client, so the CLI can run end-to-end without a TTY or the
// real neocities.org API. The real client and its form-data encoding still
// run: the fake request collects the multipart body and records each part.
// Everything that happens is recorded to a JSON file so the test can assert
// on it after the process exits.
//
// Configuration comes from the FAKE_CONFIG environment variable (JSON):
//   credentials  - what the fake prompt answers with
//   promptError  - if set, the fake prompt fails with this message instead
//   body         - raw response body (string) for every request
// FAKE_LOG is the path the recording is written to.

var fs = require('fs'),
    https = require('https'),
    Module = require('module'),
    EventEmitter = require('events'),
    Writable = require('stream').Writable,
    config = JSON.parse(process.env.FAKE_CONFIG || '{}'),
    log = { promptSchemas: [], events: [] },
    originalLoad = Module._load;

process.on('exit', function () {
    fs.writeFileSync(process.env.FAKE_LOG, JSON.stringify(log));
});

Module._load = function (request) {
    if (request === 'prompt') {
        return {
            start: function () {
                log.events.push({ type: 'prompt.start' });
            },
            get: function (schema, callback) {
                log.promptSchemas.push(schema);
                setImmediate(function () {
                    if (config.promptError) {
                        callback(new Error(config.promptError));
                    } else {
                        callback(null, config.credentials);
                    }
                });
            }
        };
    }
    return originalLoad.apply(this, arguments);
};

// Splits a multipart/form-data body into its parts.
function parseMultipart(body, contentType) {
    var boundary = '--' + /boundary=(.+)$/.exec(contentType)[1],
        sections = body.toString('utf8').split(boundary).slice(1, -1);

    return sections.map(function (section) {
        var split = section.indexOf('\r\n\r\n'),
            head = section.slice(0, split),
            content = section.slice(split + 4, -2),
            name = /name="([^"]*)"/.exec(head),
            filename = /filename="([^"]*)"/.exec(head),
            type = /Content-Type: (.+)/i.exec(head);

        return {
            name: name && name[1],
            filename: filename && filename[1],
            contentType: type && type[1].trim(),
            content: content
        };
    });
}

https.request = function (options, onResponse) {
    var chunks = [],
        req = new Writable({
            write: function (chunk, encoding, done) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
                done();
            }
        });

    req.on('finish', function () {
        var headers = options.headers || {},
            contentType = headers['content-type'] || headers['Content-Type'] || '';

        log.events.push({
            type: 'request',
            method: options.method,
            host: options.host,
            path: options.path,
            auth: options.auth,
            parts: contentType.indexOf('multipart/form-data') === 0
                ? parseMultipart(Buffer.concat(chunks), contentType)
                : []
        });
        setImmediate(function () {
            var res = new EventEmitter();

            log.events.push({ type: 'response', path: options.path });
            onResponse(res);
            res.emit('data', config.body);
            res.emit('end');
        });
    });

    return req;
};
