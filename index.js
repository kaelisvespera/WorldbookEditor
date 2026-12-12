// WorldbookEditor · conniegarde8 / kaelisvespera
// This file contains the local unlock screen and the encrypted package reader only.
function installUnlock({ version, rounds, hash }) {
    const menuId = 'wb-menu-btn-v6';
    let openManager, activeDialog, opening = false;
    let access = null, activeTicket = null;
    const encoder = new TextEncoder();
    const syncEntry = { namespace: 'WorldbookEditor', table: 'main', key: 'unlock-v1' };
    const syncUnavailable = '读取 TT 扩展存储失败。可以先在本机解锁，稍后再试。';

    function syncStore() {
        const store = globalThis.__TAURITAVERN__?.api?.extension?.store;
        return typeof store?.tryGetJson === 'function' && typeof store?.setJson === 'function' ? store : null;
    }

    function encodeTicket(data) {
        return btoa(String.fromCharCode(...data)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    }

    // TT-Sync includes this native store in extensions.store. Never copy a password,
    // the local CryptoKey or the extension's private settings into this record.
    async function readSync(store) {
        const record = await store.tryGetJson({ ...syncEntry });
        if (record?.found === false) return null;
        const value = record?.value;
        if (record?.found && value?.v === 1) {
            if (value.locked === true) return { locked: true };
            if (typeof value.ticket === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value.ticket)) {
                return { ticket: value.ticket };
            }
        }
        return { invalid: true };
    }

    async function writeSync(store, ticket) {
        // A positive lock marker survives sync configurations that skip deletions.
        const value = ticket ? { v: 1, ticket } : { v: 1, locked: true };
        await store.setJson({ ...syncEntry, value });
        const check = await readSync(store);
        if (ticket ? check?.ticket !== ticket : !check?.locked) throw new Error('TT 扩展存储未确认写入。');
    }

    // Persist only a non-exportable decrypt-only CryptoKey. A saved flag alone
    // must never grant access, including after an update or password rotation.
    function deviceKey(action, key) {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open('WorldbookEditor-unlock', 1);
            let tx, finished = false;
            const finish = (ok, value) => {
                if (finished) return;
                finished = true;
                clearTimeout(timeout);
                if (ok) resolve(value);
                else reject(new Error('无法访问本机解锁记录。'));
            };
            const timeout = setTimeout(() => {
                finish(false);
                try { tx?.abort(); } catch {}
            }, 3000);
            request.onupgradeneeded = () => request.result.createObjectStore('keys');
            request.onerror = request.onblocked = () => finish(false);
            request.onsuccess = () => {
                const db = request.result;
                try {
                    if (finished) return;
                    tx = db.transaction('keys', action === 'get' ? 'readonly' : 'readwrite');
                    const store = tx.objectStore('keys');
                    const op = action === 'save' ? store.put(key, 'manager') :
                        action === 'remove' ? store.delete('manager') : store.get('manager');
                    tx.oncomplete = () => finish(true, op.result);
                    tx.onabort = tx.onerror = () => finish(false);
                } catch { finish(false); }
                finally { db.close(); }
            };
        });
    }

    async function unpack(password, signal, feedback, saved, syncedTicket) {
        const subtle = globalThis.crypto?.subtle;
        if (!subtle) throw new Error('当前环境不支持本地解锁。请使用 TT 应用、HTTPS 或 localhost。');
        const url = new URL('./worldbook-' + version + '.bin', import.meta.url);
        let bytes;
        try {
            const response = await fetch(url, { signal, cache: 'no-store', redirect: 'error' });
            if (!response.ok) throw new Error();
            bytes = new Uint8Array(await response.arrayBuffer());
        } catch {
            throw new Error('未能读取加密包。请重试，或更新插件后刷新页面。');
        }
        const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
        if (Array.from(digest, b => b.toString(16).padStart(2, '0')).join('') !== hash) {
            throw new Error('加密包损坏或版本不匹配。请更新插件后刷新页面。');
        }
        if (signal.aborted) return;
        let key = saved;
        if (!key && !syncedTicket) {
            feedback.textContent = '正在验证密码…';
            const raw = encoder.encode(password);
            const base = await subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
            raw.fill(0);
            key = await subtle.deriveKey({
                name: 'PBKDF2', salt: bytes.subarray(0, 16), hash: 'SHA-256', iterations: rounds,
            }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        }
        if (signal.aborted) return;
        // An existing non-exportable 2.7.0 key unwraps only the scoped sync ticket.
        // The ticket still has to authenticate the actual package for this release.
        let rawTicket, ticket, plain;
        const context = encoder.encode('WorldbookEditor/' + version);
        try {
            rawTicket = syncedTicket
                ? Uint8Array.from(atob(syncedTicket.replaceAll('-', '+').replaceAll('_', '/') + '='), c => c.charCodeAt(0))
                : new Uint8Array(await subtle.decrypt({
                    name: 'AES-GCM', iv: bytes.subarray(16, 28),
                    additionalData: encoder.encode('WorldbookEditor/ticket/' + version), tagLength: 128,
                }, key, bytes.subarray(28, 76)));
            ticket = encodeTicket(rawTicket);
            if (syncedTicket && syncedTicket !== ticket) throw new Error();
            const material = await subtle.importKey('raw', rawTicket, 'HKDF', false, ['deriveKey']);
            const bodyKey = await subtle.deriveKey({
                name: 'HKDF', hash: 'SHA-256', salt: bytes.subarray(0, 16), info: context,
            }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
            plain = new Uint8Array(await subtle.decrypt({
                name: 'AES-GCM', iv: bytes.subarray(76, 88), additionalData: context, tagLength: 128,
            }, bodyKey, bytes.subarray(88)));
        } catch (error) {
            if (error.name === 'NotSupportedError') throw new Error('请升级酒馆或系统浏览器后再试。');
            if (syncedTicket) throw new Error('同步凭据已失效，请重新同步或输入密码。');
            if (saved) {
                await deviceKey('remove').catch(() => {});
                throw new Error('本机解锁记录已失效，请重新输入密码。');
            }
            throw new Error('密码不正确，请检查大小写。');
        } finally {
            rawTicket?.fill(0);
        }
        if (signal.aborted) { plain.fill(0); return; }
        if (openManager) { plain.fill(0); return { key, ticket }; }
        if (feedback) feedback.textContent = '正在打开世界书…';
        const end = 4 + new DataView(plain.buffer).getUint32(0);
        const moduleUrl = URL.createObjectURL(new Blob([plain.subarray(end)], { type: 'text/javascript' }));
        try {
            const [{ default: connect }, app, world, extensions, utils] = await Promise.all([
                import(moduleUrl), import('../../../../script.js'), import('../../../world-info.js'),
                import('../../../extensions.js'), import('../../../utils.js'),
            ]);
            if (signal.aborted) return;
            return {
                key, ticket,
                open: connect(app, world, extensions, utils),
                css: new TextDecoder('utf-8', { fatal: true }).decode(plain.subarray(4, end)),
            };
        } catch {
            throw new Error('密码已验证，但管理器加载失败。请刷新并检查酒馆版本和模块加载权限。');
        } finally {
            URL.revokeObjectURL(moduleUrl);
            plain.fill(0);
        }
    }

    const markup = `
    <style>
    :host { all: initial; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    dialog {
        --paper: #fff; --ink: #151515; --muted: #606060; --line: #b7b7b7; --soft: #f5f5f5;
        --action: #101010; --on-action: #fff;
        color-scheme: light; color: var(--ink); background: var(--paper);
        font: 400 max(16px, 1rem)/1.5 "PingFang SC","Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif;
        position: fixed; inset: var(--y, 50%) auto auto var(--x, 50%); transform: translate(-50%, -50%);
        width: min(390px, calc(var(--w, 100vw) - 32px)); min-width: 0; max-width: none;
        max-height: calc(var(--h, 100vh) - 24px); overflow: auto; overscroll-behavior: contain;
        padding: 0; margin: 0; border: 0; border-radius: 22px; box-shadow: 0 16px 60px #0003;
        text-align: left; text-shadow: none; scrollbar-width: thin; outline: none;
    }
    dialog.dark {
        color-scheme: dark; --paper: #1c1c1c; --ink: #fafafa; --muted: #bcbcbc; --line: #686868;
        --soft: #2a2a2a; --action: #fafafa; --on-action: #121212;
        box-shadow: 0 0 0 1px #ffffff26, 0 16px 60px #0005;
    }
    dialog::backdrop { background: rgb(0 0 0 / 46%); }
    form { padding: 28px clamp(20px, 6vw, 30px) 26px; }
    button, input { appearance: none; -webkit-appearance: none; font: inherit; color: inherit;
        border: 0; background: transparent; padding: 0; margin: 0; }
    button { display: grid; place-items: center; min-width: 44px; min-height: 44px; border-radius: 12px;
        touch-action: manipulation; cursor: pointer; }
    button:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
    button:active { background: var(--soft); }
    button:disabled { opacity: .65; cursor: wait; }
    svg { display: block; fill: none; stroke: currentColor; stroke-width: 1.7;
        stroke-linecap: round; stroke-linejoin: round; }
    .close { position: absolute; right: 9px; top: 9px; color: var(--muted); }
    .seal { width: 124px; height: auto; margin: 0 auto 12px; }
    h2 { font-size: 1.38em; line-height: 1.4; font-weight: 700; margin: 0; text-align: center;
        text-wrap: balance; outline: none; }
    p { margin: 7px auto 22px; color: var(--muted); text-align: center; font-size: .88em; text-wrap: pretty; }
    label { display: block; font-weight: 600; font-size: .9em; margin-bottom: 7px; }
    .field { display: flex; align-items: center; border: 1px solid var(--line); min-height: 50px;
        border-radius: 12px; padding: 1px 2px 1px 14px; }
    .field:focus-within, .field.invalid { border-color: var(--ink); box-shadow: 0 0 0 1px var(--ink); }
    #password { min-width: 0; flex: 1; width: 100%; height: 2.75em; line-height: normal; outline: none; }
    #password::selection { background: var(--ink); color: var(--paper); }
    input::-ms-reveal { display: none; }
    input::placeholder { color: var(--muted); opacity: 1; font-size: .94em; }
    .eye { color: var(--muted); }
    .eye[aria-pressed=false] .slash { display: none; }
    .message { display: block; color: var(--muted); font-size: .86em; margin: 9px 0 0;
        overflow-wrap: anywhere; }
    .message:empty { display: none; }
    .invalid + .message { color: var(--ink); font-weight: 500; }
    .remember { display: flex; align-items: center; gap: 9px; min-height: 44px; cursor: pointer;
        margin: 5px 0 0; font-size: .88em; font-weight: 400; }
    #remember { width: 18px; height: 18px; flex-shrink: 0; cursor: pointer;
        border: 1px solid var(--line); border-radius: 5px; display: grid; place-content: center; }
    #remember:checked { background: var(--action); border-color: var(--action); }
    #remember:checked::after { content: ''; width: 8px; height: 4px; margin-bottom: 2px;
        border: solid var(--on-action); border-width: 0 0 2px 2px; transform: rotate(-45deg); }
    #remember:focus-visible { outline: 2px solid var(--ink); outline-offset: 3px; }
    .scope { display: flex; padding: 4px; border-radius: 13px; margin-top: 15px; background: var(--soft); }
    .scope label { flex: 1; position: relative; display: grid; min-width: 0; margin: 0; cursor: pointer;
        text-align: center; font-weight: 500; font-size: .86em; }
    .scope input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
    .scope span { display: grid; place-items: center; min-height: 44px; border-radius: 10px;
        line-height: 1.35; padding: 3px 1px; overflow-wrap: anywhere; }
    .scope input:checked + span { color: var(--on-action); background: var(--action); font-weight: 600; }
    .scope input:focus-visible + span { outline: 2px solid var(--ink); outline-offset: 2px; }
    .scope-detail { margin: 9px 1px 5px; display: block; text-align: left; color: var(--muted);
        font-size: .83em; text-wrap: pretty; }
    .compact .scope { margin-top: 8px; }
    .compact .scope-detail { margin-block: 5px; }
    .migrate .field, .migrate label[for=password] { display: none; }
    .migrate.tiny #help { display: block; }
    .submit { width: 100%; padding: 11px; min-height: 48px; margin-top: 10px; font-weight: 600;
        color: var(--on-action); background: var(--action); }
    .submit:active { opacity: .8; }
    @media (hover: hover) { button:not(.submit):hover { background: var(--soft); } }
    .compact form { padding-block: 17px; }
    .compact h2 { font-size: 1.14em; padding-right: 34px; text-align: left; }
    .compact p { text-align: left; margin: 6px 0 12px; }
    .compact .seal, .tiny p { display: none; }
    .compact .submit { margin-top: 4px; }
    .tiny form { padding-block: 12px; }
    .tiny h2 { font-size: 1.05em; line-height: 1.4; }
    .tiny label[for=password] { margin: 8px 0 4px; }
    .tiny .submit { padding: 8px; }
    .tiny .message { font-size: .82em; margin-top: 6px; line-height: 1.35; }
    .tiny .scope-detail { line-height: 1.35; }
    .tiny .close { top: 5px; }
    @media (forced-colors: active) { .field, .submit { border: 1px solid ButtonText; } }
    </style>
    <dialog aria-labelledby="title" aria-describedby="help">
      <form novalidate>
        <button type="button" class="close" aria-label="关闭">
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"><path d="m6 6 12 12M6 18 18 6"/></svg>
        </button>
        <svg aria-hidden="true" class="seal" viewBox="0 0 136 84">
          <path stroke-dasharray="1 5" stroke-width="1.25" opacity=".57" d="M22 51a46 46 0 0 1 92 0"/>
          <path fill="currentColor" stroke="none" d="M22 43q23-2 46 12 23-14 46-12l6 30q-30-3-52 8-22-11-52-8Z"/>
          <path fill="var(--paper)" d="M25 38q21-2 43 13 22-15 43-13l5 31q-25-1-48 10-23-11-48-10Z"/>
          <path fill="var(--paper)" d="M30 33q18 1 38 17 20-16 38-17l5 31q-23 2-43 14-20-12-43-14Z"/>
          <path stroke-width="1.3" d="M68 51v26m-35-32q13 2 24 10m-25-4q12 2 25 10m-26-4q10 2 18 6m54-18q-13 2-24 10m25-4q-12 2-25 10m26-4q-10 2-18 6"/>
          <path stroke-width="3.3" d="M60 27v-6a8 8 0 1 1 16 0v6"/>
          <rect x="54" y="25" width="28" height="22" rx="5" fill="currentColor" stroke="var(--paper)" stroke-width="2"/>
          <circle cx="68" cy="34" r="2.5" fill="var(--paper)" stroke="none"/>
          <path stroke="var(--paper)" stroke-width="2.3" d="M68 35v5"/>
          <path fill="currentColor" stroke="none" d="M36 12q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9M100 8q.5 6 6 7-5.5 1-6 7-.5-6-6-7 5.5-1 6-7M12 32q.5 5 5 6-4.5.5-5 6-.5-5.5-5-6 4.5-1 5-6"/>
          <path d="M122 29h6m-3-3v6M47 7v4m-2-2h4"/>
        </svg>
        <h2 id="title" tabindex="-1">解锁世界书管理器</h2>
        <p id="help">密码仅在本机验证。</p>
        <label for="password">插件密码</label>
        <div class="field">
          <input type="password" id="password" autocomplete="current-password" enterkeyhint="go"
            autocapitalize="none" autocorrect="off" spellcheck="false" aria-describedby="status" placeholder="输入或粘贴密码" required>
          <button type="button" class="eye" aria-label="显示密码" aria-pressed="false">
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24">
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>
              <path class="slash" d="M4 4l16 16"/>
            </svg>
          </button>
        </div>
        <output id="status" class="message" aria-live="polite" aria-atomic="true"></output>
        <label class="remember"><input type="checkbox" id="remember" checked>下次在本机自动解锁</label>
        <div class="options" hidden>
          <div class="scope" role="radiogroup" aria-label="解锁范围" aria-describedby="scope-detail">
            <label><input type="radio" name="scope" value="sync" checked><span>跟随同步</span></label>
            <label><input type="radio" name="scope" value="local"><span>仅本机</span></label>
            <label><input type="radio" name="scope" value="once"><span>仅本次</span></label>
          </div>
          <span id="scope-detail" class="scope-detail" aria-live="polite"></span>
        </div>
        <button class="submit" type="submit">解锁</button>
      </form>
    </dialog>`;

    function promptUnlock(notice = '', store = null, legacyKey = null) {
        if (activeDialog?.isConnected) return;
        const shell = document.createElement('div');
        shell.id = 'wb-unlock';
        const shadow = shell.attachShadow({ mode: 'open' });
        shadow.innerHTML = markup;
        const find = selector => shadow.querySelector(selector);
        const dialog = find('dialog'), input = find('#password'), eye = find('.eye'), remember = find('#remember');
        const form = find('form'), submit = find('.submit'), feedback = find('output');
        const lifetime = new AbortController();
        const { signal } = lifetime;
        let theme;
        try { theme = localStorage.getItem('wb_ctx_theme'); } catch {}
        dialog.classList.toggle('dark', theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
        const mobile = matchMedia('(pointer: coarse), (max-width: 768px)').matches;
        (mobile || legacyKey ? find('h2') : input).setAttribute('autofocus', '');
        if (store) {
            find('.remember').hidden = true;
            find('.options').hidden = false;
            if (legacyKey) {
                dialog.classList.add('migrate');
                find('h2').textContent = '同步解锁凭据';
                find('#help').textContent = '本机已解锁，无需再输密码。';
                input.disabled = true;
                find('[value=once]').parentElement.hidden = true;
            }
            const updateScope = () => {
                const scope = form.elements.scope.value;
                find('#scope-detail').textContent = {
                    sync: '拿到同步备份的人也能解锁。',
                    local: '只在当前设备自动解锁，不写入同步备份。',
                    once: '本页有效，刷新或重启酒馆后需再次输入。',
                }[scope];
                submit.textContent = scope === 'sync'
                    ? (legacyKey ? '开启同步' : '解锁并开启同步')
                    : (legacyKey ? '保留本机解锁' : '解锁');
            };
            find('.scope').onchange = updateScope;
            updateScope();
        }
        const fit = () => {
            const vv = window.visualViewport;
            const h = vv?.height || innerHeight, w = vv?.width || innerWidth;
            dialog.style.setProperty('--w', w + 'px');
            dialog.style.setProperty('--h', h + 'px');
            dialog.style.setProperty('--x', ((vv?.offsetLeft || 0) + w / 2) + 'px');
            dialog.style.setProperty('--y', ((vv?.offsetTop || 0) + h / 2) + 'px');
            dialog.classList.toggle('compact', h < 500);
            dialog.classList.toggle('tiny', h < 445);
        };
        fit();
        const viewport = window.visualViewport || window;
        viewport.addEventListener('resize', fit, { passive: true });
        viewport.addEventListener('scroll', fit, { passive: true });
        const dismiss = () => {
            if (signal.aborted) return;
            lifetime.abort();
            input.value = '';
            input.type = 'password';
            viewport.removeEventListener('resize', fit);
            viewport.removeEventListener('scroll', fit);
            if (dialog.open) dialog.close();
            shell.remove();
            activeDialog = null;
        };
        find('.close').onclick = dismiss;
        dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
        dialog.addEventListener('close', dismiss);
        for (const event of ['keydown', 'keypress', 'keyup', 'input', 'paste']) {
            shell.addEventListener(event, e => e.stopPropagation());
        }
        eye.onclick = () => {
            const show = input.type === 'password';
            input.type = show ? 'text' : 'password';
            eye.setAttribute('aria-pressed', String(show));
            eye.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
            input.focus({ preventScroll: true });
        };
        const message = (text = '', invalid = false) => {
            feedback.textContent = text;
            find('.field').classList.toggle('invalid', invalid);
            input.setAttribute('aria-invalid', String(invalid));
            if (invalid) {
                input.focus({ preventScroll: true });
                input.select();
            }
        };
        if (notice) message(notice);
        input.oninput = () => message();
        form.onsubmit = async event => {
            event.preventDefault();
            event.stopPropagation();
            if (submit.disabled || signal.aborted) return;
            const password = input.value.trim();
            if (!legacyKey && !password) return message('请输入插件密码。', true);
            const scope = store ? form.elements.scope.value : remember.checked ? 'local' : 'once';
            submit.disabled = eye.disabled = remember.disabled = input.readOnly = true;
            for (const radio of form.querySelectorAll('[name=scope]')) radio.disabled = true;
            form.setAttribute('aria-busy', 'true');
            message('正在读取加密包…');
            const timeout = setTimeout(() => {
                if (signal.aborted) return;
                dismiss();
                globalThis.toastr?.error('读取超时，请重新打开世界书。');
            }, 30000);
            let result;
            try {
                result = await unpack(password, signal, feedback, legacyKey);
            } catch (error) {
                if (signal.aborted) return;
                const text = error instanceof DOMException ? '当前环境无法解锁，请检查酒馆版本。' : error.message;
                if (legacyKey) {
                    dismiss();
                    return promptUnlock(text, store);
                }
                input.readOnly = false;
                message(text, text.startsWith('密码不正确'));
                return;
            } finally {
                clearTimeout(timeout);
                form.removeAttribute('aria-busy');
                submit.disabled = eye.disabled = remember.disabled = input.readOnly = false;
                for (const radio of form.querySelectorAll('[name=scope]')) radio.disabled = false;
            }
            if (!result || signal.aborted || !dialog.open) return;
            dismiss();
            await showManager(result, scope, store);
        };
        document.body.appendChild(shell);
        activeDialog = shell;
        dialog.showModal();
    }

    async function lockDevice() {
        if (access === 'sync') {
            const store = syncStore();
            const current = await readSync(store);
            if (current?.ticket && current.ticket !== activeTicket) throw new Error('同步记录已改变');
            if (!current?.locked) await writeSync(store, null);
        } else if (access === 'local') {
            await deviceKey('remove');
        }
        activeTicket = access = null;
    }

    async function rememberUnlock(result, scope, store) {
        access = 'once';
        activeTicket = null;
        if (scope === 'sync') {
            try {
                await writeSync(store, result.ticket);
                activeTicket = result.ticket;
                access = 'sync';
                await deviceKey('remove').catch(() => {});
                globalThis.toastr?.success('已保存解锁凭据。请在 TT 同步中勾选「扩展商店」。');
            } catch {
                globalThis.toastr?.warning('未能确认同步凭据已保存。本页已解锁，请检查 TT 扩展存储后重试。');
            }
        } else if (scope === 'local') {
            try {
                await deviceKey('save', store ? { localOnly: true, key: result.key } : result.key);
                access = 'local';
            } catch {
                globalThis.toastr?.warning('当前环境无法保存解锁记录。本页可正常使用，下次需重新输入密码。');
            }
        }
    }

    async function restoreAccess() {
        if (access === 'once' || access === 'local') return {};
        let store = syncStore();
        const saved = access === 'sync' ? null : await deviceKey('get').catch(() => null);
        let record = null, notice = '';
        if (store && !saved?.localOnly) {
            try { record = await readSync(store); }
            catch { store = null; notice = syncUnavailable; }
        }
        // Read at each fresh panel open, including after a live TT-Sync operation.
        // Reuse the already authenticated module only for the exact same ticket.
        if (access === 'sync' && record?.ticket === activeTicket) return {};
        access = activeTicket = null;
        if (record?.invalid) return promptUnlock('同步凭据格式无效，请重新同步或输入密码。', store);
        if (record?.locked) return promptUnlock('', store);
        if (!record && !saved) return promptUnlock(notice, store);
        if (store && !record && saved && !saved.localOnly) {
            // Choosing local-only in an earlier version did not authorize sharing.
            return promptUnlock('', store, saved);
        }
        const key = record ? null : saved.key ?? saved;
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), 30000);
        try {
            const result = await unpack(null, abort.signal, null, key, record?.ticket);
            if (!result) return promptUnlock('读取超时，请重试。', store);
            if (record) {
                if (saved) await deviceKey('remove').catch(() => {});
                access = 'sync';
                activeTicket = result.ticket;
            } else {
                access = 'local';
            }
            return result;
        } catch (error) {
            return promptUnlock(error.message, store);
        } finally {
            clearTimeout(timer);
        }
    }

    async function showManager(result, scope, store) {
        if (opening || activeDialog) return;
        opening = true;
        try {
            if (result) await rememberUnlock(result, scope, store);
            else result = await restoreAccess();
            if (!result) return;
            if (!openManager) {
                const style = document.createElement('style');
                style.id = 'wb-manager-style';
                style.textContent = result.css;
                document.head.appendChild(style);
                openManager = result.open;
            }
            await openManager(lockDevice, access === 'sync');
        } catch {
            globalThis.toastr?.error('世界书管理器启动失败，请刷新后重试。');
        } finally {
            opening = false;
        }
    }
    function installMenu() {
        const parent = document.querySelector('#options .options-content');
        if (!parent || document.getElementById(menuId)) return;
        const item = document.createElement('a');
        item.id = menuId;
        item.className = 'interactable';
        item.tabIndex = 0;
        item.title = '世界书管理';
        item.setAttribute('role', 'button');
        item.innerHTML = '<i aria-hidden="true" class="fa-lg fa-solid fa-book-journal-whills"></i><span>世界书</span>';
        item.addEventListener('click', event => {
            event.preventDefault();
            if (globalThis.jQuery) jQuery('#options').hide();
            else document.querySelector('#options').style.display = 'none';
            void showManager();
        });
        item.onkeydown = event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                item.click();
            }
        };
        parent.appendChild(item);
    }
    if (globalThis.jQuery) jQuery(installMenu);
    else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installMenu, { once: true });
    else installMenu();
}
installUnlock({"version":"2.7.1","rounds":600000,"hash":"6981a72d5712af27c08340f9ce7c3cc55b2cce4c8956eee82fb981fa5bd42424"});
