// WorldbookEditor · conniegarde8 / kaelisvespera
// This file contains the local unlock screen and the encrypted package reader only.
function installUnlock({ version, rounds, hash }) {
    const menuId = 'wb-menu-btn-v6';
    let openManager, activeDialog, opening = false, unlocked = false, remembered = false;
    const encoder = new TextEncoder();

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

    async function unpack(password, signal, feedback, saved) {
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
        if (!key) {
            feedback.textContent = '正在验证密码…';
            const raw = encoder.encode(password);
            const base = await subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
            raw.fill(0);
            key = await subtle.deriveKey({
                name: 'PBKDF2', salt: bytes.subarray(0, 16), hash: 'SHA-256', iterations: rounds,
            }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        }
        if (signal.aborted) return;
        let plain;
        try {
            plain = new Uint8Array(await subtle.decrypt({
                name: 'AES-GCM', iv: bytes.subarray(16, 28),
                additionalData: encoder.encode('WorldbookEditor/' + version), tagLength: 128,
            }, key, bytes.subarray(28)));
        } catch {
            if (saved) {
                await deviceKey('remove').catch(() => {});
                throw new Error('本机解锁记录已失效，请重新输入密码。');
            }
            throw new Error('密码不正确，请检查大小写后重试。');
        }
        if (signal.aborted) { plain.fill(0); return; }
        if (openManager) { plain.fill(0); return { key }; }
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
                key,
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
    .submit { width: 100%; padding: 11px; min-height: 48px; margin-top: 10px; font-weight: 600;
        color: var(--on-action); background: var(--action); }
    .submit:active { opacity: .8; }
    @media (hover: hover) { button:not(.submit):hover { background: var(--soft); } }
    .compact form { padding-block: 17px; }
    .compact h2 { font-size: 1.14em; padding-right: 34px; text-align: left; }
    .compact p { text-align: left; margin: 6px 0 12px; }
    .compact .seal, .tiny p { display: none; }
    .compact .submit { margin-top: 4px; }
    .tiny label[for=password] { margin-top: 10px; }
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
        <button class="submit" type="submit">解锁</button>
      </form>
    </dialog>`;

    function promptUnlock(notice = '') {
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
        (mobile ? find('h2') : input).setAttribute('autofocus', '');
        const fit = () => {
            const vv = window.visualViewport;
            const h = vv?.height || innerHeight, w = vv?.width || innerWidth;
            dialog.style.setProperty('--w', w + 'px');
            dialog.style.setProperty('--h', h + 'px');
            dialog.style.setProperty('--x', ((vv?.offsetLeft || 0) + w / 2) + 'px');
            dialog.style.setProperty('--y', ((vv?.offsetTop || 0) + h / 2) + 'px');
            dialog.classList.toggle('compact', h < 500);
            dialog.classList.toggle('tiny', h < 400);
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
            if (!password) return message('请输入插件密码。', true);
            submit.disabled = eye.disabled = remember.disabled = input.readOnly = true;
            form.setAttribute('aria-busy', 'true');
            message('正在读取加密包…');
            const timeout = setTimeout(() => {
                if (signal.aborted) return;
                dismiss();
                globalThis.toastr?.error('读取超时，请重新打开世界书。');
            }, 30000);
            let result;
            try {
                result = await unpack(password, signal, feedback);
            } catch (error) {
                if (signal.aborted) return;
                const text = error instanceof DOMException ? '当前环境无法解锁，请检查酒馆版本。' : error.message;
                input.readOnly = false;
                message(text, text.startsWith('密码不正确'));
                return;
            } finally {
                clearTimeout(timeout);
                form.removeAttribute('aria-busy');
                submit.disabled = eye.disabled = remember.disabled = input.readOnly = false;
            }
            if (!result || signal.aborted || !dialog.open) return;
            const persist = remember.checked;
            dismiss();
            await showManager(result, persist);
        };
        document.body.appendChild(shell);
        activeDialog = shell;
        dialog.showModal();
    }

    async function lockDevice() {
        if (remembered) await deviceKey('remove');
        remembered = unlocked = false;
    }

    async function showManager(result, persist) {
        if (opening || activeDialog) return;
        opening = true;
        try {
            if (!unlocked) {
                if (!result) {
                    const key = await deviceKey('get').catch(() => null);
                    if (!key) return promptUnlock();
                    const abort = new AbortController();
                    const timer = setTimeout(() => abort.abort(), 30000);
                    try {
                        result = await unpack(null, abort.signal, null, key);
                        if (!result) return promptUnlock('读取超时，请重试。');
                        remembered = true;
                    } catch (error) {
                        return promptUnlock(error.message);
                    } finally {
                        clearTimeout(timer);
                    }
                } else if (persist) {
                    try {
                        await deviceKey('save', result.key);
                        remembered = true;
                    } catch {
                        globalThis.toastr?.warning('当前环境无法保存解锁记录。本页可正常使用，下次需重新输入密码。');
                    }
                }
                if (!openManager) {
                    const style = document.createElement('style');
                    style.id = 'wb-manager-style';
                    style.textContent = result.css;
                    document.head.appendChild(style);
                    openManager = result.open;
                }
                unlocked = true;
            }
            await openManager(lockDevice);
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
installUnlock({"version":"2.7.0","rounds":600000,"hash":"eca82499660002041fb2ada2976d22673a83653a6f4b5f6ed380e3c6ee29796a"});
