import { Actions } from './actions.js';
import { API } from './api.js';
import { STATE } from './state.js';

const PAGE_SIZE = 45;
const DETAIL_LIMIT = 20;
const FIELD_LABELS = new Map(Object.entries({
    comment: '标题', content: '正文', key: '主关键词', keysecondary: '次要关键词',
    disable: '启停', constant: '蓝灯', vectorized: '向量化', position: '插入位置',
    depth: '深度', role: '注入角色', order: '顺序', probability: '触发概率',
}));

function groupBookNames(names) {
    const groups = new Map();
    const books = names.map(name => {
        const searchName = name.normalize('NFKC').toLowerCase();
        const group = searchName.trim()
            .replace(/[\s._()[\]—-]*(?:备份|副本|复制)[\s._()[\]—-]*$/u, '')
            .replace(/[\s._()[\]—-]*(?:version|ver|rev|v|版本)[\s._-]*\d+(?:[._-]\d+)*[\s._()[\]—-]*$/u, '')
            .replace(/[^\p{L}\p{N}]/gu, '');
        if (group.length >= 2) groups.set(group, (groups.get(group) ?? 0) + 1);
        return { name, searchName, group };
    });
    return books.map(book => ({ ...book, similar: groups.get(book.group) ?? 0 }));
}

function sameValue(left, right) {
    if (left === right) return true;
    if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
    if (Array.isArray(left) !== Array.isArray(right)) return false;
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length &&
        keys.every(key => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
}

function compareEntries(left, right) {
    const remainingContent = new Map();
    const rightEntries = new Map();
    for (const entry of right) {
        const content = entry.content ?? '';
        remainingContent.set(content, (remainingContent.get(content) ?? 0) + 1);
        rightEntries.set(String(entry.uid), entry);
    }

    let equalContent = 0;
    let equalEntries = 0;
    let differentEntries = 0;
    let leftOnly = 0;
    const differences = [];
    const leftExamples = [];
    for (const entry of left) {
        const content = entry.content ?? '';
        const remaining = remainingContent.get(content) ?? 0;
        if (remaining > 0) {
            equalContent++;
            remainingContent.set(content, remaining - 1);
        }
        const uid = String(entry.uid);
        const other = rightEntries.get(uid);
        if (!other) {
            leftOnly++;
            if (leftExamples.length < DETAIL_LIMIT) leftExamples.push(entry);
            continue;
        }
        rightEntries.delete(uid);
        const keys = new Set([...Object.keys(entry), ...Object.keys(other)]);
        const fields = [...keys].filter(key => key !== 'uid' && !sameValue(entry[key], other[key]));
        if (fields.length === 0) {
            equalEntries++;
        } else {
            differentEntries++;
            if (differences.length < DETAIL_LIMIT) {
                differences.push({ uid, left: entry.comment, right: other.comment, fields });
            }
        }
    }
    const rightExamples = [];
    for (const entry of rightEntries.values()) {
        if (rightExamples.length === DETAIL_LIMIT) break;
        rightExamples.push(entry);
    }
    return {
        equalContent, equalEntries, differentEntries, leftOnly, rightOnly: rightEntries.size,
        differences, leftExamples, rightExamples,
    };
}

function paragraph(parent, text) {
    const line = document.createElement('p');
    line.textContent = text;
    parent.append(line);
}

function renderComparison(panel, leftName, rightName, left, right) {
    const result = compareEntries(left, right);
    const books = document.createElement('div');
    books.className = 'wb-pro-compare-grid';
    for (const [name, entries] of [[leftName, left], [rightName, right]]) {
        const card = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = name;
        card.append(title);
        paragraph(card, `${entries.length} 条 · 启用 ${entries.filter(entry => !entry.disable).length} 条`);
        books.append(card);
    }
    panel.replaceChildren(books);
    paragraph(panel, `正文完全相同 ${result.equalContent} 条（重复正文逐条计数）`);
    paragraph(panel, `相同 UID 的条目中，字段相同 ${result.equalEntries} 条，存在差异 ${result.differentEntries} 条。仅左侧有 ${result.leftOnly} 个 UID，仅右侧有 ${result.rightOnly} 个 UID。`);
    if (result.differences.length) {
        const list = document.createElement('ul');
        for (const item of result.differences) {
            const row = document.createElement('li');
            const label = item.left === item.right ? item.left : `${item.left || '未命名'} → ${item.right || '未命名'}`;
            row.textContent = `#${item.uid} ${label || '未命名'} · ${item.fields.map(field => FIELD_LABELS.get(field) ?? field).join('、')}`;
            list.append(row);
        }
        panel.append(list);
        if (result.differentEntries > result.differences.length) {
            paragraph(panel, `列出前 ${result.differences.length} 条有差异的记录。`);
        }
    }
    for (const [label, examples, total] of [['仅左侧', result.leftExamples, result.leftOnly], ['仅右侧', result.rightExamples, result.rightOnly]]) {
        if (examples.length) {
            const detail = document.createElement('details');
            const summary = document.createElement('summary');
            summary.textContent = `${label}的条目 · ${total} 条`;
            detail.append(summary);
            for (const entry of examples) paragraph(detail, `#${entry.uid} ${entry.comment || '未命名'}`);
            if (total > examples.length) paragraph(detail, `列出前 ${examples.length} 条。`);
            panel.append(detail);
        }
    }
}

function referenceSummary(bindings, chatName, name) {
    const book = bindings[name] ?? {};
    const primary = book.primary ?? [];
    const personaPrefix = '👤用户: ';
    return [
        ['全局启用', book.global ? ['是'] : []],
        ['角色主书', primary.filter(character => !character.startsWith(personaPrefix))],
        ['角色附加书', book.aux ?? []],
        ['用户画像', primary.filter(character => character.startsWith(personaPrefix)).map(persona => persona.slice(personaPrefix.length))],
        ['当前聊天', chatName === name ? (book.chat?.length ? book.chat.map(chat => [chat.charName, chat.chatName].filter(Boolean).join(' / ')) : ['已绑定']) : []],
    ];
}

export async function openLibraryTools(UI) {
    if (document.getElementById('wb-library-tools')) return;
    const previousFocus = document.activeElement;
    const overlay = document.createElement('div');
    overlay.id = 'wb-library-tools';
    overlay.className = 'wb-sort-modal-overlay';
    overlay.innerHTML = `
        <div class="wb-sort-modal wb-pro-modal" role="dialog" aria-modal="true" aria-labelledby="wb-library-title">
            <div class="wb-sort-header">
                <span id="wb-library-title">世界书比较与批量管理</span>
                <button type="button" data-action="close" class="wb-btn-black">关闭</button>
            </div>
            <div class="wb-pro-body">
                <div class="wb-pro-library-controls">
                    <input type="search" class="wb-input-dark" placeholder="搜索书名" aria-label="搜索世界书">
                    <label><input type="checkbox" data-action="similar"> 仅相似书名</label>
                </div>
                <fieldset class="wb-pro-list" aria-label="选择要管理的世界书"></fieldset>
                <div class="wb-pro-actions">
                    <button type="button" data-action="previous" class="wb-btn-black">上一页</button>
                    <span data-output="page"></span>
                    <button type="button" data-action="next" class="wb-btn-black">下一页</button>
                </div>
                <div class="wb-pro-actions">
                    <span data-output="selection" aria-live="polite"></span>
                    <button type="button" data-action="clear" class="wb-btn-black">清空选择</button>
                    <button type="button" data-action="compare" class="wb-btn-rect">比较两本</button>
                    <button type="button" data-action="delete" class="wb-btn-black">删除所选</button>
                </div>
                <div class="wb-pro-status" role="status" data-output="status"></div>
                <section class="wb-pro-reference" aria-label="绑定引用" aria-live="polite" hidden></section>
                <section class="wb-pro-compare" aria-label="比较结果" aria-live="polite" hidden></section>
            </div>
        </div>`;
    const find = selector => overlay.querySelector(selector);
    const button = action => find(`[data-action="${action}"]`);
    const output = key => find(`[data-output="${key}"]`);
    const search = find('input[type="search"]');
    const list = find('fieldset');
    const reference = find('.wb-pro-reference');
    const comparison = find('.wb-pro-compare');
    const selected = new Set();
    let books = [];
    let page = 0;
    let busy = 'initial';
    let referenceRequest;

    function syncControls() {
        output('selection').textContent = selected.size ? `已选 ${selected.size} 本` : '选两本世界书即可比较';
        button('clear').disabled = Boolean(busy) || selected.size === 0;
        button('compare').disabled = Boolean(busy) || selected.size !== 2;
        button('delete').disabled = Boolean(busy) || selected.size === 0;
    }

    function renderBooks() {
        const term = search.value.normalize('NFKC').trim().toLowerCase();
        const onlySimilar = button('similar').checked;
        const matches = books.filter(book => (!onlySimilar || book.similar > 1) && book.searchName.includes(term));
        const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
        page = Math.min(page, pages - 1);
        const fragment = document.createDocumentFragment();
        for (const book of matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)) {
            const row = document.createElement('div');
            row.className = 'wb-pro-row';
            const label = document.createElement('label');
            label.className = 'wb-pro-row-main';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = selected.has(book.name);
            checkbox.dataset.book = book.name;
            const name = document.createElement('span');
            name.textContent = book.name;
            label.append(checkbox, name);
            if (book.similar > 1) {
                const group = document.createElement('small');
                group.textContent = `相似组 ${book.similar} 本`;
                label.append(group);
            }
            const references = document.createElement('button');
            references.type = 'button';
            references.className = 'wb-btn-black';
            references.textContent = '查看引用';
            references.dataset.reference = book.name;
            references.setAttribute('aria-label', `查看「${book.name}」的引用`);
            row.append(label, references);
            fragment.append(row);
        }
        list.replaceChildren(fragment);
        if (!matches.length) paragraph(list, onlySimilar ? '没有匹配的相似书名。' : '没有匹配的世界书。');
        output('page').textContent = `${page + 1} / ${pages} 页 · ${matches.length} 本`;
        button('previous').disabled = Boolean(busy) || page === 0;
        button('next').disabled = Boolean(busy) || page >= pages - 1;
        syncControls();
    }

    function setBusy(task) {
        busy = task;
        const locked = Boolean(task);
        list.disabled = locked;
        search.disabled = locked;
        button('similar').disabled = locked;
        button('close').disabled = task === 'delete';
        if (locked) {
            button('previous').disabled = true;
            button('next').disabled = true;
            syncControls();
        } else {
            renderBooks();
        }
    }

    function clearComparison() {
        comparison.replaceChildren();
        comparison.hidden = true;
    }

    async function showReferences(name) {
        const request = Symbol();
        referenceRequest = request;
        reference.hidden = false;
        reference.replaceChildren();
        paragraph(reference, `正在读取「${name}」的绑定引用…`);
        try {
            const [bindings, currentChat] = await Promise.all([API.getAllBoundBookNames(), API.getChatBinding()]);
            if (!overlay.isConnected || referenceRequest !== request) return;
            reference.replaceChildren();
            const title = document.createElement('strong');
            title.textContent = `「${name}」的绑定引用`;
            reference.append(title);
            for (const [label, values] of referenceSummary(bindings, currentChat, name)) {
                const shown = values.slice(0, DETAIL_LIMIT);
                const more = values.length - shown.length;
                paragraph(reference, `${label} · ${shown.join('、') || '无'}${more ? `，另有 ${more} 项` : ''}`);
            }
            paragraph(reference, '历史聊天的引用未扫描。');
        } catch (error) {
            if (!overlay.isConnected || referenceRequest !== request) return;
            reference.replaceChildren();
            paragraph(reference, `读取绑定引用失败。${error.message}`);
        }
    }

    document.body.append(overlay);
    UI.setupModalPositioning(find('.wb-pro-modal'), overlay);
    const remove = overlay.remove.bind(overlay);
    overlay.remove = () => {
        if (busy === 'delete') return;
        remove();
        if (previousFocus?.isConnected) previousFocus.focus();
    };
    button('close').onclick = () => overlay.remove();
    overlay.onclick = event => { if (event.target === overlay) overlay.remove(); };
    button('close').focus();

    list.onchange = event => {
        const checkbox = event.target.closest('input[data-book]');
        if (!checkbox || busy) return;
        const { book } = checkbox.dataset;
        if (checkbox.checked) selected.add(book);
        else selected.delete(book);
        clearComparison();
        syncControls();
    };
    list.onclick = event => {
        const target = event.target.closest('[data-reference]');
        if (target && !busy) void showReferences(target.dataset.reference);
    };
    search.oninput = UI.debounce(() => {
        if (busy || !overlay.isConnected) return;
        page = 0;
        renderBooks();
    }, 100);
    button('similar').onchange = () => { page = 0; renderBooks(); };
    button('previous').onclick = () => { page--; renderBooks(); };
    button('next').onclick = () => { page++; renderBooks(); };
    button('clear').onclick = () => { selected.clear(); clearComparison(); renderBooks(); };
    button('compare').onclick = async () => {
        if (busy || selected.size !== 2) return;
        const [left, right] = selected;
        setBusy('compare');
        comparison.hidden = false;
        comparison.replaceChildren();
        paragraph(comparison, '正在读取所选的两本世界书…');
        try {
            await Actions.flushPendingSave();
            if (!overlay.isConnected) return;
            const [leftEntries, rightEntries] = await Promise.all([API.loadBook(left), API.loadBook(right)]);
            if (overlay.isConnected) renderComparison(comparison, left, right, leftEntries, rightEntries);
        } catch (error) {
            comparison.replaceChildren();
            paragraph(comparison, `比较失败。${error.message}`);
        } finally {
            if (overlay.isConnected) setBusy(null);
        }
    };
    button('delete').onclick = async () => {
        if (busy || !selected.size) return;
        const names = [...selected];
        const preview = names.slice(0, DETAIL_LIMIT).map(name => `「${name}」`).join('、');
        const remainder = names.length > DETAIL_LIMIT ? `等 ${names.length} 本` : '';
        if (!confirm(`永久删除 ${names.length} 本世界书？\n${preview}${remainder}\n历史聊天的绑定引用未扫描。`)) return;
        setBusy('delete');
        output('status').textContent = `正在删除 ${names.length} 本世界书…`;
        try {
            await Actions.flushPendingSave();
            const { deleted, failed, cleanupErrors } = await API.deleteBooks(names);
            const removed = new Set(deleted);
            for (const name of deleted) {
                selected.delete(name);
                Actions.clearDeletedBook(name);
            }
            const currentNames = await API.getAllBookNames().catch(() => books.map(book => book.name));
            books = groupBookNames(currentNames.filter(name => !removed.has(name)).sort((a, b) => a.localeCompare(b)));
            const remaining = new Set(books.map(book => book.name));
            for (const name of selected) if (!remaining.has(name)) selected.delete(name);
            referenceRequest = undefined;
            reference.hidden = true;
            clearComparison();
            STATE.isManageDirty = true;
            await Actions.refreshAllContext();
            output('status').textContent = `已删除 ${deleted.length} 本${failed.length ? `，${failed.length} 项需要核对` : ''}。`;
            for (const { name, error } of failed.slice(0, DETAIL_LIMIT)) {
                paragraph(output('status'), `「${name}」 · ${error?.message ?? String(error)}`);
            }
            if (cleanupErrors.length) {
                paragraph(output('status'), `已删除的书有 ${cleanupErrors.length} 项引用清理需要核对。`);
                for (const error of cleanupErrors.slice(0, DETAIL_LIMIT)) paragraph(output('status'), error);
            }
        } catch (error) {
            output('status').textContent = `批量删除未完成。${error.message}`;
        } finally {
            setBusy(null);
        }
    };

    setBusy('initial');
    output('status').textContent = '正在读取世界书名称…';
    try {
        const names = await API.getAllBookNames();
        if (overlay.isConnected) {
            books = groupBookNames(names.sort((a, b) => a.localeCompare(b)));
            output('status').textContent = '';
        }
    } catch (error) {
        output('status').textContent = `读取世界书名称失败。${error.message}`;
    } finally {
        if (overlay.isConnected) setBusy(null);
    }
}
