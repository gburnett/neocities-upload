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
    // and folders are left out. So are symlinks, which can point outside the
    // folder or nowhere at all; each one skipped is reported on stderr.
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
                return files.concat(listFiles(file));
            }
            return entry.isFile() ? files.concat(file) : files;
        }, []);
    },
    update = function update(credentials) {
        var api = new NeoCities(credentials.username, credentials.password);

        api.upload(listFiles(process.cwd()).map(mapFiles), handleResponse);
    };

try {
    prompt.start();

    prompt.get(schema, function (err, result) {
        if (err) {
            throw err;
        }
        update(result);
    });
} catch (e) {
    console.log(e);
}
