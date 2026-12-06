import { Actions } from './actions.js';
import { API } from './api.js';
import { confirmAction } from './dialogs.js';
import { STATE } from './state.js';

const PAGE_SIZE = 45;
const DETAIL_LIMIT = 20;
const FIELD_LABELS = new Map(Object.entries({
    comment: '标题', content: '正文', key: '主要关键词', keysecondary: '次要关键词',
    disable: '启用状态', constant: '蓝灯状态', vectorized: '向量化触发', position: '插入位置',
    depth: '插入深度', role: '消息角色', order: '插入顺序', outletName: '出口名称',
    selective: '启用次要关键词', selectiveLogic: '次要关键词逻辑',
    useProbability: '按概率激活', probability: '激活概率',
    excludeRecursion: '不被递归激活', preventRecursion: '不触发其他条目', delayUntilRecursion: '递归延迟层级',
    sticky: '黏性消息数', cooldown: '冷却消息数', delay: '延迟消息数',
    scanDepth: '扫描深度', caseSensitive: '区分大小写', matchWholeWords: '匹配完整单词',
    matchCharacterDescription: '匹配角色描述', matchCharacterPersonality: '匹配角色性格',
    matchScenario: '匹配情景', matchPersonaDescription: '匹配用户设定描述',
    matchCharacterDepthPrompt: '匹配角色备注', matchCreatorNotes: '匹配创作者注释',
    group: '包含组', useGroupScoring: '组内关键词评分', groupOverride: '组内优先选用',
    groupWeight: '组内权重', characterFilter: '角色筛选', triggers: '生成类型限制',
    displayIndex: '列表显示顺序', addMemo: '显示备注', automationId: '自动化 ID',
    extensions: '扩展数据',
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
    return line;
}

function renderDifferenceGroup(label, total, entries) {
    const detail = document.createElement('details');
    detail.className = 'wb-library-diff-group';
    const summary = document.createElement('summary');
    summary.className = 'wb-library-diff-summary';
    const caption = document.createElement('span');
    caption.className = 'wb-library-diff-label';
    caption.textContent = label;
    const count = document.createElement('span');
    count.className = 'wb-library-diff-count';
    count.textContent = `${total} 条`;
    const chevron = document.createElement('i');
    chevron.className = 'fa-solid fa-chevron-down wb-library-diff-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    summary.append(caption, count, chevron);

    const list = document.createElement('ul');
    list.className = 'wb-library-diff-list';
    for (const { uid, title, fields } of entries) {
        const row = document.createElement('li');
        row.className = 'wb-library-diff-row';
        const id = document.createElement('span');
        id.className = 'wb-library-diff-uid';
        id.textContent = `#${uid}`;
        const text = document.createElement('div');
        text.className = 'wb-library-diff-text';
        const name = document.createElement('strong');
        name.textContent = title || '未命名条目';
        text.append(name);
        if (fields) {
            const known = fields.map(field => FIELD_LABELS.get(field)).filter(Boolean);
            if (known.length) paragraph(text, known.join('、')).className = 'wb-library-diff-fields';
            const extra = fields.filter(field => !FIELD_LABELS.has(field));
            if (extra.length) {
                const extraDetail = document.createElement('details');
                extraDetail.className = 'wb-library-diff-extra';
                const extraSummary = document.createElement('summary');
                extraSummary.textContent = `其他设置 ${extra.length} 项`;
                extraDetail.append(extraSummary);
                paragraph(extraDetail, extra.join('、'));
                text.append(extraDetail);
            }
        }
        row.append(id, text);
        list.append(row);
    }
    detail.append(summary, list);
    if (total > entries.length) paragraph(detail, `显示前 ${entries.length} 条`).className = 'wb-library-diff-limit';
    return detail;
}

function renderComparison(panel, leftName, rightName, left, right) {
    const result = compareEntries(left, right);
    const books = document.createElement('div');
    books.className = 'wb-pro-compare-grid';
    for (const [side, name, entries] of [['左侧', leftName, left], ['右侧', rightName, right]]) {
        const card = document.createElement('article');
        card.className = 'wb-library-comparison-book';
        const label = document.createElement('small');
        label.textContent = side;
        const title = document.createElement('h3');
        title.textContent = name;
        card.append(label, title);
        paragraph(card, `${entries.length} 条 · 启用 ${entries.filter(entry => !entry.disable).length} 条`);
        books.append(card);
    }

    const metrics = document.createElement('dl');
    metrics.className = 'wb-library-metrics';
    for (const [id, label, count] of [
        ['different-entries', '同编号有差异', result.differentEntries],
        ['matching-entries', '同编号且相同', result.equalEntries],
        ['left-only', '左侧独有', result.leftOnly],
        ['right-only', '右侧独有', result.rightOnly],
        ['matching-content', '正文完全相同', result.equalContent],
    ]) {
        const metric = document.createElement('div');
        metric.dataset.metric = id;
        const name = document.createElement('dt');
        name.textContent = label;
        const value = document.createElement('dd');
        value.textContent = count;
        metric.append(name, value);
        if (id === 'matching-content') metric.title = '重复正文逐条计数。';
        metrics.append(metric);
    }

    const differences = document.createElement('section');
    differences.className = 'wb-library-differences';
    differences.setAttribute('aria-label', '条目差异');
    const changed = result.differences.map(({ uid, left, right, fields }) => ({
        uid,
        title: left === right ? left : `${left || '未命名条目'} → ${right || '未命名条目'}`,
        fields,
    }));
    const named = entries => entries.map(({ uid, comment }) => ({ uid, title: comment }));
    for (const [label, entries, total] of [
        ['同编号有差异', changed, result.differentEntries],
        ['仅左侧的条目', named(result.leftExamples), result.leftOnly],
        ['仅右侧的条目', named(result.rightExamples), result.rightOnly],
    ]) {
        if (entries.length) differences.append(renderDifferenceGroup(label, total, entries));
    }
    panel.replaceChildren(books, metrics);
    if (differences.childElementCount) panel.append(differences);
}

function referenceSummary(bindings, chatName, name) {
    const book = bindings[name] ?? {};
    const primary = book.primary ?? [];
    const personaPrefix = '👤用户: ';
    return [
        ['全局启用', [book.global ? '已启用' : '未启用']],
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
        <div class="wb-sort-modal wb-pro-modal wb-library-dialog" role="dialog" aria-modal="true" aria-labelledby="wb-library-title">
            <div class="wb-sort-header wb-library-header">
                <button type="button" data-action="back" class="wb-dialog-icon wb-library-back" aria-label="返回书库" hidden><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button>
                <div class="wb-library-heading">
                    <h2 class="wb-library-title" id="wb-library-title">整理书库</h2>
                    <p class="wb-library-subtitle" id="wb-library-subtitle" hidden></p>
                </div>
                <button type="button" data-action="close" class="wb-dialog-icon wb-library-close" aria-label="关闭"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
            </div>
            <div class="wb-pro-body wb-library-body" data-view="library">
                <div class="wb-pro-library-controls wb-library-controls">
                    <input type="search" class="wb-input-dark wb-library-search" placeholder="搜索书名" aria-label="搜索世界书">
                    <label class="wb-library-filter">
                        <input type="checkbox" data-action="similar">
                        <span>仅相似书名</span>
                    </label>
                </div>
                <fieldset class="wb-pro-list wb-library-list" aria-label="选择要管理的世界书"></fieldset>
                <div class="wb-library-pagination" role="group" aria-label="世界书分页">
                    <button type="button" data-action="previous" class="wb-btn-black">上一页</button>
                    <span class="wb-library-page-count" data-output="page" aria-live="polite"></span>
                    <button type="button" data-action="next" class="wb-btn-black">下一页</button>
                </div>
                <div class="wb-library-actions" role="group" aria-label="对所选世界书的操作">
                    <div class="wb-library-selection">
                        <span data-output="selection" aria-live="polite"></span>
                        <button type="button" data-action="clear" class="wb-btn-black">清空选择</button>
                    </div>
                    <div class="wb-library-action-buttons">
                        <button type="button" data-action="compare" class="wb-btn-rect">比较两本</button>
                        <button type="button" data-action="delete" class="wb-btn-black">删除所选</button>
                    </div>
                </div>
                <div class="wb-pro-status" role="status" data-output="status"></div>
            </div>
            <div class="wb-library-result" data-view="comparison" hidden>
                <section class="wb-library-result-scroll wb-pro-compare" aria-label="比较结果" aria-live="polite" tabindex="0"></section>
            </div>
        </div>`;
    const find = selector => overlay.querySelector(selector);
    const button = action => find(`[data-action="${action}"]`);
    const output = key => find(`[data-output="${key}"]`);
    const title = find('#wb-library-title');
    const subtitle = find('#wb-library-subtitle');
    const modal = find('.wb-library-dialog');
    const library = find('[data-view="library"]');
    const resultView = find('.wb-library-result');
    const search = find('input[type="search"]');
    const list = find('fieldset');
    const detail = find('.wb-library-result-scroll');
    const selected = new Set();
    let books = [];
    let page = 0;
    let pages = 1;
    let busy = 'initial';
    let detailRequest;
    let shelfScroll;

    function syncControls() {
        output('selection').textContent = selected.size ? `已选 ${selected.size} 本` : '选两本世界书即可比较';
        button('clear').hidden = selected.size === 0;
        button('clear').disabled = Boolean(busy) || selected.size === 0;
        button('compare').disabled = Boolean(busy) || selected.size !== 2;
        button('delete').disabled = Boolean(busy) || selected.size === 0;
        button('previous').disabled = Boolean(busy) || page === 0;
        button('next').disabled = Boolean(busy) || page >= pages - 1;
    }

    function renderBooks() {
        const term = search.value.normalize('NFKC').trim().toLowerCase();
        const onlySimilar = button('similar').checked;
        const matches = books.filter(book => (!onlySimilar || book.similar > 1) && book.searchName.includes(term));
        pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
        page = Math.min(page, pages - 1);
        const fragment = document.createDocumentFragment();
        for (const book of matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)) {
            const row = document.createElement('div');
            row.className = 'wb-pro-row wb-library-row';
            const label = document.createElement('label');
            label.className = 'wb-pro-row-main';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = selected.has(book.name);
            checkbox.dataset.book = book.name;
            const name = document.createElement('span');
            name.className = 'wb-library-row-name';
            name.textContent = book.name;
            name.title = book.name;
            const title = document.createElement('span');
            title.className = 'wb-library-row-text';
            title.append(name);
            if (book.similar > 1) {
                const group = document.createElement('small');
                group.className = 'wb-library-row-similarity';
                group.textContent = `相似组 ${book.similar} 本`;
                title.append(group);
            }
            label.append(checkbox, title);
            const references = document.createElement('button');
            references.type = 'button';
            references.className = 'wb-btn-black wb-library-reference-button';
            references.textContent = '查看引用';
            references.dataset.reference = book.name;
            references.setAttribute('aria-label', `查看「${book.name}」的引用`);
            row.append(label, references);
            fragment.append(row);
        }
        list.replaceChildren(fragment);
        if (!matches.length) paragraph(list, onlySimilar ? '没有匹配的相似书名。' : '没有匹配的世界书。');
        output('page').textContent = `${page + 1} / ${pages} 页 · ${matches.length} 本`;
        syncControls();
    }

    function setBusy(task) {
        busy = task;
        const locked = Boolean(task);
        list.disabled = locked;
        search.disabled = locked;
        button('similar').disabled = locked;
        button('close').disabled = task === 'confirm-delete' || task === 'delete';
        syncControls();
    }

    function openDetail(mode, heading, opener, status, subject = '') {
        const request = Symbol();
        detailRequest = request;
        shelfScroll = { body: library.scrollTop, list: list.scrollTop, opener };
        library.hidden = true;
        resultView.dataset.view = mode;
        resultView.hidden = false;
        button('back').hidden = false;
        title.textContent = heading;
        subtitle.textContent = subject;
        subtitle.hidden = !subject;
        if (subject) modal.setAttribute('aria-describedby', subtitle.id);
        detail.setAttribute('aria-label', mode === 'comparison' ? '比较结果' : '绑定引用');
        detail.replaceChildren();
        paragraph(detail, status);
        detail.scrollTop = 0;
        button('back').focus({ preventScroll: true });
        return request;
    }

    function returnToLibrary() {
        if (resultView.hidden) return;
        detailRequest = undefined;
        if (busy === 'compare') setBusy(null);
        resultView.hidden = true;
        button('back').hidden = true;
        detail.replaceChildren();
        library.hidden = false;
        title.textContent = '整理书库';
        subtitle.hidden = true;
        subtitle.textContent = '';
        modal.removeAttribute('aria-describedby');
        library.scrollTop = shelfScroll.body;
        list.scrollTop = shelfScroll.list;
        const { opener } = shelfScroll;
        (opener.isConnected ? opener : search).focus({ preventScroll: true });
    }

    async function showReferences(name, opener) {
        const request = openDetail('references', '世界书引用', opener, '正在读取绑定引用…', name);
        try {
            const [bindings, currentChat] = await Promise.all([API.getAllBoundBookNames(), API.getChatBinding()]);
            if (!overlay.isConnected || detailRequest !== request) return;
            const summary = document.createElement('dl');
            summary.className = 'wb-library-reference-summary';
            for (const [label, values] of referenceSummary(bindings, currentChat, name)) {
                const shown = values.slice(0, DETAIL_LIMIT);
                const more = values.length - shown.length;
                const row = document.createElement('div');
                const term = document.createElement('dt');
                const value = document.createElement('dd');
                term.textContent = label;
                value.textContent = `${shown.join('、') || '无'}${more ? `，另有 ${more} 项` : ''}`;
                row.append(term, value);
                summary.append(row);
            }
            detail.replaceChildren(summary);
            paragraph(detail, '历史聊天的引用未扫描。').className = 'wb-library-result-note';
        } catch (error) {
            if (!overlay.isConnected || detailRequest !== request) return;
            detail.replaceChildren();
            paragraph(detail, `读取绑定引用失败。${error.message}`);
        }
    }

    document.body.append(overlay);
    UI.setupModalPositioning(find('.wb-pro-modal'), overlay);
    const remove = overlay.remove.bind(overlay);
    overlay.remove = () => {
        if (busy === 'confirm-delete' || busy === 'delete') return;
        remove();
        if (previousFocus?.isConnected) previousFocus.focus();
    };
    button('close').onclick = () => overlay.remove();
    button('back').onclick = returnToLibrary;
    overlay.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || resultView.hidden) return;
        event.preventDefault();
        event.stopPropagation();
        returnToLibrary();
    });
    overlay.onclick = event => { if (event.target === overlay) overlay.remove(); };
    button('close').focus();

    list.onchange = event => {
        const checkbox = event.target.closest('input[data-book]');
        if (!checkbox || busy) return;
        const { book } = checkbox.dataset;
        if (checkbox.checked) selected.add(book);
        else selected.delete(book);
        syncControls();
    };
    list.onclick = event => {
        const target = event.target.closest('[data-reference]');
        if (target && !busy) void showReferences(target.dataset.reference, target);
    };
    search.oninput = UI.debounce(() => {
        if (!overlay.isConnected) return;
        page = 0;
        renderBooks();
    }, 100);
    button('similar').onchange = () => { page = 0; renderBooks(); };
    button('previous').onclick = () => { page--; renderBooks(); };
    button('next').onclick = () => { page++; renderBooks(); };
    button('clear').onclick = () => { selected.clear(); renderBooks(); };
    button('compare').onclick = async () => {
        if (busy || selected.size !== 2) return;
        const [left, right] = selected;
        setBusy('compare');
        const request = openDetail('comparison', '世界书对比', button('compare'), '正在读取所选的两本世界书…');
        try {
            await Actions.flushPendingSave();
            if (!overlay.isConnected || detailRequest !== request) return;
            const [leftEntries, rightEntries] = await Promise.all([API.loadBook(left), API.loadBook(right)]);
            if (overlay.isConnected && detailRequest === request) renderComparison(detail, left, right, leftEntries, rightEntries);
        } catch (error) {
            if (!overlay.isConnected || detailRequest !== request) return;
            detail.replaceChildren();
            paragraph(detail, `比较失败。${error.message}`);
        } finally {
            if (overlay.isConnected && detailRequest === request) setBusy(null);
        }
    };
    button('delete').onclick = async () => {
        if (busy || !selected.size) return;
        const names = [...selected];
        const preview = names.slice(0, DETAIL_LIMIT).map(name => `「${name}」`).join('、');
        const remainder = names.length > DETAIL_LIMIT ? `等 ${names.length} 本` : '';
        setBusy('confirm-delete');
        try {
            if (!await confirmAction({
                title: '删除所选世界书',
                message: `将永久删除 ${names.length} 本世界书。\n${preview}${remainder}\n历史聊天的绑定引用未扫描。`,
                confirmLabel: '永久删除',
                danger: true,
            })) return;
            setBusy('delete');
            output('status').textContent = `正在删除 ${names.length} 本世界书…`;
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
            const attempted = busy === 'delete';
            setBusy(null);
            if (attempted) renderBooks();
            else button('delete').focus({ preventScroll: true });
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
        if (overlay.isConnected) {
            setBusy(null);
            renderBooks();
        }
    }
}
