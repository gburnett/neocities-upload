neocities-upload
================

Upload local files to a [neocities](http://neocities.org) site.

Install
-------
Requires Node.js 22 or later.

```bash
npm install -g neocities-upload
```

Usage
-----
To upload local files to your neocities site:
```bash
neocities-upload
```
Input your neocities login credentials at the prompt.
This will upload any visible files in the current working directory, or subdirectories, to your neocities site.
Uploaded files will retain the names used locally and overwrite any existing file of the same name.
Success or failure is indicated in a string of json.

To upload without printing the result, add `-q` or `--quiet`:
```bash
neocities-upload --quiet
```
