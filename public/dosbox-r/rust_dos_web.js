/* @ts-self-types="./rust_dos_web.d.ts" */

/**
 * The emulated PC, as the page sees it.
 */
export class Machine {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        MachineFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_machine_free(ptr, 0);
    }
    /**
     * The contents of the archive's file `path`, one that
     * `plan_archive_drives` or `more_archive_files` asked for, with its
     * DOS `time` and `date` in the archive.
     * @param {string} path
     * @param {Uint8Array} data
     * @param {number} time
     * @param {number} date
     */
    add_archive_file(path, data, time, date) {
        const ptr0 = passStringToWasm0(path, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArray8ToWasm0(data, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        wasm.machine_add_archive_file(this.__wbg_ptr, ptr0, len0, ptr1, len1, time, date);
    }
    /**
     * The archive's folders that `plan_archive_drives` makes drives of
     * (`/`-separated, from its top), whose changes the page keeps
     * (`keep_archive_folder`).
     * @returns {string[]}
     */
    archive_folders() {
        const ret = wasm.machine_archive_folders(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * The selected fixed display ratio, or `none` for native pixels.
     * @returns {string}
     */
    aspect() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.machine_aspect(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * The drive letters that the automount folder of a `?zip=` archive
     * with the files and folders `paths` (as `plan_archive_drives` takes
     * them) takes, which a `?dir=` directory is then not given.
     * @param {string[]} paths
     * @returns {Uint8Array}
     */
    static automount_drives(paths) {
        const ptr0 = passArrayJsValueToWasm0(paths, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_automount_drives(ptr0, len0);
        var v2 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v2;
    }
    /**
     * Start a disk or CD image of `size` bytes, zeros until `write_image`
     * fills them in, for `mount_image`. `stored` is how many bytes the
     * page knows it will fill in one piece at a time (C: as the browser
     * keeps it), or 0: the module's memory grows for them at once.
     * @param {number} size
     * @param {number} stored
     */
    begin_image(size, stored) {
        wasm.machine_begin_image(this.__wbg_ptr, size, stored);
    }
    /**
     * Start DOS: the shell, with a box above its first prompt that has
     * `notes` under the emulator's name, then the `[autoexec]` lines of
     * the configuration and of its overrides, C:\AUTOEXEC.BAT and the
     * command lines `commands`. A disk image mounted with -boot (a
     * `?zip=` archive's `[drives]`) boots in place of C:\AUTOEXEC.BAT, as
     * in the program (`boot::after_autoexec`), unless there are
     * `commands` or `game` says a game profile is launched next, which
     * run in DOS, as a game launched in the program does. Returns what
     * the visitor is told of that: why the drive doesn't boot.
     * @param {string[]} notes
     * @param {string[]} commands
     * @param {boolean} game
     * @returns {string | undefined}
     */
    boot(notes, commands, game) {
        const ptr0 = passArrayJsValueToWasm0(notes, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArrayJsValueToWasm0(commands, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.machine_boot(this.__wbg_ptr, ptr0, len0, ptr1, len1, game);
        let v3;
        if (ret[0] !== 0) {
            v3 = getStringFromWasm0(ret[0], ret[1]);
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v3;
    }
    /**
     * @returns {boolean}
     */
    box_drawing() {
        const ret = wasm.machine_box_drawing(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Every file and directory on C:, as JSON (saves.js):
     * `[{path, long, dir, size, time, date}]`, each path a DOS path as
     * `put_file` takes it and `long` the same path with the long names
     * where there are, as `put_file`'s `long`, a directory before what
     * it holds. A directory that can't be read has an `error` and none of
     * what it holds.
     * @returns {string}
     */
    c_files() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.machine_c_files(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Bytes in each piece of an image, as `written_chunks` and
     * `image_chunk` count them.
     * @returns {number}
     */
    static chunk_size() {
        const ret = wasm.machine_chunk_size();
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    code_page() {
        const ret = wasm.machine_code_page(this.__wbg_ptr);
        return ret;
    }
    /**
     * The commands that the override `text` runs when the machine starts,
     * as `new` takes them: its `[autoexec]` and its `[launch]`. The page
     * shows them to a player who came by a link on another site.
     * @param {string} text
     * @returns {string[]}
     */
    static config_commands(text) {
        const ptr0 = passStringToWasm0(text, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_config_commands(ptr0, len0);
        var v2 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v2;
    }
    /**
     * The problems of the lines of the configuration text `text`, with
     * line numbers in it. Settings before its first `[section]` are among
     * them: as an override, `new` leaves them out. With `archive`, the
     * text is a `?zip=` archive's, whose `[drives]` lines
     * `mount_archive_drives` tells of instead.
     * @param {string} text
     * @param {boolean} archive
     * @returns {string[]}
     */
    static config_warnings(text, archive) {
        const ptr0 = passStringToWasm0(text, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_config_warnings(ptr0, len0, archive);
        var v2 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v2;
    }
    /**
     * Emulated instructions per millisecond, as the speed setting or the
     * host's speed makes them.
     * @returns {number}
     */
    cycles() {
        const ret = wasm.machine_cycles(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * What the server directory's drive `drive` has changed now, files
     * and folders: each [path, contents, date], contents and date null
     * for a folder, as `mount_dir` takes them. Empty for a drive that
     * isn't a server directory's.
     * @param {number} drive
     * @returns {Array<any>}
     */
    dir_entries(drive) {
        const ret = wasm.machine_dir_entries(this.__wbg_ptr, drive);
        return ret;
    }
    /**
     * How many files of the directory in `drive` had to be downloaded
     * when a program opened them.
     * @param {number} drive
     * @returns {number}
     */
    dir_fetched(drive) {
        const ret = wasm.machine_dir_fetched(this.__wbg_ptr, drive);
        return ret >>> 0;
    }
    /**
     * How many files programs have open on the drive `drive`, which
     * `dir_replace` would close.
     * @param {number} drive
     * @returns {number}
     */
    dir_files_open(drive) {
        const ret = wasm.machine_dir_files_open(this.__wbg_ptr, drive);
        return ret >>> 0;
    }
    /**
     * Whether the contents of the file at `path` in the index of the
     * directory in `drive` are here already: true for no such file or
     * drive, which has nothing to fetch.
     * @param {number} drive
     * @param {string} path
     * @returns {boolean}
     */
    dir_has(drive, path) {
        const ptr0 = passStringToWasm0(path, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_dir_has(this.__wbg_ptr, drive, ptr0, len0);
        return ret !== 0;
    }
    /**
     * The contents of the file at `path` in the index of the directory
     * in `drive`, which the page fetched before a program opened it.
     * Returns whether they were taken.
     * @param {number} drive
     * @param {string} path
     * @param {Uint8Array} data
     * @returns {boolean}
     */
    dir_put(drive, path, data) {
        const ptr0 = passStringToWasm0(path, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArray8ToWasm0(data, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.machine_dir_put(this.__wbg_ptr, drive, ptr0, len0, ptr1, len1);
        return ret !== 0;
    }
    /**
     * Put `entries` ([path, contents or null for a folder, date in
     * milliseconds since 1970], as `mount_dir` takes them) in place of
     * what programs changed on the server directory's drive `drive`, and
     * mount it again over the same files of the server. The next
     * `take_dir_changes` gives the differences for the page to keep.
     * Mounting the drive again closes the files programs have open on it
     * (`dir_files_open`).
     * @param {number} drive
     * @param {Array<any>} entries
     */
    dir_replace(drive, entries) {
        const ret = wasm.machine_dir_replace(this.__wbg_ptr, drive, entries);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * The DOS paths on C: of the files at the relative paths `paths`
     * ("Keen 4/KEEN4E.EXE"): each name in a directory made an 8.3 name
     * with the others there, as host directories' long names are (see
     * `disk::short_names`), so the same files always get the same names.
     * @param {string[]} paths
     * @returns {string[]}
     */
    static dos_paths(paths) {
        const ptr0 = passArrayJsValueToWasm0(paths, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_dos_paths(ptr0, len0);
        var v2 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v2;
    }
    /**
     * The mounted drives, as JSON: for each its letter, type (as
     * `DriveKind::name` has it), label, image file name, size in bytes and
     * whether it is read-only.
     * @returns {string}
     */
    drives() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.machine_drives(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Whether EXIT turned the machine off.
     * @returns {boolean}
     */
    exit_requested() {
        const ret = wasm.machine_exit_requested(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * The size, time and date of the file at the DOS path `path` on C:
     * (as `put_file` takes it), or nothing if there is no file there.
     * @param {string} path
     * @returns {Uint32Array | undefined}
     */
    file_stamp(path) {
        const ptr0 = passStringToWasm0(path, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_file_stamp(this.__wbg_ptr, ptr0, len0);
        let v2;
        if (ret[0] !== 0) {
            v2 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        }
        return v2;
    }
    /**
     * How to scale the picture up: `sharp`, `hard` or `linear`
     * (`filter`).
     * @returns {string}
     */
    filter() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.machine_filter(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Make C: a new, empty hard disk of `megabytes` MB, in place of what
     * was there.
     * @param {number} megabytes
     */
    format_c(megabytes) {
        const ret = wasm.machine_format_c(this.__wbg_ptr, megabytes);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * The screen position at (`u`, `v`), 0 to 1 across and down the
     * canvas, bent as the CRT shader bends the picture: x and y in screen
     * pixels, outside the screen on the black around a curved one.
     * @param {number} u
     * @param {number} v
     * @returns {Float32Array}
     */
    frame_point(u, v) {
        const ret = wasm.machine_frame_point(this.__wbg_ptr, u, v);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Whether the page hides the browser's pointer over the picture, as
     * the rust-dos program does with the host's
     * (`video::overlay::hides_host_pointer`): the built-in Windows'
     * cursor is drawn where the mouse is, or a program hid Windows'
     * cursor. The settings window keeps the browser's.
     * @returns {boolean}
     */
    hides_pointer() {
        const ret = wasm.machine_hides_pointer(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * The piece `index` of `drive`'s image, or nothing if it is zeros.
     * @param {number} drive
     * @param {number} index
     * @returns {Uint8Array | undefined}
     */
    image_chunk(drive, index) {
        const ret = wasm.machine_image_chunk(this.__wbg_ptr, drive, index);
        let v1;
        if (ret[0] !== 0) {
            v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v1;
    }
    /**
     * The size in bytes of `drive`'s image, if it is a disk image held in
     * memory (else 0).
     * @param {number} drive
     * @returns {number}
     */
    image_size(drive) {
        const ret = wasm.machine_image_size(this.__wbg_ptr, drive);
        return ret;
    }
    /**
     * Whether an image of `bytes` bytes has the size of a floppy disk's,
     * which is what makes it one.
     * @param {number} bytes
     * @returns {boolean}
     */
    static is_floppy_size(bytes) {
        const ret = wasm.machine_is_floppy_size(bytes);
        return ret !== 0;
    }
    /**
     * The changes the page keeps by `scope` for the archive's folder
     * `folder` (one of `archive_folders`): each [path, contents or null
     * for a folder, date in milliseconds since 1970], as `mount_dir`
     * takes them. Its drive starts with them, and `take_dir_changes`
     * gives its changes by `scope`, as a server directory's.
     * @param {string} folder
     * @param {string} scope
     * @param {Array<any>} saved
     */
    keep_archive_folder(folder, scope, saved) {
        const ptr0 = passStringToWasm0(folder, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(scope, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        wasm.machine_keep_archive_folder(this.__wbg_ptr, ptr0, len0, ptr1, len1, saved);
    }
    /**
     * A key went down on the page, as its `KeyboardEvent` has it: `code`
     * is the key, `key` what it types with the keyboard layout, and
     * `alt_graph` whether AltGr is held. Returns whether the machine took
     * the key, which the page then keeps from the browser.
     * @param {string} code
     * @param {string} key
     * @param {boolean} alt_graph
     * @returns {boolean}
     */
    key_down(code, key, alt_graph) {
        const ptr0 = passStringToWasm0(code, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.machine_key_down(this.__wbg_ptr, ptr0, len0, ptr1, len1, alt_graph);
        return ret !== 0;
    }
    /**
     * A key went up on the page. Only keys the machine saw go down come
     * up for it.
     * @param {string} code
     * @returns {boolean}
     */
    key_up(code) {
        const ptr0 = passStringToWasm0(code, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_key_up(this.__wbg_ptr, ptr0, len0);
        return ret !== 0;
    }
    /**
     * Launch the game `query` names (its id or its name) at startup: its
     * settings, and the commands that start it, after the startup
     * commands.
     * @param {string} query
     */
    launch_game(query) {
        const ptr0 = passStringToWasm0(query, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_launch_game(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Send the emulator's log to the browser console.
     */
    log_to_console() {
        wasm.machine_log_to_console(this.__wbg_ptr);
    }
    /**
     * Whether the monitor is monochrome (`monochrome`): the picture comes
     * in its phosphor's colour, and the CRT looks leave out their colour
     * mask.
     * @returns {boolean}
     */
    mono() {
        const ret = wasm.machine_mono(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * The indices in `plan_archive_drives`'s paths of more files the
     * drives need, now that those it asked for are here (an image that
     * is a CUE sheet by its contents needs its tracks). The page hands
     * these over too, and asks again until none is left.
     * @returns {Uint32Array}
     */
    more_archive_files() {
        const ret = wasm.machine_more_archive_files(this.__wbg_ptr);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Mount the drives that `plan_archive_drives` read, in place of what
     * is in them. Returns JSON: `mounted`, a message for each drive;
     * `taken`, the paths of the archive's files that the drives took,
     * which aren't copied to C:; `dirs`, the folder drives whose changes
     * the page keeps, each {drive, scope}; and `warnings`, for
     * the lines that can't be used, the drives that couldn't be mounted
     * among them.
     * @returns {string}
     */
    mount_archive_drives() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.machine_mount_archive_drives(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Mount the directory on a web server that `index` lists (the text of
     * its rust-dos-index.json, see `mount_listing`) as the drive `drive`,
     * named `label` (`dir_drives`). Its files are downloaded as programs
     * open them: `fetch` is called with a file's path in the index and
     * gives its contents as a Uint8Array, or null if they couldn't be
     * downloaded, before it returns. The drive's changes are those the
     * page kept by `scope` (the directory's address): `saved` lists them,
     * each as [path, contents or null for a folder, date in milliseconds
     * since 1970]. Returns the number of files.
     * @param {number} drive
     * @param {string} label
     * @param {string} index
     * @param {Function} fetch
     * @param {string} scope
     * @param {Array<any>} saved
     * @returns {number}
     */
    mount_dir(drive, label, index, fetch, scope, saved) {
        const ptr0 = passStringToWasm0(label, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(index, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passStringToWasm0(scope, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.machine_mount_dir(this.__wbg_ptr, drive, ptr0, len0, ptr1, len1, fetch, ptr2, len2, saved);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
    /**
     * Mount the image `begin_image` started as `drive` (0 is A:), in place
     * of what is there. `name` is its file name, which with the contents
     * tells what kind of image it is unless `kind` ("floppy", "hdd" or
     * "cdrom") says.
     * @param {number} drive
     * @param {string} name
     * @param {string} kind
     */
    mount_image(drive, name, kind) {
        const ptr0 = passStringToWasm0(name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(kind, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.machine_mount_image(this.__wbg_ptr, drive, ptr0, len0, ptr1, len1);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Install a local ISO in D: on a running machine. The synchronous
     * callback returns exactly length bytes at the supplied byte offset.
     * @param {number} drive
     * @param {string} name
     * @param {number} size
     * @param {Function} read
     */
    mount_local_iso(drive, name, size, read) {
        const ptr0 = passStringToWasm0(name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_mount_local_iso(this.__wbg_ptr, drive, ptr0, len0, size, read);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * DOSBox-R 2026-12-30. Mount a live remote drive without building an
     * index. Network callbacks must run on the emulator worker. Keep the
     * original overlay API so changing the base needs no save migration.
     * @param {number} drive
     * @param {string} label
     * @param {Function} list
     * @param {Function} read
     * @param {string} scope
     * @param {Array<any>} saved
     * @param {boolean} readonly
     */
    mount_remote(drive, label, list, read, scope, saved, readonly) {
        const ptr0 = passStringToWasm0(label, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(scope, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.machine_mount_remote(this.__wbg_ptr, drive, ptr0, len0, list, read, ptr1, len1, saved, readonly);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * A mouse button (`MouseEvent.button`: 0 left, 1 middle, 2 right)
     * went down or up.
     * @param {number} button
     * @param {boolean} down
     */
    mouse_button(button, down) {
        wasm.machine_mouse_button(this.__wbg_ptr, button, down);
    }
    /**
     * Whether a program has the mouse driver in use, for the page to
     * capture the mouse.
     * @returns {boolean}
     */
    mouse_installed() {
        const ret = wasm.machine_mouse_installed(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Whether holding the right button still opens the settings window
     * (`mouse_menu_hold`).
     * @returns {boolean}
     */
    mouse_menu_hold() {
        const ret = wasm.machine_mouse_menu_hold(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @param {number} x
     * @param {number} y
     */
    mouse_move(x, y) {
        wasm.machine_mouse_move(this.__wbg_ptr, x, y);
    }
    /**
     * The mouse moved to (`x`, `y`) on the screen, in its pixels.
     * The captured mouse moved by (`dx`, `dy`) screen pixels: the driver's
     * cursor stops at the edges, but its mickeys don't.
     * @param {number} dx
     * @param {number} dy
     */
    mouse_move_by(dx, dy) {
        wasm.machine_mouse_move_by(this.__wbg_ptr, dx, dy);
    }
    /**
     * A machine set up as the configuration file text `text` (in
     * rust-dos.conf's format) has it. There are no host directories for
     * `[drives]` to mount: the page mounts C: (`format_c`, `mount_image`)
     * before `boot`. Each of `overrides`, in the same format, is laid over
     * it in turn for this visit only (a `?zip=` archive's rust-dos.conf,
     * the page address's settings): saving from the settings window keeps
     * them out of the text it saves. Each one's `[autoexec]` lines run
     * after the ones before, as a list of their own, so that a batch file
     * started without `CALL` in one doesn't end the next. When `folders`
     * has a DOS path for an override (`C:\PQ3`, the archive's directory),
     * its lines start there, as a game package's start in the package's
     * root (GAME-PACKAGES.md). `warnings` has
     * the problems of the text's own lines and of the settings together:
     * the page asks `config_warnings` for each override's lines, to name
     * where they came from.
     * @param {string} text
     * @param {string[]} overrides
     * @param {string[]} folders
     */
    constructor(text, overrides, folders) {
        const ptr0 = passStringToWasm0(text, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArrayJsValueToWasm0(overrides, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passArrayJsValueToWasm0(folders, wasm.__wbindgen_malloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.machine_new(ptr0, len0, ptr1, len1, ptr2, len2);
        this.__wbg_ptr = ret;
        MachineFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @returns {boolean}
     */
    paused() {
        const ret = wasm.machine_paused(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Read the `[drives]` of the rust-dos.conf `text` of the `?zip=`
     * archive `name`, whose files are `paths` (`/`-separated, from the
     * archive's top, where the configuration file is), followed by the
     * folders it lists, each with a `/` at the end. Returns the
     * indices in `paths` of the files the drives need, which the page
     * hands over with `add_archive_file` before `mount_archive_drives`:
     * the images the lines name, and the files beside a CUE sheet.
     * @param {string} name
     * @param {string} text
     * @param {string[]} paths
     * @returns {Uint32Array}
     */
    plan_archive_drives(name, text, paths) {
        const ptr0 = passStringToWasm0(name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(text, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passArrayJsValueToWasm0(paths, wasm.__wbindgen_malloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.machine_plan_archive_drives(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2);
        var v4 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v4;
    }
    /**
     * The program DOS runs, as it was started (`KEEN4E.EXE`), or "" at
     * the prompt.
     * @returns {string}
     */
    program() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.machine_program(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Put a file on C: at the DOS path `path` (see `dos_paths`), dated
     * `time` and `date` as DOS dates files, making the directories on its
     * way and replacing a file that is there. `long` is the relative path
     * that `path` was made from ("Keen 4/KEEN4E.EXE"): the file and the
     * directories keep the DOS names `path` gives them, and Windows
     * programs see the names `long` gives them where these differ, case
     * included. A `long` with another number of names than `path` gives
     * none.
     * @param {string} path
     * @param {string} long
     * @param {Uint8Array} data
     * @param {number} time
     * @param {number} date
     */
    put_file(path, long, data, time, date) {
        const ptr0 = passStringToWasm0(path, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(long, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passArray8ToWasm0(data, wasm.__wbindgen_malloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.machine_put_file(this.__wbg_ptr, ptr0, len0, ptr1, len1, ptr2, len2, time, date);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * A save state the page kept, by its key, for the slots.
     * @param {string} key
     * @param {Uint8Array} data
     */
    put_state(key, data) {
        const ptr0 = passStringToWasm0(key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArray8ToWasm0(data, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        wasm.machine_put_state(this.__wbg_ptr, ptr0, len0, ptr1, len1);
    }
    /**
     * The contents of the file at the DOS path `path` on C:, or nothing
     * if there is no file there.
     * @param {string} path
     * @returns {Uint8Array | undefined}
     */
    read_c_file(path) {
        const ptr0 = passStringToWasm0(path, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_read_c_file(this.__wbg_ptr, ptr0, len0);
        let v2;
        if (ret[0] !== 0) {
            v2 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v2;
    }
    /**
     * Compose the current picture for an immediate settings redraw without
     * advancing the emulated machine.
     */
    refresh_picture() {
        wasm.machine_refresh_picture(this.__wbg_ptr);
    }
    /**
     * Invalidate both sides of the directory adapter without remounting
     * the drive or invalidating the guest's open files.
     * @param {number} drive
     */
    refresh_remote(drive) {
        const ret = wasm.machine_refresh_remote(this.__wbg_ptr, drive);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Let go of every key and mouse button, as the page loses the
     * keyboard, so no game is left with Ctrl or a fire button held down.
     */
    release_input() {
        wasm.machine_release_input(this.__wbg_ptr);
    }
    /**
     * Delete the file at the DOS path `path` on C:, or with `dir` the
     * empty directory there.
     * @param {string} path
     * @param {boolean} dir
     */
    remove_c(path, dir) {
        const ptr0 = passStringToWasm0(path, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_remove_c(this.__wbg_ptr, ptr0, len0, dir);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Type `line` at the DOS prompt, once the shell is back there.
     * @param {string} line
     */
    run_command(line) {
        const ptr0 = passStringToWasm0(line, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.machine_run_command(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * Run the machine up to the wall clock, then render its screen and
     * hand over its sound (`take_sound`). `queued` is the sound the page
     * has waiting to be played, in stereo frames at 44.1 kHz. Returns
     * whether the screen changed.
     * @param {number} queued
     * @returns {boolean}
     */
    run_frame(queued) {
        const ret = wasm.machine_run_frame(this.__wbg_ptr, queued);
        return ret !== 0;
    }
    /**
     * @returns {number}
     */
    screen_height() {
        const ret = wasm.machine_screen_height(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Where the screen's pixels are in the module's memory, RGBA, as the
     * canvas's `ImageData` takes them.
     * @returns {number}
     */
    screen_pixels() {
        const ret = wasm.machine_screen_pixels(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * The screen's size in pixels.
     * @returns {number}
     */
    screen_width() {
        const ret = wasm.machine_screen_width(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * The picture as a PNG image: as the screen shows it, with the cursors,
     * a monochrome monitor's colour, and the settings window and the
     * performance overlay while they show, but without the messages at
     * the top.
     * @returns {Uint8Array}
     */
    screenshot_png() {
        const ret = wasm.machine_screenshot_png(this.__wbg_ptr);
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * Recognise CP437 frames drawn by DOS utilities on CP949 screens.
     * Off by default. Does not change the code page or any bytes in VRAM.
     * @param {boolean} enabled
     */
    set_box_drawing(enabled) {
        wasm.machine_set_box_drawing(this.__wbg_ptr, enabled);
    }
    /**
     * DOSBox-R selects a per-machine code page. CP437 remains the default.
     * @param {number} page
     */
    set_code_page(page) {
        const ret = wasm.machine_set_code_page(this.__wbg_ptr, page);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Change the CPU clock with the same pacing and timing updates as the UI.
     * @param {number} cycles
     */
    set_cycles(cycles) {
        const ret = wasm.machine_set_cycles(this.__wbg_ptr, cycles);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Run the machine fast while Alt+F12 is held, or at its speed again.
     * @param {boolean} on
     */
    set_fast_forward(on) {
        wasm.machine_set_fast_forward(this.__wbg_ptr, on);
    }
    /**
     * The gamepad in `slot` (0 or 1) for the game port, as the Gamepad
     * API has it with the standard mapping: `axes` its left and right
     * sticks' x and y, and `buttons` bits 0-3 for A, B, X and Y and 4-7
     * for the D-pad's up, down, left and right. Not `connected`, the slot
     * is empty. At rest while the machine waits.
     * @param {number} slot
     * @param {boolean} connected
     * @param {Float32Array} axes
     * @param {number} buttons
     */
    set_gamepad(slot, connected, axes, buttons) {
        const ptr0 = passArrayF32ToWasm0(axes, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.machine_set_gamepad(this.__wbg_ptr, slot, connected, ptr0, len0, buttons);
    }
    /**
     * The game profiles the page keeps, as JSON: an object of their texts
     * by id.
     * @param {string} json
     */
    set_games(json) {
        const ptr0 = passStringToWasm0(json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.machine_set_games(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * The page's sound is off or on (its Sound button, Ctrl+F8), for the
     * mixer to show; with `announce`, on the screen too.
     * @param {boolean} muted
     * @param {boolean} announce
     */
    set_muted(muted, announce) {
        wasm.machine_set_muted(this.__wbg_ptr, muted, announce);
    }
    /**
     * Pause the machine or resume it, if it isn't already.
     * @param {boolean} paused
     */
    set_paused(paused) {
        wasm.machine_set_paused(this.__wbg_ptr, paused);
    }
    /**
     * Whether the page draws with WebGL 2, which the CRT shaders and the
     * upscalers need. Without it, one in the configuration is a warning.
     * @param {boolean} available
     */
    set_shaders_available(available) {
        wasm.machine_set_shaders_available(this.__wbg_ptr, available);
    }
    /**
     * A click at (`x`, `y`) on the screen, in its pixels, while the
     * settings window is open.
     * @param {number} x
     * @param {number} y
     */
    settings_click(x, y) {
        wasm.machine_settings_click(this.__wbg_ptr, x, y);
    }
    /**
     * A key went down while the settings window is open: `key` is its
     * `KeyboardEvent.key`, and `ctrl` whether Ctrl is held other than for
     * AltGr.
     * @param {string} key
     * @param {boolean} ctrl
     * @param {boolean} shift
     */
    settings_key(key, ctrl, shift) {
        const ptr0 = passStringToWasm0(key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.machine_settings_key(this.__wbg_ptr, ptr0, len0, ctrl, shift);
    }
    /**
     * Whether the settings window is open, which DOSCONFIG can do too.
     * @returns {boolean}
     */
    settings_open() {
        const ret = wasm.machine_settings_open(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * The mouse wheel turned `notches` over the settings window, up if
     * more than 0.
     * @param {number} notches
     */
    settings_wheel(notches) {
        wasm.machine_settings_wheel(this.__wbg_ptr, notches);
    }
    /**
     * The CRT look to draw the picture with (`shader`, see
     * `shader_program`): its name, or "none" where the page can't.
     * @returns {string}
     */
    shader() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.machine_shader(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * How far the tube of the CRT look shown bends, across and down
     * (`u_curvature`, see `Shader::curvature`).
     * @returns {Float32Array}
     */
    shader_curvature() {
        const ret = wasm.machine_shader_curvature(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Pointer to x/y/width/height source rectangles at `shader_revision`.
     * @returns {number}
     */
    shader_damage() {
        const ret = wasm.machine_shader_damage(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Number of source rectangles, with four u32 values each.
     * @returns {number}
     */
    shader_damage_count() {
        const ret = wasm.machine_shader_damage_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * How much light spreads around bright parts in the look shown
     * (`u_glow`, see `Shader::glow`).
     * @returns {number}
     */
    shader_glow() {
        const ret = wasm.machine_shader_glow(this.__wbg_ptr);
        return ret;
    }
    /**
     * Height of the native input; the composed screen uses `screen_height`.
     * @returns {number}
     */
    shader_height() {
        const ret = wasm.machine_shader_height(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * End of the changed band at the current overlay revision.
     * @returns {number}
     */
    shader_overlay_bottom() {
        const ret = wasm.machine_shader_overlay_bottom(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * RGBA overlay pixels for `screen_width() * screen_height()`. Read
     * them from the current WASM memory buffer when the overlay is visible.
     * @returns {number}
     */
    shader_overlay_pixels() {
        const ret = wasm.machine_shader_overlay_pixels(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Revision of the composed overlay texture.
     * @returns {number}
     */
    shader_overlay_revision() {
        const ret = wasm.machine_shader_overlay_revision(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * First changed row at the current overlay revision.
     * @returns {number}
     */
    shader_overlay_top() {
        const ret = wasm.machine_shader_overlay_top(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Whether `shader_overlay_pixels()` contains visible overlay pixels.
     * @returns {boolean}
     */
    shader_overlay_visible() {
        const ret = wasm.machine_shader_overlay_visible(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * RGBA pixels for `shader_width() * shader_height()`. Read them from
     * the current WASM memory buffer.
     * @returns {number}
     */
    shader_pixels() {
        const ret = wasm.machine_shader_pixels(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Revision of the native shader input, independent of overlays.
     * @returns {number}
     */
    shader_revision() {
        const ret = wasm.machine_shader_revision(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Native input for the upscaler; the canvas keeps the composed screen's size.
     * @returns {number}
     */
    shader_width() {
        const ret = wasm.machine_shader_width(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Open the settings window on the save states (Ctrl+F9).
     */
    show_states() {
        wasm.machine_show_states(this.__wbg_ptr);
    }
    /**
     * Whether to scale the picture up smoothly (`filter=linear`).
     * @returns {boolean}
     */
    smooth() {
        const ret = wasm.machine_smooth(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Count late mixer cuts so the device can smooth only broken joins.
     * @returns {number}
     */
    sound_drops() {
        const ret = wasm.machine_sound_drops(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * The save state of a key, if there is one.
     * @param {string} key
     * @returns {Uint8Array | undefined}
     */
    state_data(key) {
        const ptr0 = passStringToWasm0(key, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_state_data(this.__wbg_ptr, ptr0, len0);
        let v2;
        if (ret[0] !== 0) {
            v2 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v2;
    }
    /**
     * The save state hotkeys: save to the current slot (Ctrl+F1, 1), load
     * it (Ctrl+F2, 2), or pick the next or, with `back`, the previous
     * (Ctrl+F3, 3).
     * @param {number} action
     * @param {boolean} back
     */
    state_hotkey(action, back) {
        wasm.machine_state_hotkey(this.__wbg_ptr, action, back);
    }
    /**
     * The keys of the save states there are, for an export (saves.js).
     * @returns {string[]}
     */
    state_keys() {
        const ret = wasm.machine_state_keys(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Slow the CPU down by a tenth or speed it up (Ctrl+F11 and
     * Ctrl+Shift+F11), but for in the settings window, which has the
     * speed on its Emulator page.
     * @param {boolean} faster
     */
    step_speed(faster) {
        wasm.machine_step_speed(this.__wbg_ptr, faster);
    }
    /**
     * The changes to the server directories' drives since the last call,
     * for the page to keep: each [scope, key, path, contents, date], the
     * key the path in lower case, which the page keeps it by, contents
     * and date null for a folder, and path null where the entry is gone.
     * @returns {Array<any>}
     */
    take_dir_changes() {
        const ret = wasm.machine_take_dir_changes(this.__wbg_ptr);
        return ret;
    }
    /**
     * The drives read or written since the last call: bit n for drive n.
     * @returns {number}
     */
    take_drive_activity() {
        const ret = wasm.machine_take_drive_activity(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * The disk image the settings window asked the page to pick since the
     * last call: for that drive, or -1 for whichever suits the image.
     * `mount_image` puts it in.
     * @returns {number | undefined}
     */
    take_image_request() {
        const ret = wasm.machine_take_image_request(this.__wbg_ptr);
        return ret === Number.MAX_SAFE_INTEGER ? undefined : ret;
    }
    /**
     * The configuration file's text, if the settings window saved the
     * settings into it since the last call, for the page to keep.
     * @returns {string | undefined}
     */
    take_saved_config() {
        const ret = wasm.machine_take_saved_config(this.__wbg_ptr);
        let v1;
        if (ret[0] !== 0) {
            v1 = getStringFromWasm0(ret[0], ret[1]);
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v1;
    }
    /**
     * The game profiles, as `set_games` takes them, if the settings window
     * changed them since the last call, for the page to keep.
     * @returns {string | undefined}
     */
    take_saved_games() {
        const ret = wasm.machine_take_saved_games(this.__wbg_ptr);
        let v1;
        if (ret[0] !== 0) {
            v1 = getStringFromWasm0(ret[0], ret[1]);
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v1;
    }
    /**
     * The sound rendered since the last call, 44.1 kHz stereo: the left
     * channel's samples, then the right's.
     * @returns {Float32Array}
     */
    take_sound() {
        const ret = wasm.machine_take_sound(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * The keys of the save states saved or emptied since the last call,
     * for the page to keep (`state_data`) or forget.
     * @returns {string[]}
     */
    take_state_changes() {
        const ret = wasm.machine_take_state_changes(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Decode the active text page. Graphics modes have no text cells.
     * @returns {string[]}
     */
    text_lines() {
        const ret = wasm.machine_text_lines(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Show or hide the performance overlay (Ctrl+Shift+F12).
     */
    toggle_overlay() {
        wasm.machine_toggle_overlay(this.__wbg_ptr);
    }
    /**
     * Pause the machine or resume it (Alt+Pause). Returns whether it is
     * paused.
     * @returns {boolean}
     */
    toggle_pause() {
        const ret = wasm.machine_toggle_pause(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Open or close the settings window (Ctrl+F12). It takes the keyboard
     * and the mouse: the page sends them with `settings_key`,
     * `settings_click` and `settings_wheel` while it is open.
     */
    toggle_settings() {
        wasm.machine_toggle_settings(this.__wbg_ptr);
    }
    /**
     * Type `text` on the machine's keyboard after what it is typing
     * already, a key at a time as the program reads them, with the keys
     * the keyboard layout has its characters on. A line break is Enter.
     * Characters no key types are left out.
     * @param {string} text
     */
    type_text(text) {
        const ptr0 = passStringToWasm0(text, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.machine_type_text(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * Whether `type_text` has keys still to type.
     * @returns {boolean}
     */
    typing() {
        const ret = wasm.machine_typing(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Take the disk out of `drive`.
     * @param {number} drive
     */
    unmount(drive) {
        const ret = wasm.machine_unmount(this.__wbg_ptr, drive);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * What scales the native picture 2x first (`upscaler`, see
     * `shader_program`): its name, or "none" where the page can't.
     * @returns {string}
     */
    upscaler() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.machine_upscaler(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Problems with the configuration.
     * @returns {string[]}
     */
    warnings() {
        const ret = wasm.machine_warnings(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Fill in bytes of the image `begin_image` started, from `offset` on.
     * @param {number} offset
     * @param {Uint8Array} data
     */
    write_image(offset, data) {
        const ptr0 = passArray8ToWasm0(data, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.machine_write_image(this.__wbg_ptr, offset, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * The pieces of `drive`'s image written since the last call, by
     * number, for the page to save.
     * @param {number} drive
     * @returns {Uint32Array}
     */
    written_chunks(drive) {
        const ret = wasm.machine_written_chunks(this.__wbg_ptr, drive);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
}
if (Symbol.dispose) Machine.prototype[Symbol.dispose] = Machine.prototype.free;

/**
 * The files of a 7z archive, in the archive's order, and the folders it
 * lists.
 */
export class SevenZFiles {
    static __wrap(ptr) {
        const obj = Object.create(SevenZFiles.prototype);
        obj.__wbg_ptr = ptr;
        SevenZFilesFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        SevenZFilesFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_sevenzfiles_free(ptr, 0);
    }
    /**
     * @returns {number}
     */
    count() {
        const ret = wasm.sevenzfiles_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} i
     * @returns {number}
     */
    crc(i) {
        const ret = wasm.sevenzfiles_crc(this.__wbg_ptr, i);
        return ret >>> 0;
    }
    /**
     * The paths of the folders the archive lists, each with a `/` at the
     * end, as a zip lists them.
     * @returns {string[]}
     */
    folders() {
        const ret = wasm.sevenzfiles_folders(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} i
     * @returns {number}
     */
    modified(i) {
        const ret = wasm.sevenzfiles_modified(this.__wbg_ptr, i);
        return ret;
    }
    /**
     * @param {number} i
     * @returns {string}
     */
    path(i) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.sevenzfiles_path(this.__wbg_ptr, i);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * The file's contents, which it then no longer holds. Until the page
     * has taken them all, the emulator's memory holds the archive and
     * every file of it.
     * @param {number} i
     * @returns {Uint8Array}
     */
    take(i) {
        const ret = wasm.sevenzfiles_take(this.__wbg_ptr, i);
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
}
if (Symbol.dispose) SevenZFiles.prototype[Symbol.dispose] = SevenZFiles.prototype.free;

/**
 * The WebGL 2 shaders of the look (`Machine::shader`), the upscaler
 * (`Machine::upscaler`), the upscaler's pass or the look over an
 * upscaler's picture (`crt-upscaled`) `name`: vertex, then fragment.
 * Nothing for a name that isn't one. The CRT looks read the texture's
 * mipmap.
 * @param {string} name
 * @returns {string[]}
 */
export function shader_program(name) {
    const ptr0 = passStringToWasm0(name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.shader_program(ptr0, len0);
    var v2 = getArrayJsValueFromWasm0(ret[0], ret[1]);
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

export function start() {
    wasm.start();
}

/**
 * Decode the 7z archive `bytes` whole: each block once, as a solid block
 * can only be read from its start.
 * @param {Uint8Array} bytes
 * @returns {SevenZFiles}
 */
export function un7z(bytes) {
    const ptr0 = passArray8ToWasm0(bytes, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.un7z(ptr0, len0);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return SevenZFiles.__wrap(ret[0]);
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg_Error_30c8987f7c2ed4e2: function(arg0, arg1) {
            const ret = Error(getStringFromWasm0(arg0, arg1));
            return ret;
        },
        __wbg___wbindgen_is_undefined_8865fb403f8fe9d8: function(arg0) {
            const ret = arg0 === undefined;
            return ret;
        },
        __wbg___wbindgen_number_get_2e0e7dee9f701a71: function(arg0, arg1) {
            const obj = arg1;
            const ret = typeof(obj) === 'number' ? obj : undefined;
            getDataViewMemory0().setFloat64(arg0 + 8 * 1, isLikeNone(ret) ? 0 : ret, true);
            getDataViewMemory0().setInt32(arg0 + 4 * 0, !isLikeNone(ret), true);
        },
        __wbg___wbindgen_string_get_0380ccaa2f57f0d9: function(arg0, arg1) {
            const obj = arg1;
            const ret = typeof(obj) === 'string' ? obj : undefined;
            var ptr1 = isLikeNone(ret) ? 0 : passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            var len1 = WASM_VECTOR_LEN;
            getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
            getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
        },
        __wbg___wbindgen_throw_41e9ee4f547fc59a: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbg_call_01721c8c75200a10: function() { return handleError(function (arg0, arg1, arg2, arg3, arg4, arg5) {
            const ret = arg0.call(arg1, arg2, arg3, arg4, arg5);
            return ret;
        }, arguments); },
        __wbg_call_1875a20c43a36133: function() { return handleError(function (arg0, arg1, arg2, arg3) {
            const ret = arg0.call(arg1, arg2, arg3);
            return ret;
        }, arguments); },
        __wbg_call_187d372bd5fdd4aa: function() { return handleError(function (arg0, arg1, arg2) {
            const ret = arg0.call(arg1, arg2);
            return ret;
        }, arguments); },
        __wbg_error_757e9472f8410341: function(arg0, arg1) {
            let deferred0_0;
            let deferred0_1;
            try {
                deferred0_0 = arg0;
                deferred0_1 = arg1;
                console.error(getStringFromWasm0(arg0, arg1));
            } finally {
                wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
            }
        },
        __wbg_getTime_f5a55efff2585d5d: function(arg0) {
            const ret = arg0.getTime();
            return ret;
        },
        __wbg_getTimezoneOffset_2e851fdaecc2dc92: function(arg0) {
            const ret = arg0.getTimezoneOffset();
            return ret;
        },
        __wbg_get_6c896e0571ddae51: function(arg0, arg1) {
            const ret = arg0[arg1 >>> 0];
            return ret;
        },
        __wbg_get_unchecked_288889d017702237: function(arg0, arg1) {
            const ret = arg0[arg1 >>> 0];
            return ret;
        },
        __wbg_instanceof_Uint8Array_828cef2aaacafc31: function(arg0) {
            let result;
            try {
                result = arg0 instanceof Uint8Array;
            } catch (_) {
                result = false;
            }
            const ret = result;
            return ret;
        },
        __wbg_isArray_e15a2ff68ffdbef2: function(arg0) {
            const ret = Array.isArray(arg0);
            return ret;
        },
        __wbg_length_7f3c00c40364105e: function(arg0) {
            const ret = arg0.length;
            return ret;
        },
        __wbg_length_d4bdea10311bd9cf: function(arg0) {
            const ret = arg0.length;
            return ret;
        },
        __wbg_log_a51ab77d7cc94570: function(arg0, arg1) {
            console.log(getStringFromWasm0(arg0, arg1));
        },
        __wbg_new_0_72d020f0c63443d4: function() {
            const ret = new Date();
            return ret;
        },
        __wbg_new_227d7c05414eb861: function() {
            const ret = new Error();
            return ret;
        },
        __wbg_new_34e56228080aa9f8: function(arg0) {
            const ret = new Date(arg0);
            return ret;
        },
        __wbg_new_ee2291f50781bf1d: function() {
            const ret = new Array();
            return ret;
        },
        __wbg_new_from_slice_9a868026ffa4208a: function(arg0, arg1) {
            const ret = new Uint8Array(getArrayU8FromWasm0(arg0, arg1));
            return ret;
        },
        __wbg_new_with_year_month_day_hr_min_sec_53f4266b8db312e3: function(arg0, arg1, arg2, arg3, arg4, arg5) {
            const ret = new Date(arg0 >>> 0, arg1, arg2, arg3, arg4, arg5);
            return ret;
        },
        __wbg_now_aa4ccb83129e9e55: function() {
            const ret = Date.now();
            return ret;
        },
        __wbg_now_e7c6795a7f81e10f: function(arg0) {
            const ret = arg0.now();
            return ret;
        },
        __wbg_of_dde0b9d3265685ee: function(arg0, arg1, arg2) {
            const ret = Array.of(arg0, arg1, arg2);
            return ret;
        },
        __wbg_of_fea2613674ee0d0f: function(arg0, arg1, arg2, arg3, arg4) {
            const ret = Array.of(arg0, arg1, arg2, arg3, arg4);
            return ret;
        },
        __wbg_performance_3fcf6e32a7e1ed0a: function(arg0) {
            const ret = arg0.performance;
            return ret;
        },
        __wbg_prototypesetcall_bc27214492979395: function(arg0, arg1, arg2) {
            Uint8Array.prototype.set.call(getArrayU8FromWasm0(arg0, arg1), arg2);
        },
        __wbg_push_2baf45db356cf468: function(arg0, arg1) {
            const ret = arg0.push(arg1);
            return ret;
        },
        __wbg_stack_3b0d974bbf31e44f: function(arg0, arg1) {
            const ret = arg1.stack;
            const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len1 = WASM_VECTOR_LEN;
            getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
            getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
        },
        __wbg_static_accessor_GLOBAL_266715b9d96ba635: function() {
            const ret = typeof global === 'undefined' ? null : global;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_static_accessor_GLOBAL_THIS_10fb7dc1ae063179: function() {
            const ret = typeof globalThis === 'undefined' ? null : globalThis;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_static_accessor_SELF_0b583911f537483a: function() {
            const ret = typeof self === 'undefined' ? null : self;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_static_accessor_WINDOW_d7f903d1508cbdc4: function() {
            const ret = typeof window === 'undefined' ? null : window;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbindgen_generic_0000000000000001: function(arg0) {
            // Cast intrinsic for `F64 -> Externref`.
            const ret = arg0;
            return ret;
        },
        __wbindgen_generic_0000000000000002: function(arg0, arg1) {
            // Cast intrinsic for `Ref(String) -> Externref`.
            const ret = getStringFromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            const offset = table.grow(4);
            table.set(0, undefined);
            table.set(offset + 0, undefined);
            table.set(offset + 1, null);
            table.set(offset + 2, true);
            table.set(offset + 3, false);
        },
    };
    return {
        __proto__: null,
        "./rust_dos_web_bg.js": import0,
    };
}

const MachineFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_machine_free(ptr, 1));
const SevenZFilesFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_sevenzfiles_free(ptr, 1));

function addToExternrefTable0(obj) {
    const idx = wasm.__externref_table_alloc();
    wasm.__wbindgen_externrefs.set(idx, obj);
    return idx;
}

function getArrayF32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayJsValueFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    const mem = getDataViewMemory0();
    const result = [];
    for (let i = ptr; i < ptr + 4 * len; i += 4) {
        result.push(wasm.__wbindgen_externrefs.get(mem.getUint32(i, true)));
    }
    wasm.__externref_drop_slice(ptr, len);
    return result;
}

function getArrayU32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedDataViewMemory0 = null;
function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

let cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    return decodeText(ptr >>> 0, len);
}

let cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function handleError(f, args) {
    try {
        return f.apply(this, args);
    } catch (e) {
        const idx = addToExternrefTable0(e);
        wasm.__wbindgen_exn_store(idx);
    }
}

function isLikeNone(x) {
    return x === undefined || x === null;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayF32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getFloat32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayJsValueToWasm0(array, malloc) {
    const ptr = malloc(array.length * 4, 4) >>> 0;
    for (let i = 0; i < array.length; i++) {
        const add = addToExternrefTable0(array[i]);
        getDataViewMemory0().setUint32(ptr + 4 * i, add, true);
    }
    WASM_VECTOR_LEN = array.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_externrefs.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(ptr, len) {
    numBytesDecoded += len;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
        cachedTextDecoder.decode();
        numBytesDecoded = len;
    }
    return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedDataViewMemory0 = null;
    cachedFloat32ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;


    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('rust_dos_web_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
