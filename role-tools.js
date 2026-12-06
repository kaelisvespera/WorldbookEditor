import { getContext } from '../../../extensions.js';
import { world_info } from '../../../world-info.js';
import { API, invalidateBoundBooksCache, mergePrimaryWorld, persistSettings } from './api.js';
import { Actions } from './actions.js';
import { STATE } from './state.js';
import { fitDialogViewport } from './dialogs.js';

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

function createPicker(section, find, createRow, change, emptyText) {
    const query = section.querySelector('input');
    const rows = section.querySelector('.wb-pro-picker');
    const previous = section.querySelector('[data-page="-1"]');
    const next = section.querySelector('[data-page="1"]');
    const pager = section.querySelector('.wb-role-pages');
    const label = section.querySelector('[data-page-label]');
    let page = 0;
    const refresh = () => {
        const results = find(query.value.trim().toLocaleLowerCase());
        const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
        page = Math.min(page, pages - 1);
        const nodes = results.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(item => {
            const { key, title, summary, checked, single, tooltip } = createRow(item);
            const line = document.createElement('label');
            line.className = 'wb-pro-row wb-role-row';
            const input = document.createElement('input');
            input.type = single ? 'radio' : 'checkbox';
            if (single) input.name = 'wb-role-book';
            input.value = key;
            input.checked = checked;
            input.onchange = () => change(key, input.checked);
            const detail = document.createElement('span');
            detail.className = 'wb-role-row-copy';
            const name = document.createElement('span');
            name.className = 'wb-role-row-title';
            name.textContent = title;
            name.title = tooltip || title;
            detail.append(name);
            if (summary) {
                const small = document.createElement('small');
                small.textContent = summary;
                detail.append(small);
            }
            line.append(input, detail);
            return line;
        });
        rows.replaceChildren(...nodes);
        if (!nodes.length) {
            const empty = document.createElement('p');
            empty.className = 'wb-role-empty';
            empty.textContent = emptyText(query.value.trim());
            rows.append(empty);
        }
        label.textContent = '第 ' + (page + 1) + ' / ' + pages + ' 页';
        pager.hidden = pages === 1;
        previous.disabled = page === 0;
        next.disabled = page + 1 === pages;
    };
    const goTo = index => {
        page = index;
        refresh();
        rows.scrollTop = 0;
    };
    previous.onclick = () => goTo(page - 1);
    next.onclick = () => goTo(page + 1);
    query.addEventListener('input', () => goTo(0));
    return refresh;
}

export async function openRoleTools(UI) {
    if (saving || document.getElementById('wb-role-tools')) return;
    const opener = document.activeElement;
    const overlay = document.createElement('div');
    overlay.id = 'wb-role-tools';
    overlay.className = 'wb-sort-modal-overlay wb-role-overlay';
    const pages = label => `<div class="wb-role-pages" role="group" aria-label="${label}" hidden>
        <button type="button" class="wb-btn-rect" data-page="-1">上一页</button>
        <span data-page-label aria-live="polite"></span>
        <button type="button" class="wb-btn-rect" data-page="1">下一页</button>
    </div>`;
    overlay.innerHTML = `
        <div class="wb-sort-modal wb-pro-modal wb-role-dialog" role="dialog" aria-modal="true" aria-labelledby="wb-role-tools-title" tabindex="-1">
            <div class="wb-sort-header wb-role-header">
                <div>
                    <h2 id="wb-role-tools-title">角色世界书绑定</h2>
                    <p class="wb-role-summary wb-role-targets" data-role-targets hidden></p>
                </div>
                <button type="button" class="wb-dialog-icon" aria-label="关闭" data-close><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
            </div>
            <div class="wb-role-steps" role="group" aria-label="绑定步骤">
                <button type="button" data-role-step="roles" aria-pressed="true" aria-controls="wb-role-characters">选择角色</button>
                <button type="button" data-role-step="operation" aria-pressed="false" aria-controls="wb-role-operation" disabled>绑定方式</button>
            </div>
            <div class="wb-sort-body wb-pro-body wb-role-body">
                <fieldset class="wb-role-section" id="wb-role-characters" data-role-pane="roles" aria-label="选择角色">
                    <section class="wb-role-picker" data-roles>
                        <input type="search" class="wb-role-input" aria-label="搜索角色" placeholder="搜索角色名或文件名">
                        <div class="wb-pro-picker wb-role-list" role="group" aria-label="可选角色"></div>
                        ${pages('角色分页')}
                    </section>
                    <div class="wb-role-actions">
                        <button type="button" class="wb-btn-rect" data-select-page>选择本页</button>
                        <button type="button" class="wb-btn-rect" data-clear-roles>清空选择</button>
                    </div>
                </fieldset>
                <fieldset class="wb-role-section" id="wb-role-operation" data-role-pane="operation" aria-label="绑定方式" hidden>
                    <label class="wb-role-operation-label" for="wb-role-mode">绑定操作</label>
                    <div class="wb-role-select">
                        <select class="wb-role-input wb-role-operation" id="wb-role-mode" data-operation>
                            <option value="primary">设置为主要世界书</option>
                            <option value="clear">解除主要世界书</option>
                            <option value="add">添加附加世界书</option>
                            <option value="remove">移除附加世界书</option>
                        </select>
                        <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
                    </div>
                    <label class="wb-role-retain" data-retain-label><input type="checkbox" data-retain checked> 把原来的主书保留为附加书</label>
                    <section class="wb-role-picker" data-books>
                        <input type="search" class="wb-role-input" aria-label="搜索世界书" placeholder="搜索世界书">
                        <div class="wb-pro-picker wb-role-list" role="group" aria-label="可选世界书"></div>
                        ${pages('世界书分页')}
                        <div class="wb-role-summary" data-book-selection aria-live="polite"></div>
                    </section>
                    <p class="wb-role-summary wb-role-current-books" data-current-books hidden></p>
                    <ul class="wb-role-failures" data-failures hidden></ul>
                </fieldset>
            </div>
            <div class="wb-sort-footer wb-role-footer">
                <p class="wb-pro-status" data-status role="status" hidden></p>
                <div class="wb-role-footer-actions">
                    <strong class="wb-role-summary wb-role-footer-count" data-selection aria-live="polite"></strong>
                    <button type="button" class="wb-btn-rect" data-role-back hidden>返回选择角色</button>
                    <button type="button" class="wb-dialog-button wb-dialog-primary" data-role-next disabled>选择绑定方式</button>
                    <button type="button" class="wb-btn-rect" data-retry hidden>重试附加书保存</button>
                    <button type="button" class="wb-btn-rect" data-apply disabled hidden>保存绑定</button>
                </div>
            </div>
        </div>`;
    document.body.appendChild(overlay);
    fitDialogViewport(overlay);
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
    const body = $('.wb-role-body');
    const steps = [...overlay.querySelectorAll('[data-role-step]')];
    const panes = [...overlay.querySelectorAll('[data-role-pane]')];
    const scrollPositions = new Map();
    let currentStep = 'roles';
    let cards;
    let roleIndex;
    let auxiliary;
    let library = [];
    let loadingLibrary = true;
    let libraryError = '';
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
        const selectingRoles = currentStep === 'roles';
        $('[data-clear-roles]').disabled = saving || !roles.size;
        $('[data-select-page]').disabled = saving || !overlay.querySelector('[data-roles] .wb-pro-picker input');
        steps[0].disabled = saving;
        steps[1].disabled = saving || !roles.size;
        $('[data-role-next]').disabled = saving || !roles.size;
        $('[data-role-next]').hidden = !selectingRoles;
        $('[data-role-back]').disabled = saving;
        $('[data-role-back]').hidden = selectingRoles;
        $('[data-selection]').hidden = !selectingRoles;
        $('[data-role-targets]').hidden = selectingRoles;
        $('[data-status]').hidden = selectingRoles;
        $('[data-apply]').hidden = selectingRoles;
        $('[data-apply]').disabled = saving || retry.length > 0 || !roles.size || (operation.value !== 'clear' && !books.size);
        $('[data-retry]').hidden = selectingRoles || !retry.length;
        $('[data-retry]').disabled = saving;
        $('[data-close]').disabled = saving;
        const selectedRoles = '已选 ' + roles.size + ' 个角色';
        $('[data-selection]').textContent = selectedRoles;
        $('[data-role-targets]').textContent = selectedRoles;
        const bookSelection = $('[data-book-selection]');
        bookSelection.textContent = '已选 ' + books.size + ' 本';
        const currentBooks = $('[data-current-books]');
        const extras = roles.size === 1 ? auxiliaryBooks(auxiliary.get(roleFilename(roles.values().next().value))) : [];
        const remaining = extras.length > 4 ? ' 等 ' + extras.length + ' 本' : '';
        currentBooks.textContent = extras.length ? '当前附加书：' + extras.slice(0, 4).join('、') + remaining : '';
        currentBooks.hidden = !extras.length || operation.value === 'remove';
        for (const field of overlay.querySelectorAll('fieldset')) field.disabled = saving;
    };
    const showStep = step => {
        if (saving || step === currentStep || (step === 'operation' && !roles.size)) return;
        const oldList = $('[data-role-pane="' + currentStep + '"] .wb-role-list');
        scrollPositions.set(currentStep, { body: body.scrollTop, list: oldList.scrollTop });
        currentStep = step;
        for (const pane of panes) pane.hidden = pane.dataset.rolePane !== step;
        for (const button of steps) button.setAttribute('aria-pressed', String(button.dataset.roleStep === step));
        updateButtons();
        const restore = scrollPositions.get(step);
        body.scrollTop = restore?.body ?? 0;
        $('[data-role-pane="' + step + '"] .wb-role-list').scrollTop = restore?.list ?? 0;
        $('[data-role-step="' + step + '"]').focus({ preventScroll: true });
    };
    for (const button of steps) button.onclick = () => showStep(button.dataset.roleStep);
    $('[data-role-next]').onclick = () => showStep('operation');
    $('[data-role-back]').onclick = () => showStep('roles');
    const clearSaveResult = () => {
        if (retry.length) return;
        $('[data-status]').textContent = '';
        const details = $('[data-failures]');
        details.hidden = true;
        details.replaceChildren();
    };
    const updateRoles = createPicker($('[data-roles]'),
        term => term ? roleIndex.filter(role => role.search.includes(term)) : roleIndex,
        ({ avatar, name, fileName }) => {
            const primary = primaryBook(cards.get(avatar));
            const count = auxiliaryBooks(auxiliary.get(fileName)).length;
            return {
                key: avatar, title: name, tooltip: avatar, checked: roles.has(avatar),
                summary: (primary ? '主书 ' + primary : '未设置主书') + ' · 附加书 ' + count + ' 本',
            };
        },
        (avatar, checked) => {
            if (checked) roles.add(avatar);
            else roles.delete(avatar);
            if (operation.value === 'remove') updateBooks();
            clearSaveResult();
            updateButtons();
        }, term => term ? '没有找到匹配的角色。' : '当前没有可绑定的角色。');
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
        clearSaveResult();
        updateButtons();
    }, term => {
        if (operation.value === 'remove') {
            if (!roles.size) return '先选择要移除附加书的角色。';
            return term ? '没有找到匹配的附加书。' : '所选角色没有附加书。';
        }
        if (loadingLibrary) return '正在读取世界书…';
        return libraryError || (term ? '没有找到匹配的世界书。' : '书库里还没有世界书。');
    });

    $('[data-clear-roles]').onclick = () => {
        roles.clear();
        books.clear();
        updateRoles();
        updateBooks();
        clearSaveResult();
        updateButtons();
    };
    $('[data-select-page]').onclick = () => {
        for (const checkbox of overlay.querySelectorAll('[data-roles] .wb-pro-picker input')) roles.add(checkbox.value);
        updateRoles();
        if (operation.value === 'remove') updateBooks();
        clearSaveResult();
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
        clearSaveResult();
        updateButtons();
    };
    $('[data-retain]').onchange = clearSaveResult;

    async function save(retryOnly) {
        if (saving || currentStep !== 'operation') return;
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
            const unchanged = attempts - success - failed.size;
            const statusParts = ['已保存 ' + success + ' 个'];
            if (unchanged) statusParts.push(unchanged + ' 个无需修改');
            if (failed.size) statusParts.push(failed.size + ' 个未完整保存');
            $('[data-status]').textContent = statusParts.join(' · ');
            const details = $('[data-failures]');
            details.replaceChildren(...result.failures.slice(0, PAGE_SIZE).map(failure => {
                const item = document.createElement('li');
                item.textContent = failure.text + (result.changed.has(failure.avatar) ? '，主书已写入' : '');
                return item;
            }));
            details.hidden = !failed.size;
            if (!details.hidden) details.scrollIntoView({ block: 'nearest' });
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
    updateRoles();
    updateBooks();
    updateButtons();
    try {
        library = (await API.getAllBookNames()).sort((a, b) => a.localeCompare(b))
            .map(name => ({ name, search: name.toLocaleLowerCase() }));
    } catch (error) {
        libraryError = '读取世界书失败。' + error.message;
    }
    loadingLibrary = false;
    if (!overlay.isConnected) return;
    updateBooks();
    updateButtons();
}
