import { getContext } from '../../../extensions.js';
import { world_info } from '../../../world-info.js';
import { API, invalidateBoundBooksCache, mergePrimaryWorld, persistSettings } from './api.js';
import { Actions } from './actions.js';
import { STATE } from './state.js';

const PAGE_SIZE = 20;
let saving = false;

function readRoles() {
    return new Map((getContext().characters || [])
        .filter(card => typeof card?.avatar === 'string' && card.avatar)
        .map(card => [card.avatar, card]));
}

function indexAuxiliary(rows) {
    const indexed = new Map();
    for (const row of rows || []) {
        if (row?.name && !indexed.has(row.name)) indexed.set(row.name, row);
    }
    return indexed;
}

const primaryBook = card => card?.data?.extensions?.world || '';
const auxiliaryBooks = row => Array.isArray(row?.extraBooks) ? row.extraBooks : [];
// 同宿主 getCharaFilename 的文件名规则，避免每张角色卡重新获取上下文。
const roleFilename = avatar => avatar.replace(/\.[^/.]+$/, '');

function replaceAuxiliaryRows(rows, replacements) {
    const pending = new Map(replacements);
    const updated = [];
    for (const row of rows || []) {
        if (!replacements.has(row?.name)) {
            updated.push(row);
        } else if (pending.has(row.name)) {
            if (pending.get(row.name)) updated.push(pending.get(row.name));
            pending.delete(row.name);
        }
    }
    for (const row of pending.values()) {
        if (row) updated.push(row);
    }
    return updated;
}

async function saveAuxiliary(plans, cards) {
    const index = indexAuxiliary(world_info.charLore);
    const changes = new Map();
    const failures = [];
    const changed = new Set();
    for (const plan of plans) {
        const card = cards.get(plan.avatar);
        const primary = primaryBook(card);
        if (!card || (plan.target !== undefined && primary !== plan.target)) {
            failures.push({ avatar: plan.avatar, text: plan.name + '（角色或主书已变化，请重新选择）' });
            continue;
        }
        const fileName = roleFilename(plan.avatar);
        if (!fileName) continue;
        const row = index.get(fileName);
        const before = auxiliaryBooks(row);
        const omitted = new Set(plan.remove);
        const next = before.filter(name => !omitted.has(name));
        const seen = new Set(next);
        for (const name of plan.add) {
            if (name !== primary && !seen.has(name)) {
                next.push(name);
                seen.add(name);
            }
        }
        if (before.length === next.length && before.every((name, i) => name === next[i])) continue;
        changes.set(fileName, next.length ? { ...row, name: fileName, extraBooks: next } : null);
        changed.add(plan.avatar);
    }
    if (!changes.size) return { changed, failures };

    world_info.charLore = replaceAuxiliaryRows(world_info.charLore, changes);
    try {
        await persistSettings();
        return { changed, failures };
    } catch (error) {
        // 只撤回本次写入的行，保留等待期间其他来源修改的设置。
        const current = indexAuxiliary(world_info.charLore);
        const restore = new Map();
        for (const [name, row] of changes) {
            if ((current.get(name) || null) === row) restore.set(name, index.get(name) || null);
        }
        if (restore.size) world_info.charLore = replaceAuxiliaryRows(world_info.charLore, restore);
        for (const plan of plans) {
            if (changed.has(plan.avatar)) {
                failures.push({ avatar: plan.avatar, text: plan.name + '（' + error.message + '）', retry: plan });
            }
        }
        return { changed: new Set(), failures };
    }
}

async function applyRoleOperation(avatars, operation, books, retainPrevious) {
    const cards = readRoles();
    const failures = [];
    const changed = new Set();
    const plans = [];
    for (const avatar of avatars) {
        const card = cards.get(avatar);
        if (card) plans.push({ avatar, card, name: card.name || avatar, previous: primaryBook(card) });
        else failures.push({ avatar, text: avatar + '（角色已不存在）' });
    }
    const target = operation === 'clear' ? '' : books[0];
    if (operation === 'primary' || operation === 'clear') {
        const updates = plans.filter(plan => plan.previous !== target);
        if (updates.length) {
            try {
                const updated = await mergePrimaryWorld(updates.map(plan => plan.card), target, { allowPartial: true });
                for (const { avatar, name } of updates) {
                    if (updated.has(avatar)) changed.add(avatar);
                    else failures.push({ avatar, text: name + '（主书写入失败）' });
                }
            } catch (error) {
                for (const { avatar, name } of updates) failures.push({ avatar, text: name + '（' + error.message + '）' });
            }
        }
    }
    if (operation !== 'clear') {
        const failed = new Set(failures.map(failure => failure.avatar));
        const auxiliary = plans.filter(plan => !failed.has(plan.avatar)).map(({ avatar, name, previous }) => {
            if (operation === 'add') return { avatar, name, add: books, remove: [] };
            if (operation === 'remove') return { avatar, name, add: [], remove: books };
            return {
                avatar, name, target, remove: [target],
                add: retainPrevious && previous && previous !== target ? [previous] : [],
            };
        });
        const result = await saveAuxiliary(auxiliary, cards);
        for (const avatar of result.changed) changed.add(avatar);
        failures.push(...result.failures);
    }
    return { changed, failures };
}

function createPicker(section, find, createRow, change) {
    const query = section.querySelector('input');
    const rows = section.querySelector('.wb-pro-picker');
    const previous = section.querySelector('[data-page="-1"]');
    const next = section.querySelector('[data-page="1"]');
    const label = section.querySelector('[data-page-label]');
    let page = 0;
    const refresh = () => {
        const results = find(query.value.trim().toLocaleLowerCase());
        const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
        page = Math.min(page, pages - 1);
        const nodes = results.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(item => {
            const { key, title, summary, checked, single } = createRow(item);
            const line = document.createElement('label');
            line.className = 'wb-pro-row';
            const input = document.createElement('input');
            input.type = single ? 'radio' : 'checkbox';
            if (single) input.name = 'wb-role-book';
            input.value = key;
            input.checked = checked;
            input.onchange = () => change(key, input.checked);
            const detail = document.createElement('span');
            detail.textContent = title;
            if (summary) {
                const small = document.createElement('small');
                small.textContent = summary;
                detail.append(small);
            }
            line.append(input, detail);
            return line;
        });
        rows.replaceChildren(...nodes);
        if (!nodes.length) rows.textContent = '没有匹配项';
        label.textContent = (page + 1) + ' / ' + pages + ' · ' + results.length + ' 项';
        previous.disabled = page === 0;
        next.disabled = page + 1 === pages;
    };
    previous.onclick = () => { page--; refresh(); };
    next.onclick = () => { page++; refresh(); };
    query.addEventListener('input', () => { page = 0; refresh(); });
    return refresh;
}

export async function openRoleTools(UI) {
    if (saving || document.getElementById('wb-role-tools')) return;
    const opener = document.activeElement;
    const overlay = document.createElement('div');
    overlay.id = 'wb-role-tools';
    overlay.className = 'wb-sort-modal-overlay';
    const pages = '<div class="wb-pro-controls"><button type="button" data-page="-1">上一页</button><span data-page-label></span><button type="button" data-page="1">下一页</button></div>';
    overlay.innerHTML = `
        <div class="wb-sort-modal wb-pro-modal" role="dialog" aria-modal="true" aria-labelledby="wb-role-tools-title" tabindex="-1">
            <div class="wb-sort-header">
                <span id="wb-role-tools-title">角色世界书绑定</span>
                <button type="button" class="wb-btn-black" data-close>关闭</button>
            </div>
            <div class="wb-sort-body wb-pro-body">
                <fieldset>
                    <legend>选择角色</legend>
                    <section data-roles>
                        <input type="search" aria-label="搜索角色" placeholder="搜索角色名或文件名">
                        <div class="wb-pro-picker"></div>
                        ${pages}
                    </section>
                    <div class="wb-pro-controls">
                        <span data-selection></span>
                        <button type="button" data-select-page>选择本页</button>
                        <button type="button" data-clear-roles>清空选择</button>
                    </div>
                </fieldset>
                <fieldset>
                    <legend>绑定操作</legend>
                    <label>操作
                        <select data-operation>
                            <option value="primary">设置主要世界书</option>
                            <option value="clear">解除主要世界书</option>
                            <option value="add">添加附加世界书</option>
                            <option value="remove">移除附加世界书</option>
                        </select>
                    </label>
                    <label class="wb-pro-row" data-retain-label><input type="checkbox" data-retain checked> 将原主书保留为附加世界书</label>
                    <section data-books>
                        <input type="search" aria-label="搜索世界书" placeholder="搜索世界书">
                        <div class="wb-pro-picker"></div>
                        ${pages}
                        <div data-book-selection></div>
                    </section>
                </fieldset>
                <p class="wb-pro-status" data-status role="status"></p>
                <ul data-failures hidden></ul>
            </div>
            <div class="wb-sort-footer wb-pro-controls">
                <button type="button" class="wb-btn-rect" data-retry hidden>重试附加书保存</button>
                <button type="button" class="wb-btn-rect" data-apply disabled>保存绑定</button>
            </div>
        </div>`;
    document.body.appendChild(overlay);
    const $ = selector => overlay.querySelector(selector);
    const dialog = $('[role="dialog"]');
    const close = () => {
        if (saving) return;
        overlay.remove();
        opener?.focus();
    };
    $('[data-close]').onclick = close;
    overlay.onclick = event => { if (event.target === overlay) close(); };
    overlay.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            close();
        } else if (event.key === 'Tab') {
            const focusable = [...overlay.querySelectorAll('button:enabled, input:enabled, select:enabled')]
                .filter(control => !control.closest('[hidden]'));
            const edge = event.shiftKey ? focusable[0] : focusable.at(-1);
            if (!edge || document.activeElement === edge || document.activeElement === dialog) {
                event.preventDefault();
                (event.shiftKey ? focusable.at(-1) : focusable[0])?.focus();
            }
        }
    });
    $('[data-close]').focus();

    const roles = new Set();
    const books = new Set();
    const operation = $('[data-operation]');
    let cards;
    let roleIndex;
    let auxiliary;
    let library = [];
    let retry = [];

    const readRoleIndex = () => {
        cards = readRoles();
        auxiliary = indexAuxiliary(world_info.charLore);
        roleIndex = [...cards].map(([avatar, card]) => {
            const name = card.name || avatar;
            return { avatar, name, search: (name + ' ' + avatar).toLocaleLowerCase(), fileName: roleFilename(avatar) };
        }).sort((a, b) => a.name.localeCompare(b.name));
    };
    readRoleIndex();

    const updateButtons = () => {
        $('[data-clear-roles]').disabled = saving || !roles.size;
        $('[data-select-page]').disabled = saving || !overlay.querySelector('[data-roles] .wb-pro-picker input');
        $('[data-apply]').disabled = saving || retry.length > 0 || !roles.size || (operation.value !== 'clear' && !books.size);
        $('[data-retry]').hidden = !retry.length;
        $('[data-retry]').disabled = saving;
        $('[data-close]').disabled = saving;
        $('[data-selection]').textContent = '已选 ' + roles.size + ' 个角色';
        $('[data-book-selection]').textContent = '已选 ' + books.size + ' 本世界书';
        if (roles.size === 1) {
            const extras = auxiliaryBooks(auxiliary.get(roleFilename(roles.values().next().value)));
            if (extras.length) {
                const remaining = extras.length > 4 ? ' 等 ' + extras.length + ' 本' : '';
                $('[data-selection]').textContent += ' · 当前附加书 ' + extras.slice(0, 4).join('、') + remaining;
            }
        }
        for (const field of overlay.querySelectorAll('fieldset')) field.disabled = saving;
    };
    const updateRoles = createPicker($('[data-roles]'),
        term => term ? roleIndex.filter(role => role.search.includes(term)) : roleIndex,
        ({ avatar, name, fileName }) => ({
            key: avatar, title: name, checked: roles.has(avatar),
            summary: avatar + ' · 主书 ' + (primaryBook(cards.get(avatar)) || '无') + ' · 附加书 ' + auxiliaryBooks(auxiliary.get(fileName)).length + ' 本',
        }),
        (avatar, checked) => {
            if (checked) roles.add(avatar);
            else roles.delete(avatar);
            if (operation.value === 'remove') updateBooks();
            updateButtons();
        });
    const updateBooks = createPicker($('[data-books]'), term => {
        let names = library;
        if (operation.value === 'remove') {
            const attached = new Set();
            for (const avatar of roles) {
                for (const name of auxiliaryBooks(auxiliary.get(roleFilename(avatar)))) attached.add(name);
            }
            for (const name of books) if (!attached.has(name)) books.delete(name);
            names = [...attached].sort((a, b) => a.localeCompare(b)).map(name => ({ name, search: name.toLocaleLowerCase() }));
        }
        return term ? names.filter(item => item.search.includes(term)) : names;
    }, ({ name }) => ({ key: name, title: name, checked: books.has(name), single: operation.value === 'primary' }),
    (name, checked) => {
        if (operation.value === 'primary') books.clear();
        if (checked) books.add(name);
        else books.delete(name);
        updateButtons();
    });

    $('[data-clear-roles]').onclick = () => {
        roles.clear();
        books.clear();
        updateRoles();
        updateBooks();
        updateButtons();
    };
    $('[data-select-page]').onclick = () => {
        for (const checkbox of overlay.querySelectorAll('[data-roles] .wb-pro-picker input')) roles.add(checkbox.value);
        updateRoles();
        if (operation.value === 'remove') updateBooks();
        updateButtons();
    };
    $('[data-roles] input[type="search"]').addEventListener('input', updateButtons);
    $('[data-roles] [data-page="-1"]').addEventListener('click', updateButtons);
    $('[data-roles] [data-page="1"]').addEventListener('click', updateButtons);
    operation.onchange = () => {
        books.clear();
        $('[data-retain-label]').hidden = operation.value !== 'primary';
        $('[data-books]').hidden = operation.value === 'clear';
        updateBooks();
        updateButtons();
    };

    async function save(retryOnly) {
        if (saving) return;
        const selected = [...roles];
        const selectedBooks = [...books];
        const mode = operation.value;
        const retain = $('[data-retain]').checked;
        const attempts = retryOnly ? retry.length : selected.length;
        saving = true;
        $('[data-status]').textContent = '正在保存绑定…';
        $('[data-failures]').hidden = true;
        updateButtons();
        dialog.focus();
        try {
            if (!retryOnly && (mode === 'primary' || mode === 'add')) {
                const currentNames = new Set(await API.getAllBookNames());
                if (selectedBooks.some(name => !currentNames.has(name))) throw new Error('所选世界书已不存在，请重新选择');
            }
            const result = retryOnly
                ? await saveAuxiliary(retry, readRoles())
                : await applyRoleOperation(selected, mode, selectedBooks, retain);
            const failed = new Set(result.failures.map(failure => failure.avatar));
            const success = [...result.changed].filter(avatar => !failed.has(avatar)).length;
            retry = result.failures.flatMap(failure => failure.retry ? [failure.retry] : []);
            $('[data-status]').textContent = '已保存 ' + success + ' 个 · 无变化 ' + (attempts - success - failed.size) + ' 个 · 未完整保存 ' + failed.size + ' 个';
            const details = $('[data-failures]');
            details.replaceChildren(...result.failures.slice(0, PAGE_SIZE).map(failure => {
                const item = document.createElement('li');
                item.textContent = failure.text + (result.changed.has(failure.avatar) ? '，主书已写入' : '');
                return item;
            }));
            details.hidden = !failed.size;
            invalidateBoundBooksCache();
            STATE.isManageDirty = true;
            await Actions.refreshAllContext();
            if (STATE.currentView === 'binding') UI.renderBindingView();
        } catch (error) {
            $('[data-status]').textContent = '保存绑定失败。' + error.message;
        } finally {
            saving = false;
            readRoleIndex();
            updateRoles();
            updateBooks();
            updateButtons();
            ($('[data-retry]:not([hidden])') || $('[data-apply]:enabled') || $('[data-close]')).focus();
        }
    }
    $('[data-apply]').onclick = () => { void save(false); };
    $('[data-retry]').onclick = () => { void save(true); };
    try {
        library = (await API.getAllBookNames()).sort((a, b) => a.localeCompare(b))
            .map(name => ({ name, search: name.toLocaleLowerCase() }));
    } catch (error) {
        $('[data-status]').textContent = '读取世界书失败。' + error.message;
    }
    updateRoles();
    updateBooks();
    updateButtons();
}
