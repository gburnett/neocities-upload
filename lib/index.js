#! /usr/bin/env node
'use strict';

var argv = require('minimist')(process.argv.slice(2)),
    fs = require('fs'),
    nodePath = require('path'),
    NeoCities = require('neocities'),
    prompt = require('prompt'),
    schema = {
        properties: {
            username: {
                message: 'Username please',
                required: true
            },
            password: {
                message: 'Password please',
                required: true,
                hidden: true
            }
        }
    },
    noisy = function noisy(options) {
        return (!options.q && !options.quiet);
    },
    handleResponse = function handleResponse(resp) {
        if (noisy(argv)) {
            console.log(JSON.stringify(resp));
        }
    },
    // Reports an error as one line on stderr and exits 1, instead of
    // crashing with a stack trace.
    fail = function fail(err) {
        var message = err instanceof SyntaxError
            ? 'neocities.org sent a response that is not JSON'
            : err.message;

        console.error('neocities-upload: ' + message);
        process.exit(1);
    },
    mapFiles = function mapFiles(file) {
        var filePath = process.cwd(),
            name = file.replace(filePath + '/', ''),
            path = file.replace(filePath, '.');

        return {
            name: name,
            path: path
        };
    },
    // Lists the files to upload under dir, as absolute paths. Hidden files
    // and folders are left out, and so is any node_modules folder. So are
    // symlinks, which can point outside the folder or nowhere at all; each
    // one skipped is reported on stderr.
    listFiles = function listFiles(dir) {
        return fs.readdirSync(dir, { withFileTypes: true }).reduce(function (files, entry) {
            var file = nodePath.join(dir, entry.name);

            if (entry.name.charAt(0) === '.') {
                return files;
            }
            if (entry.isSymbolicLink()) {
                console.error('Skipping symlink: ' + nodePath.relative(process.cwd(), file));
                return files;
            }
            if (entry.isDirectory()) {
                return entry.name === 'node_modules' ? files : files.concat(listFiles(file));
            }
            return entry.isFile() ? files.concat(file) : files;
        }, []);
    },
    update = function update(credentials) {
        var api = new NeoCities(credentials.username, credentials.password),
            files = listFiles(process.cwd());

        if (files.length === 0) {
            console.error('neocities-upload: no files to upload in ' + process.cwd());
            process.exitCode = 1;
            return;
        }
        api.upload(files.map(mapFiles), handleResponse);
    };

// The neocities client parses each response in its own callback, so an
// error there can only be caught here.
process.on('uncaughtException', fail);

prompt.start();

prompt.get(schema, function (err, result) {
    if (err) {
        return fail(err);
    }
    update(result);
});
