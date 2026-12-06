import { Actions } from './actions.js';
import { STATE } from './state.js';

const ACTIONS = [
    ['enable', '启用条目'], ['disable', '禁用条目'],
    ['constant', '设为蓝灯'], ['selective', '设为绿灯'], ['vectorized', '设为向量化'],
    ['position', '修改位置'], ['up', '上移'], ['down', '下移'],
    ['top', '置顶'], ['bottom', '置底'], ['delete', '删除条目'],
];
const POSITIONS = [
    [0, '角色定义之前'], [1, '角色定义之后'], [5, '示例消息之前'], [6, '示例消息之后'],
    [2, '作者注释之前'], [3, '作者注释之后'], [4, '@D 指定深度'], [7, 'Outlet 命名出口'],
];
const ROLES = [[0, '系统'], [1, '用户'], [2, '助手']];
const ORDER_ACTIONS = new Set(['up', 'down', 'top', 'bottom']);
const optionMarkup = options => options.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');

function orderSelection(entries, selected, direction) {
    const groups = new Map();
    for (const entry of entries) {
        const position = entry.position ?? 1;
        const key = position === 4 ? `4:${entry.depth ?? 4}` : position === 7 ? `7:${entry.outletName ?? ''}` : position;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(entry);
    }
    const nextOrders = new Map();
    const picked = entry => selected.has(String(entry.uid));
    for (const group of groups.values()) {
        if (!group.some(picked)) continue;
        let sorted = [...group];
        if (direction === 'top' || direction === 'bottom') {
            const yes = group.filter(picked);
            const no = group.filter(entry => !picked(entry));
            sorted = direction === 'top' ? [...yes, ...no] : [...no, ...yes];
        } else if (direction === 'up') {
            for (let i = 1; i < sorted.length; i++) {
                if (picked(sorted[i]) && !picked(sorted[i - 1])) [sorted[i - 1], sorted[i]] = [sorted[i], sorted[i - 1]];
            }
        } else {
            for (let i = sorted.length - 2; i >= 0; i--) {
                if (picked(sorted[i]) && !picked(sorted[i + 1])) [sorted[i], sorted[i + 1]] = [sorted[i + 1], sorted[i]];
            }
        }
        if (sorted.every((entry, index) => entry === group[index])) continue;
        const slots = group.map(entry => Number(entry.order) || 0).sort((a, b) => a - b);
        const distinct = new Set(slots).size === slots.length;
        sorted.forEach((entry, index) => {
            const order = distinct ? slots[index] : slots[0] + index;
            if (entry.order !== order) nextOrders.set(entry, order);
        });
    }
    return nextOrders.size ? entries.map(entry => nextOrders.has(entry) ? { ...entry, order: nextOrders.get(entry) } : entry) : entries;
}

function literalReplacement(entries, selected, find, replacement) {
    const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(escaped, 'gi');
    const examples = [];
    let occurrences = 0;
    let changed = 0;
    const next = entries.map(entry => {
        if (selected && !selected.has(String(entry.uid))) return entry;
        const previousCount = occurrences;
        let example;
        const replace = (value, label) => typeof value === 'string' ? value.replace(pattern, (match, index) => {
            if (match !== replacement) {
                occurrences++;
                if (!example && examples.length < 5) {
                    const head = value.slice(Math.max(0, index - 25), index);
                    const tail = value.slice(index + match.length, index + match.length + 25);
                    example = { label, before: head + match + tail, after: head + replacement + tail };
                }
            }
            return replacement;
        }) : value;
        const patch = {
            comment: replace(entry.comment, '名称'),
            content: replace(entry.content, '正文'),
            key: Array.isArray(entry.key) ? entry.key.map(key => replace(key, '主要关键词')) : entry.key,
            keysecondary: Array.isArray(entry.keysecondary) ? entry.keysecondary.map(key => replace(key, '次要关键词')) : entry.keysecondary,
        };
        if (previousCount === occurrences) return entry;
        changed++;
        if (example) examples.push({ ...example, title: entry.comment || '未命名条目', count: occurrences - previousCount });
        const result = { ...entry };
        for (const key of Object.keys(patch)) {
            if (Object.hasOwn(entry, key)) result[key] = patch[key];
        }
        return result;
    });
    return { entries, next, occurrences, changed, examples };
}

function addTargetOptions(form, bookName) {
    const search = form.elements.namedItem('targetQuery');
    const target = form.elements.namedItem('target');
    const transfer = form.elements.namedItem('transfer');
    const status = form.querySelector('[data-target-count]');
    const update = () => {
        const moving = transfer.value === 'move';
        const query = search.value.trim().toLowerCase();
        const prior = target.value || (moving ? '' : bookName);
        const names = STATE.allBookNames.filter(name => (!moving || name !== bookName) && (!query || name.toLowerCase().includes(query)));
        const display = names.slice(0, 80);
        if (names.includes(prior) && !display.includes(prior)) display.unshift(prior);
        target.replaceChildren(...display.map(name => new Option(name === bookName ? `${name}（本书）` : name, name)));
        if (display.includes(prior)) target.value = prior;
        status.textContent = names.length > display.length ? `显示 ${display.length} / ${names.length} 本，可继续输入缩小范围。` : names.length ? '' : '没有匹配的目标世界书。';
    };
    let timer;
    search.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(update, 120);
    });
    form.addEventListener('change', e => {
        if (e.target.name === 'transfer') update();
    });
    update();
}

export function openEntryTools(ui, mode, selectedIds, trigger) {
    const bookName = STATE.currentBookName;
    if (!bookName) return toastr.warning('请先选择一本世界书。');
    if (mode !== 'replace' && !selectedIds.size) return toastr.warning('请先选中条目。');
    const selected = new Set(selectedIds);
    const heading = mode === 'replace' ? '查找和替换' : mode === 'transfer' ? '复制或移动条目' : '批量修改条目';
    const overlay = document.createElement('div');
    overlay.className = 'wb-sort-modal-overlay';
    overlay.innerHTML = `
        <section class="wb-sort-modal wb-pro-modal" role="dialog" aria-modal="true" aria-labelledby="wb-entry-tools-heading">
            <div class="wb-sort-header"><strong id="wb-entry-tools-heading"></strong><button class="wb-btn-rect" type="button" data-close>关闭</button></div>
            <div class="wb-sort-body wb-pro-body">
                <form class="wb-pro-form" id="wb-entry-tools-form">
                    <div class="wb-pro-status" data-scope></div>
                    ${mode === 'replace' ? `
                        <div class="wb-pro-fields">
                            <label>查找<input class="wb-input-dark" name="find" required></label>
                            <label>替换为<input class="wb-input-dark" name="replace" placeholder="留空会删除匹配文字"></label>
                        </div>
                        <label>范围<select class="wb-input-dark" name="scope">
                            <option value="selected" ${selected.size ? '' : 'disabled'}>已选 ${selected.size} 条</option>
                            <option value="book" ${selected.size ? '' : 'selected'}>整本当前世界书</option>
                        </select></label>
                        <ul class="wb-pro-status" data-preview hidden></ul>
                    ` : mode === 'transfer' ? `
                        <div class="wb-pro-actions">
                            <label><input type="radio" name="transfer" value="copy" checked>复制</label>
                            <label><input type="radio" name="transfer" value="move">移动</label>
                        </div>
                        <label>查找目标世界书<input class="wb-input-dark" name="targetQuery" type="search"></label>
                        <label>目标世界书<select class="wb-input-dark" name="target" required></select></label>
                        <div class="wb-pro-status" data-target-count></div>
                    ` : `
                        <label>操作<select class="wb-input-dark" name="action">${optionMarkup(ACTIONS)}</select></label>
                        <div class="wb-pro-fields" data-position hidden>
                            <label>插入位置<select class="wb-input-dark" name="position">${optionMarkup(POSITIONS)}</select></label>
                            <label data-depth hidden>深度<input class="wb-input-dark" name="depth" type="number" min="0" max="1000" value="4"></label>
                            <label data-role hidden>消息角色<select class="wb-input-dark" name="role">${optionMarkup(ROLES)}</select></label>
                            <label data-outlet hidden>出口名称<input class="wb-input-dark" name="outlet"></label>
                        </div>
                        <div class="wb-pro-status" data-order-info hidden>在同一插入位置内调整，保留未选条目的相对顺序。</div>
                    `}
                    <output class="wb-pro-status" data-result aria-live="polite"></output>
                </form>
            </div>
            <div class="wb-sort-footer wb-pro-actions">
                ${mode === 'replace' ? '<button class="wb-btn-rect" type="button" data-preview-toggle>预览替换</button>' : ''}
                <button class="wb-btn-rect" type="submit" form="wb-entry-tools-form" data-apply>保存修改</button>
            </div>
        </section>
    `;
    const box = overlay.firstElementChild;
    const form = box.querySelector('form');
    const controls = form.elements;
    const result = box.querySelector('[data-result]');
    const apply = box.querySelector('[data-apply]');
    const close = box.querySelector('[data-close]');
    const previewToggle = box.querySelector('[data-preview-toggle]');
    let preview;
    let retryEntries;
    let busy = false;
    box.querySelector('strong').textContent = heading;
    box.querySelector('[data-scope]').textContent = mode === 'replace' ? `${bookName} · 名称、主／次关键词、正文` : `${bookName} · 已选 ${selected.size} 条`;
    const dismiss = () => {
        if (busy) return;
        overlay.remove();
        trigger?.focus();
    };
    close.onclick = dismiss;
    overlay.onclick = e => { if (e.target === overlay) dismiss(); };
    document.body.appendChild(overlay);
    box.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        dismiss();
    });

    if (mode === 'replace') {
        apply.textContent = '应用替换';
        apply.disabled = true;
        const previewList = box.querySelector('[data-preview]');
        form.oninput = () => {
            if (busy || retryEntries) return;
            preview = undefined;
            previewList.hidden = true;
            result.textContent = '';
            apply.disabled = true;
        };
        previewToggle.onclick = () => {
            if (STATE.currentBookName !== bookName) {
                result.textContent = '当前世界书已切换，请重新打开工具。';
                return;
            }
            const find = controls.namedItem('find').value;
            if (!find) return controls.namedItem('find').reportValidity();
            const scope = controls.namedItem('scope').value === 'selected' ? selected : null;
            preview = literalReplacement(STATE.entries, scope, find, controls.namedItem('replace').value);
            previewList.replaceChildren(...preview.examples.map(example => {
                const row = document.createElement('li');
                row.textContent = `${example.title} · ${example.label} · ${example.count} 处\n${example.before} → ${example.after || '（空）'}`;
                return row;
            }));
            previewList.hidden = !preview.changed;
            result.textContent = preview.changed ? `预计修改 ${preview.changed} 条、${preview.occurrences} 处。` : '没有找到需要改动的文字。';
            apply.disabled = !preview.changed;
        };
    } else if (mode === 'transfer') {
        addTargetOptions(form, bookName);
        const updateTransferLabel = () => {
            apply.textContent = controls.namedItem('transfer').value === 'move' ? '移动条目' : '复制条目';
        };
        form.addEventListener('change', updateTransferLabel);
        updateTransferLabel();
    } else {
        const updateAction = () => {
            const action = controls.namedItem('action').value;
            const position = controls.namedItem('position').value;
            box.querySelector('[data-position]').hidden = action !== 'position';
            box.querySelector('[data-depth]').hidden = position !== '4';
            box.querySelector('[data-role]').hidden = position !== '4';
            box.querySelector('[data-outlet]').hidden = position !== '7';
            controls.namedItem('outlet').required = action === 'position' && position === '7';
            box.querySelector('[data-order-info]').hidden = !ORDER_ACTIONS.has(action);
            apply.textContent = ACTIONS.find(([value]) => value === action)[1];
        };
        form.onchange = updateAction;
        updateAction();
    }

    form.onsubmit = async e => {
        e.preventDefault();
        if (busy) return;
        if (STATE.currentBookName !== bookName) {
            result.textContent = '当前世界书已切换，请重新打开工具。';
            return;
        }
        busy = true;
        apply.disabled = close.disabled = true;
        if (previewToggle) previewToggle.disabled = true;
        form.inert = true;
        box.setAttribute('aria-busy', 'true');
        const original = STATE.entries;
        const stageBatch = async next => {
            try {
                await Actions.applyEntryBatch(bookName, next);
            } catch (error) {
                if (STATE.currentBookName === bookName && STATE.entries !== original) retryEntries = STATE.entries;
                throw error;
            }
        };
        let completed = false;
        try {
            if (retryEntries) {
                if (retryEntries !== STATE.entries) throw new Error('条目列表已更新，请重新打开工具。');
                await Actions.flushPendingSave();
                toastr.success('已保存批量修改。');
            } else if (mode === 'replace') {
                if (!preview || !preview.changed || preview.entries !== STATE.entries) {
                    preview = undefined;
                    throw new Error('条目列表已更新，请重新预览替换。');
                }
                await stageBatch(preview.next);
                toastr.success(`已替换 ${preview.changed} 条、${preview.occurrences} 处文字。`);
            } else if (mode === 'transfer') {
                const target = controls.namedItem('target').value;
                const move = controls.namedItem('transfer').value === 'move';
                if (!target || (move && target === bookName)) throw new Error('请选择有效的目标世界书。');
                const uids = STATE.entries.filter(entry => selected.has(String(entry.uid))).map(entry => entry.uid);
                if (!uids.length) throw new Error('所选条目已不在当前世界书中。');
                if (move && !confirm(`将 ${uids.length} 条从「${bookName}」移动到「${target}」？`)) return;
                const count = await Actions.transferEntries(bookName, uids, target, move);
                toastr.success(`已${move ? '移动' : '复制'} ${count ?? uids.length} 条到「${target}」。`);
            } else {
                const current = STATE.entries;
                const action = controls.namedItem('action').value;
                const count = current.filter(entry => selected.has(String(entry.uid))).length;
                if (!count) throw new Error('所选条目已不在当前世界书中。');
                let next;
                if (action === 'delete') {
                    if (!confirm(`从「${bookName}」删除已选的 ${count} 条？`)) return;
                    next = current.filter(entry => !selected.has(String(entry.uid)));
                } else if (ORDER_ACTIONS.has(action)) {
                    next = orderSelection(current, selected, action);
                } else {
                    let patch;
                    if (action === 'enable' || action === 'disable') patch = { disable: action === 'disable' };
                    else if (action === 'position') {
                        const position = Number(controls.namedItem('position').value);
                        const depth = controls.namedItem('depth').valueAsNumber;
                        const outletName = controls.namedItem('outlet').value.trim();
                        if (position === 4 && !Number.isInteger(depth)) throw new Error('请输入有效的插入深度。');
                        if (position === 7 && !outletName) throw new Error('请输入出口名称。');
                        patch = {
                            position,
                            ...(position === 4 ? { depth, role: Number(controls.namedItem('role').value) } : {}),
                            ...(position === 7 ? { outletName } : {}),
                        };
                    } else {
                        patch = { constant: action === 'constant', vectorized: action === 'vectorized' };
                    }
                    const fields = Object.entries(patch);
                    next = current.map(entry => selected.has(String(entry.uid)) && fields.some(([field, value]) => entry[field] !== value) ? { ...entry, ...patch } : entry);
                }
                if (next !== current && (next.length !== current.length || next.some((entry, index) => entry !== current[index]))) {
                    await stageBatch(next);
                    toastr.success(`已处理 ${count} 个选中条目。`);
                } else {
                    result.textContent = '所选条目没有需要改动的内容。';
                    return;
                }
            }
            completed = true;
        } catch (error) {
            result.textContent = retryEntries ? `${error.message}。编辑仍保留，可重试保存。` : error.message;
        } finally {
            busy = false;
            close.disabled = false;
            form.inert = Boolean(retryEntries);
            apply.disabled = mode === 'replace' && !preview && !retryEntries;
            if (retryEntries) apply.textContent = '重试保存';
            if (previewToggle) previewToggle.disabled = Boolean(retryEntries);
            box.removeAttribute('aria-busy');
            if (completed) {
                ui.syncEntrySelection();
                dismiss();
            }
        }
    };
    (form.querySelector('input:not([type=radio]), select') ?? close).focus();
}

export function openEntryEditor(entry, trigger) {
    document.getElementById('wb-content-popup-overlay')?.remove();
    const previousFocus = trigger ?? document.activeElement;
    const overlay = document.createElement('div');
    overlay.id = 'wb-content-popup-overlay';
    overlay.className = 'wb-modal-overlay wb-entry-editor-overlay';
    const bookName = STATE.currentBookName;
    const matchSources = [
        ['matchCharacterDescription', '角色描述'], ['matchCharacterPersonality', '角色性格'],
        ['matchScenario', '情景'], ['matchPersonaDescription', '用户设定描述'],
        ['matchCharacterDepthPrompt', '角色备注'], ['matchCreatorNotes', '创作者注释'],
    ];
    overlay.innerHTML = `
        <section class="wb-content-popup wb-entry-editor" role="dialog" aria-modal="true" aria-labelledby="wb-entry-editor-title">
            <div class="wb-entry-editor-header">
                <h2 class="wb-popup-header" id="wb-entry-editor-title"></h2>
                <button type="button" class="wb-entry-editor-close" aria-label="关闭条目编辑器"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
            </div>
            <div class="wb-entry-editor-tabs" role="tablist" aria-label="条目编辑">
                <button type="button" class="wb-entry-editor-tab" id="wb-entry-editor-body-tab" role="tab" aria-selected="true" aria-controls="wb-entry-editor-body">正文</button>
                <button type="button" class="wb-entry-editor-tab" id="wb-entry-editor-settings-tab" role="tab" aria-selected="false" aria-controls="wb-entry-editor-settings" tabindex="-1">高级设置</button>
            </div>
            <div class="wb-entry-editor-scroll">
                <div class="wb-entry-editor-pane wb-entry-editor-body" id="wb-entry-editor-body" role="tabpanel" aria-labelledby="wb-entry-editor-body-tab">
                    <label class="wb-entry-editor-field"><span>主要关键词 <small>每行一个</small></span>
                        <textarea rows="3" name="key" class="wb-popup-input-keys"></textarea>
                    </label>
                    <label class="wb-entry-editor-field"><span>条目正文</span>
                        <textarea rows="10" name="content" class="wb-popup-textarea wb-entry-editor-text"></textarea>
                    </label>
                </div>
                <div class="wb-entry-editor-pane" id="wb-entry-editor-settings" role="tabpanel" aria-labelledby="wb-entry-editor-settings-tab" hidden>
                    <fieldset class="wb-entry-editor-group">
                        <legend>触发规则</legend>
                        <div class="wb-entry-editor-grid">
                            <label class="wb-entry-editor-field">触发策略<select name="strategy" class="wb-input-dark"><option value="constant">蓝灯</option><option value="selective">绿灯</option><option value="vectorized">向量化</option></select></label>
                            <label class="wb-entry-editor-field">扫描深度<input type="number" name="scanDepth" min="0" max="1000" step="1" class="wb-input-dark" placeholder="沿用全局设置"></label>
                            <label class="wb-entry-editor-field">次要关键词<textarea name="keysecondary" class="wb-input-dark" rows="3" placeholder="每行一个"></textarea></label>
                            <label class="wb-entry-editor-field">次要关键词逻辑<select name="selectiveLogic" class="wb-input-dark"><option value="0">至少匹配一个</option><option value="3">全部匹配</option><option value="1">不能全部匹配</option><option value="2">全部不匹配</option></select></label>
                            <label class="wb-entry-editor-check"><input type="checkbox" name="selective"> 启用次要关键词</label>
                            <label class="wb-entry-editor-check"><input type="checkbox" name="useProbability"> 按概率激活</label>
                            <label class="wb-entry-editor-field">激活概率 (%)<input type="number" name="probability" min="0" max="100" step="any" class="wb-input-dark"></label>
                        </div>
                    </fieldset>
                    <fieldset class="wb-entry-editor-group">
                        <legend>插入设置</legend>
                        <div class="wb-entry-editor-grid">
                            <label class="wb-entry-editor-field">@D 消息角色<select name="role" class="wb-input-dark">${optionMarkup(ROLES)}</select></label>
                            <label class="wb-entry-editor-field">Outlet 出口名称<input name="outletName" class="wb-input-dark"></label>
                        </div>
                    </fieldset>
                    <fieldset class="wb-entry-editor-group">
                        <legend>递归与时效</legend>
                        <div class="wb-entry-editor-grid">
                            <label class="wb-entry-editor-check"><input type="checkbox" name="excludeRecursion"> 不被递归激活</label>
                            <label class="wb-entry-editor-check"><input type="checkbox" name="preventRecursion"> 不触发其他条目</label>
                            <label class="wb-entry-editor-field">递归延迟层级<input type="number" name="delayUntilRecursion" min="0" step="1" class="wb-input-dark" placeholder="留空为关闭"></label>
                            <label class="wb-entry-editor-field">黏性消息数<input type="number" name="sticky" min="0" step="1" class="wb-input-dark" placeholder="留空为关闭"></label>
                            <label class="wb-entry-editor-field">冷却消息数<input type="number" name="cooldown" min="0" step="1" class="wb-input-dark" placeholder="留空为关闭"></label>
                            <label class="wb-entry-editor-field">延迟消息数<input type="number" name="delay" min="0" step="1" class="wb-input-dark" placeholder="留空为关闭"></label>
                        </div>
                    </fieldset>
                    <fieldset class="wb-entry-editor-group">
                        <legend>额外匹配来源</legend>
                        <div class="wb-entry-editor-grid">
                            ${matchSources.map(([name, label]) => `<label class="wb-entry-editor-check"><input type="checkbox" name="${name}"> ${label}</label>`).join('')}
                        </div>
                    </fieldset>
                </div>
            </div>
            <div class="wb-popup-footer wb-entry-editor-footer">
                <button type="button" class="btn-cancel wb-entry-editor-cancel">取消</button>
                <button type="button" class="btn-save wb-entry-editor-save">保存</button>
            </div>
        </section>
    `;
    const popup = overlay.firstElementChild;
    popup.querySelector('#wb-entry-editor-title').textContent = entry.comment || '未命名条目';
    const tabs = [...popup.querySelectorAll('[role="tab"]')];
    const panes = [...popup.querySelectorAll('[role="tabpanel"]')];
    const scroll = popup.querySelector('.wb-entry-editor-scroll');
    const scrollPositions = [0, 0];
    let activeTab = 0;
    const showTab = index => {
        if (index === activeTab) return;
        scrollPositions[activeTab] = scroll.scrollTop;
        activeTab = index;
        tabs.forEach((tab, i) => {
            const selected = i === index;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            panes[i].hidden = !selected;
        });
        scroll.scrollTop = scrollPositions[index];
    };
    tabs.forEach((tab, index) => {
        tab.onclick = () => {
            showTab(index);
            tab.focus();
        };
        tab.onkeydown = e => {
            const next = { ArrowLeft: 1 - index, ArrowRight: 1 - index, Home: 0, End: 1 }[e.key];
            if (next === undefined) return;
            e.preventDefault();
            showTab(next);
            tabs[next].focus();
        };
    });
    const defaults = { selectiveLogic: 0, role: 0, probability: 100, selective: true, useProbability: true };
    const dirty = new Set();
    for (const field of popup.querySelectorAll('[name]')) {
        const name = field.name;
        const value = entry[name] ?? defaults[name];
        if (name === 'strategy') field.value = entry.constant ? 'constant' : entry.vectorized ? 'vectorized' : 'selective';
        else if (name === 'key' || name === 'keysecondary') field.value = Array.isArray(value) ? value.join('\n') : '';
        else if (name === 'delayUntilRecursion') field.value = value === true ? 1 : value || '';
        else if (field.type === 'checkbox') field.checked = Boolean(value);
        else field.value = value ?? '';
        field.addEventListener('input', () => dirty.add(field));
        field.addEventListener('change', () => dirty.add(field));
    }
    const remove = overlay.remove.bind(overlay);
    let saving = false;
    overlay.remove = () => {
        if (saving) return;
        remove();
        if (previousFocus?.isConnected) previousFocus.focus();
    };
    const close = () => overlay.remove();
    popup.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
        } else if (e.key === 'Tab') {
            const focusable = [...popup.querySelectorAll('button, input, select, textarea')]
                .filter(field => !field.disabled && field.tabIndex >= 0 && !field.closest('[hidden], [inert]'));
            const boundary = e.shiftKey ? focusable[0] : focusable.at(-1);
            if (document.activeElement === boundary) {
                e.preventDefault();
                (e.shiftKey ? focusable.at(-1) : focusable[0]).focus();
            }
        }
    });
    popup.querySelector('.wb-entry-editor-close').onclick = close;
    popup.querySelector('.btn-cancel').onclick = close;
    const saveButton = popup.querySelector('.btn-save');
    saveButton.onclick = async () => {
        if (saving) return;
        if (STATE.currentBookName !== bookName || !STATE.entries.includes(entry)) {
            toastr.warning('该条目已更新，请重新打开编辑。');
            return;
        }
        const patch = {};
        for (const field of dirty) {
            const name = field.name;
            if (!field.validity.valid) {
                showTab(panes.indexOf(field.closest('[role="tabpanel"]')));
                field.reportValidity();
                return;
            }
            if (name === 'strategy') {
                patch.constant = field.value === 'constant';
                patch.vectorized = field.value === 'vectorized';
            } else if (name === 'key' || name === 'keysecondary') {
                patch[name] = field.value.split(/\r?\n/).map(key => key.trim()).filter(Boolean);
            } else if (name === 'delayUntilRecursion') {
                patch[name] = field.value ? field.valueAsNumber : false;
            } else if (field.type === 'number') {
                patch[name] = field.value ? field.valueAsNumber : name === 'probability' ? 100 : null;
            } else if (field.type === 'checkbox') {
                patch[name] = field.checked;
            } else if (field.tagName === 'SELECT') {
                patch[name] = Number(field.value);
            } else {
                patch[name] = field.value;
            }
        }
        if (!Object.keys(patch).length) {
            close();
            return;
        }
        saving = true;
        saveButton.disabled = true;
        saveButton.textContent = '保存中…';
        panes.forEach(pane => { pane.inert = true; });
        popup.setAttribute('aria-busy', 'true');
        let saved = false;
        try {
            await Actions.saveEntryFields(bookName, entry, patch);
            saved = true;
        } catch (error) {
            toastr.error(`保存条目失败。${error.message}`);
        } finally {
            saving = false;
            saveButton.disabled = false;
            saveButton.textContent = '保存';
            panes.forEach(pane => { pane.inert = false; });
            popup.removeAttribute('aria-busy');
        }
        if (saved) {
            close();
        } else {
            saveButton.focus();
        }
    };
    overlay.onclick = e => { if (e.target === overlay) close(); };
    document.body.appendChild(overlay);
    tabs[0].focus();
}
