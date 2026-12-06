// ui.js

import { getContext } from '../../../extensions.js';
import { CONFIG, RELEASE_NOTES, STATE, THEME_KEY, WI_POSITION_MAP, WI_POSITION_MAP_REV } from './state.js';
import { API } from './api.js';
import { Actions } from './actions.js';
import { logger } from './logger.js';
import { openEntryEditor, openEntryTools } from './editor-tools.js';
import { openRoleTools } from './role-tools.js';
import { openLibraryTools } from './library-tools.js';
import { confirmAction, fitDialogViewport, showNotice } from './dialogs.js';

export const UI = {
    // 防抖辅助函数
    debounce: function(fn, delay) {
        let timer;
        return (...args) => {
            clearTimeout(timer);
            timer = setTimeout(() => fn.apply(this, args), delay);
        };
    },

    updateGlider(tabName) {
        const glider = document.querySelector('.wb-tab-glider');
        const targetTab = document.querySelector(`.wb-tab[data-tab="${tabName}"]`);
        document.querySelectorAll('.wb-tabs .wb-tab').forEach(tab => {
            tab.setAttribute('aria-pressed', String(tab === targetTab));
        });
        if (glider && targetTab) {
            const width = targetTab.offsetWidth;
            const left = targetTab.offsetLeft;
            glider.style.width = `${width}px`;
            glider.style.transform = `translateX(${left}px)`;
        }
    },

    updateManageGlider(tabName) {
        const glider = document.querySelector('.wb-m-tab-glider');
        const targetTab = document.querySelector(`.wb-m-tab[data-tab="${tabName}"]`);
        if (glider && targetTab) {
            const width = targetTab.offsetWidth;
            const left = targetTab.offsetLeft;
            glider.style.width = `${width}px`;
            glider.style.transform = `translateX(${left}px)`;
        }
    },
    
    setupModalPositioning(el) {
        el?.classList.add('wb-responsive-dialog');
    },

    async open() {
        if (document.getElementById(CONFIG.id)) return;

        const panel = document.createElement('div');
        panel.id = CONFIG.id;
        panel.innerHTML = `
            <div class="wb-header-bar">
                <nav class="wb-tabs" aria-label="世界书管理视图">
                    <div class="wb-tab-glider" aria-hidden="true"></div>
                    <button class="wb-tab active" type="button" data-tab="editor" aria-label="编辑世界书" aria-controls="wb-view-editor" aria-pressed="true"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i><span class="wb-tab-label-full">编辑世界书</span><span class="wb-tab-label-short" aria-hidden="true">编辑</span></button>
                    <button class="wb-tab" type="button" data-tab="binding" aria-label="绑定世界书" aria-controls="wb-view-binding" aria-pressed="false"><i class="fa-solid fa-link" aria-hidden="true"></i><span class="wb-tab-label-full">绑定世界书</span><span class="wb-tab-label-short" aria-hidden="true">绑定</span></button>
                    <button class="wb-tab" type="button" data-tab="manage" aria-label="管理世界书" aria-controls="wb-view-manage" aria-pressed="false"><i class="fa-solid fa-list-check" aria-hidden="true"></i><span class="wb-tab-label-full">管理世界书</span><span class="wb-tab-label-short" aria-hidden="true">管理</span></button>
                </nav>
                <button id="wb-close" class="wb-header-close" type="button" title="关闭" aria-label="关闭世界书管理器"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
            </div>

            <div class="wb-content">
                <div id="wb-loading-layer" style="position:absolute;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:100;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(2px);">
                    <div style="font-size:2em;color:#fff"><i class="fa-solid fa-circle-notch fa-spin"></i></div>
                </div>
                
                <!-- 视图 1: 编辑器 -->
                <div id="wb-view-editor" class="wb-view-section">
                    <div class="wb-book-bar">
                        <select id="wb-book-selector" style="flex:1;"><option>加载中...</option></select>
                        <div class="wb-menu-wrapper">
                            <button class="wb-btn-circle" title="分析与统计" id="btn-wb-analysis"><i class="fa-solid fa-coins"></i></button>
                            <div class="wb-menu-dropdown" id="wb-analysis-menu">
                                <div class="wb-menu-item" data-type="stats"><i class="fa-solid fa-chart-pie"></i> 世界书统计与分析</div>
                                <div class="wb-menu-item" data-type="context"><i class="fa-solid fa-align-left"></i> 世界书实际上下文</div>
                                <div class="wb-menu-item" data-type="export_txt"><i class="fa-solid fa-file-lines"></i> 导出世界书为TXT</div>
                            </div>
                        </div>
                        <div class="wb-menu-wrapper">
                            <button class="wb-btn-circle" title="更多操作" id="btn-wb-menu-trigger"><i class="fa-solid fa-magic-wand-sparkles interactable"></i></button>
                            <div class="wb-menu-dropdown" id="wb-main-menu">
                                <div class="wb-menu-item" data-action="import"><i class="fa-solid fa-file-import"></i> 导入世界书</div>
                                <div class="wb-menu-item" data-action="export"><i class="fa-solid fa-file-export"></i> 导出世界书</div>
                                <div class="wb-menu-item" data-action="create"><i class="fa-solid fa-plus"></i> 新建世界书</div>
                                <div class="wb-menu-item" data-action="rename"><i class="fa-solid fa-pen"></i> 重命名世界书</div>
                                <div class="wb-menu-item" data-action="replace"><i class="fa-solid fa-magnifying-glass"></i> 查找和替换</div>
                                <div class="wb-menu-item danger" data-action="delete"><i class="fa-solid fa-trash"></i> 删除世界书</div>
                                <div class="wb-menu-item" data-action="release-notes"><i class="fa-solid fa-circle-info"></i> 版本更新说明</div>
                            </div>
                        </div>
                        <div class="wb-menu-wrapper">
                            <button class="wb-btn-circle" title="切换主题" id="btn-wb-menu-theme"><i id="btn-wb-menu-theme-toggle" class="fa-solid fa-moon interactable"></i></button>
                        </div>
                        <input type="file" id="wb-import-file" accept=".json,.wb" style="display:none">
                    </div>
                    <div class="wb-stat-line">
                        <div class="wb-stat-group">
                            <div id="wb-warning-stat" class="wb-warning-badge hidden" title="点击查看问题条目"><i class="fa-solid fa-circle-exclamation"></i> <span id="wb-warning-count">0</span></div>
                            <div id="wb-exclude-recursion-stat" class="wb-exclude-recursion-badge hidden" title="点击查看未设不可递归的条目"><i class="fa-solid fa-triangle-exclamation"></i> <span id="wb-exclude-recursion-count">0</span></div>
                            <div class="wb-stat-item" id="wb-display-count">0 条目</div>
                        </div>
                    </div>
                    <div class="wb-tool-bar">
                        <input class="wb-input-dark" id="wb-search-entry" style="flex:1; width:100%; border-radius:15px; padding-left:15px;" placeholder="搜索条目...">
                        <button class="wb-btn-circle interactable" id="btn-group-sort" title="分组排序管理"><i class="fa-solid fa-arrow-down-9-1"></i></button>
                        <button class="wb-btn-circle" id="btn-sort-priority" title="列表按优先级重排"><i class="fa-solid fa-filter"></i></button>
                        <button class="wb-btn-circle" id="btn-add-entry" title="新建条目"><i class="fa-solid fa-plus"></i></button>
                        <button class="wb-btn-circle" id="wb-toggle-entry-selection" type="button" title="多选条目" aria-label="多选条目" aria-controls="wb-entry-selection" aria-pressed="false"><i class="fa-solid fa-list-check" aria-hidden="true"></i></button>
                    </div>
                    <div class="wb-entry-selection" id="wb-entry-selection" role="group" aria-label="条目多选工具" hidden>
                        <div class="wb-entry-selection-summary">
                            <output aria-live="polite" id="wb-entry-selection-count">已选 0 条</output>
                            <div class="wb-entry-selection-scope">
                                <button class="wb-entry-selection-button" type="button" data-entry-tool="all" aria-label="全选筛选结果"><span class="wb-entry-selection-full">全选筛选结果</span><span class="wb-entry-selection-short" aria-hidden="true">全选</span></button>
                                <button class="wb-entry-selection-button" type="button" data-entry-tool="clear" aria-label="清空选择"><span class="wb-entry-selection-full">清空选择</span><span class="wb-entry-selection-short" aria-hidden="true">清空</span></button>
                            </div>
                        </div>
                        <div class="wb-entry-selection-actions">
                            <button class="wb-entry-selection-button wb-entry-selection-primary" type="button" data-entry-tool="change">批量修改</button>
                            <button class="wb-entry-selection-button" type="button" data-entry-tool="transfer">复制／移动</button>
                            <button class="wb-entry-selection-button" type="button" data-entry-tool="replace" aria-label="查找和替换"><span class="wb-entry-selection-full">查找和替换</span><span class="wb-entry-selection-short" aria-hidden="true">替换</span></button>
                            <button class="wb-entry-selection-button wb-entry-selection-undo" type="button" data-entry-tool="undo" title="撤销批量修改" aria-label="撤销批量修改"><i class="fa-solid fa-arrow-rotate-left" aria-hidden="true"></i><span class="wb-entry-selection-full">撤销批量修改</span></button>
                        </div>
                    </div>
                    <div class="wb-list" id="wb-entry-list"></div>
                </div>

                <!-- 视图 2: 绑定管理 -->
                <div id="wb-view-binding" class="wb-view-section wb-hidden">
                    <div class="wb-tool-bar"><button class="wb-btn-rect" type="button" id="wb-pro-roles">多角色绑定</button></div>
                    <div class="wb-bind-grid">
                        <div class="wb-bind-card"><div class="wb-bind-title"><span><i class="fa-solid fa-globe"></i> 全局世界书</span></div><div class="wb-scroll-list" id="wb-bind-global-list"></div></div>
                        <div class="wb-bind-card"><div class="wb-bind-title"><span><i class="fa-solid fa-user-tag"></i> 角色世界书</span></div><div class="wb-bind-label"> 主要世界书</div><div id="wb-bind-char-primary" style="position:relative"></div><div class="wb-bind-label">附加世界书</div><div class="wb-scroll-list" id="wb-bind-char-list"></div></div>
                        <div class="wb-bind-card"><div class="wb-bind-title"><span><i class="fa-solid fa-comments"></i> 聊天世界书</span></div><div id="wb-bind-chat" style="position:relative"></div></div>
                    </div>
                    <div id="wb-footer-info" class="wb-footer-info"></div>
                </div>

                <!-- 视图 3: 管理 -->
                <div id="wb-view-manage" class="wb-view-section wb-hidden">
                    <div class="wb-manage-container">
                        <div class="wb-tool-bar" style="flex-wrap: nowrap; gap: 10px; align-items: center; justify-content: flex-start;">
                            <input class="wb-input-dark" id="wb-manage-search" style="flex:1; min-width:100px; border-radius:15px;padding-left:15px" placeholder="🔍 搜索世界书...">
                            <button class="wb-btn-rect" type="button" id="wb-pro-library">整理书库</button>
                            <div class="wb-manage-tabs" id="wb-manage-mode-tabs">
                                <div class="wb-m-tab-glider"></div>
                                <div class="wb-m-tab ${STATE.manageTab === 'worldbook' ? 'active' : ''}" data-tab="worldbook">世界书</div>
                                <div class="wb-m-tab ${STATE.manageTab === 'custom' ? 'active' : ''}" data-tab="custom">自定义</div>
                            </div>
                        </div>
                        <div class="wb-manage-content" id="wb-manage-content"></div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(panel);

        const $ = (sel) => panel.querySelector(sel);
        const $$ = (sel) => panel.querySelectorAll(sel);
        const panelEvents = new AbortController();
        let closing = false;
        const closePanel = async () => {
            if (closing) return;
            closing = true;
            try {
                await Actions.flushPendingSave();
            } catch (error) {
                toastr.error(`保存世界书失败。${error.message}。可再次关闭以重试。`);
                return;
            } finally {
                closing = false;
            }
            Actions.clearPendingTokenCounts();
            this._closeBindingDropdown?.();
            document.getElementById('wb-active-dropdown')?.remove();
            panelEvents.abort();
            panel.remove();
        };

        // ESC 快捷键：优先关闭子弹窗，如果没有子弹窗则关闭主面板
        const escHandler = (e) => {
            if (e.key === 'Escape') {
                if (document.querySelector('.wb-action-dialog[open]')) return;
                if (document.querySelector('.wb-pro-modal[aria-busy="true"]')) return;
                const tagMenu = document.querySelector('#wb-gr-tag-menu-overlay, #wb-ms-tag-menu-overlay');
                if (tagMenu) {
                    tagMenu.remove();
                    return;
                }
                // 检查是否有子弹窗（模态框、弹窗、下拉菜单等）
                const subOverlays = document.querySelectorAll('.wb-modal-overlay:not(.wb-main-panel-overlay), .wb-sort-modal-overlay, #wb-active-dropdown');
                const openDropdowns = panel.querySelectorAll('.wb-menu-dropdown.show, .wb-ms-dropdown.show');

                if (subOverlays.length > 0 || openDropdowns.length > 0) {
                    const topOverlay = subOverlays[subOverlays.length - 1];
                    if (topOverlay) topOverlay.remove();
                    else {
                        this._closeBindingDropdown?.();
                        openDropdowns.forEach(el => el.classList.remove('show'));
                    }
                } else {
                    // 没有子弹窗，关闭主面板
                    closePanel();
                }
            }
        };
        document.addEventListener('keydown', escHandler, { signal: panelEvents.signal });

        $('#wb-close').onclick = closePanel;
        $$('.wb-tab').forEach(el => el.onclick = () => Actions.switchView(el.dataset.tab));
        $('#wb-book-selector').addEventListener('change', (e) => Actions.loadBook(e.target.value));
        $('#wb-search-entry').oninput = this.debounce((e) => this.renderList(e.target.value), 250);
        $('#btn-add-entry').onclick = () => Actions.addNewEntry();
        $('#btn-group-sort').onclick = () => this.openSortingModal();
        $('#btn-sort-priority').onclick = () => Actions.sortByPriority();
        $('#btn-wb-menu-theme').onclick = () => Actions.switchTheme();
        $('#wb-pro-roles').onclick = () => openRoleTools(this);
        $('#wb-pro-library').onclick = () => openLibraryTools(this);
        this._entrySelection = { book: STATE.currentBookName, active: false, uids: new Set() };
        $('#wb-toggle-entry-selection').onclick = () => {
            const selection = this._entrySelection;
            selection.active = !selection.active;
            if (!selection.active) selection.uids.clear();
            this.syncEntrySelection();
            this._virtual.needsCalibrate = true;
            this._scheduleVirtualRender(true);
        };
        $('#wb-entry-selection').onclick = async e => {
            const button = e.target.closest('[data-entry-tool]');
            if (!button) return;
            const mode = button.dataset.entryTool;
            const selection = this._entrySelection;
            if (mode === 'all') {
                this.renderList($('#wb-search-entry').value, { keepScroll: true });
                const indices = this._virtual.indices;
                selection.uids = new Set((indices ? indices.map(i => STATE.entries[i]) : STATE.entries).map(entry => String(entry.uid)));
            } else if (mode === 'clear') {
                selection.uids.clear();
            } else if (mode === 'undo') {
                button.disabled = true;
                try {
                    if (await Actions.undoEntryBatch(STATE.currentBookName) !== false) toastr.success('已撤销上次批量修改。');
                } catch (error) {
                    toastr.error(error.message);
                } finally {
                    this.syncEntryUndo();
                }
            } else {
                openEntryTools(this, mode, selection.uids, button);
            }
            this.syncEntrySelection();
        };

        const savedTheme = localStorage.getItem(THEME_KEY) || 'light';
        Actions.applyTheme(savedTheme);

        const analysisBtn = $('#btn-wb-analysis');
        const analysisMenu = $('#wb-analysis-menu');
        analysisBtn.onclick = (e) => {
            e.stopPropagation();
            const isShow = analysisMenu.classList.contains('show');
            document.querySelectorAll('.wb-menu-dropdown.show').forEach(el => el.classList.remove('show'));
            if (!isShow) analysisMenu.classList.add('show');
        };
        analysisMenu.querySelectorAll('.wb-menu-item').forEach(item => {
            item.onclick = (e) => {
                e.stopPropagation();
                analysisMenu.classList.remove('show');
                const type = item.dataset.type;
                if (type === 'stats') this.openAnalysisModal();
                else if (type === 'context') this.openContextPreviewModal();
                else if (type === 'export_txt') Actions.actionExportTxt();
            };
        });

        const menuTrigger = $('#btn-wb-menu-trigger');
        const menuDropdown = $('#wb-main-menu');
        menuTrigger.onclick = (e) => {
            e.stopPropagation();
            const isShow = menuDropdown.classList.contains('show');
            document.querySelectorAll('.wb-menu-dropdown, .wb-gr-dropdown').forEach(el => el.classList.remove('show'));
            if (!isShow) menuDropdown.classList.add('show');
        };
        menuDropdown.querySelectorAll('.wb-menu-item').forEach(item => {
            item.onclick = async (e) => {
                e.stopPropagation();
                menuDropdown.classList.remove('show');
                const action = item.dataset.action;
                if (action === 'import') Actions.actionImport();
                else if (action === 'export') Actions.actionExport();
                else if (action === 'create') Actions.actionCreateNew();
                else if (action === 'rename') Actions.actionRename();
                else if (action === 'delete') Actions.actionDelete();
                else if (action === 'release-notes') this.openReleaseNotes();
                else if (action === 'replace') openEntryTools(this, 'replace', this._entrySelection.uids, menuTrigger);
            };
        });

        document.addEventListener('click', (e) => {
            if (menuDropdown.classList.contains('show') && !menuTrigger.contains(e.target) && !menuDropdown.contains(e.target)) menuDropdown.classList.remove('show');
            if (analysisMenu.classList.contains('show') && !analysisBtn.contains(e.target) && !analysisMenu.contains(e.target)) analysisMenu.classList.remove('show');
        }, { signal: panelEvents.signal });

        const fileInput = $('#wb-import-file');
        fileInput.onchange = (e) => {
            if (e.target.files.length > 0) {
                Actions.actionHandleImport(e.target.files[0]);
                fileInput.value = '';
            }
        };

        $('#wb-entry-list').addEventListener('wb-reorder', (e) => Actions.reorderEntry(e.detail.from, e.detail.to));
        $('#wb-manage-search').oninput = this.debounce((e) => this.renderManageView(e.target.value), 250);

        // 动态添加自定义分组管理按钮
        (() => {
            const searchInput = $('#wb-manage-search');
            const tabs = $('#wb-manage-mode-tabs');
            if (searchInput && tabs) {
                const btn = document.createElement('button');
                btn.id = 'btn-custom-group-add';
                btn.className = 'wb-btn-rect';
                btn.style.display = 'none';
                btn.style.padding = '6px 15px';
                btn.style.fontSize = '0.9em';
                btn.innerHTML = '<i class="fa-solid fa-tags"></i> 管理标签';
                searchInput.insertAdjacentElement('afterend', btn);
            }
        })();

        $('#btn-custom-group-add').onclick = () => this.openCustomGroupModal();

        $$('#wb-manage-mode-tabs .wb-m-tab').forEach(tab => {
            tab.onclick = () => {
                if (STATE.manageTab === tab.dataset.tab) return;
                $$('#wb-manage-mode-tabs .wb-m-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                STATE.manageTab = tab.dataset.tab;
                const manageBtn = document.getElementById('btn-custom-group-add');
                if (manageBtn) {
                    manageBtn.style.display = tab.dataset.tab === 'custom' ? 'inline-block' : 'none';
                }
                this.updateManageGlider(tab.dataset.tab);
                this.renderManageView($('#wb-manage-search').value);
            };
        });

        const activeTab = $('#wb-manage-mode-tabs .wb-m-tab.active');
        if (activeTab) {
            const manageBtn = document.getElementById('btn-custom-group-add');
            if (manageBtn) {
                manageBtn.style.display = activeTab.dataset.tab === 'custom' ? 'inline-block' : 'none';
            }
        }

        const loader = document.getElementById('wb-loading-layer');

        try {
            await Actions.refreshAllContext();
            STATE.isManageDirty = true;

            const charPrimary = STATE.bindings.char.primary;
            const chatBook = STATE.bindings.chat;
            let targetBook = null;

            if (charPrimary && STATE.allBookNames.includes(charPrimary)) targetBook = charPrimary;
            else if (chatBook && STATE.allBookNames.includes(chatBook)) targetBook = chatBook;
            else if (STATE.allBookNames.length > 0) targetBook = STATE.allBookNames[0];

            this.renderBookSelector();
            this.updateHeaderInfo();

            if (targetBook) await Actions.loadBook(targetBook);
            else this.renderList();

        } catch (e) {
            logger.error("Panel Init Error:", e);
            toastr.error("初始化面板数据失败");
        } finally {
            if (loader) loader.style.display = 'none';
        }

        this.updateGlider('editor');
        this.updateManageGlider(STATE.manageTab);
        setTimeout(() => {
            const glider = panel.querySelector('.wb-tab-glider');
            if (glider) glider.classList.add('wb-glider-animating');
        }, 50);

        Actions.switchView('editor');
        this.initEntryListDelegation();

        // 首次打开显示ESC键提示弹窗（延迟显示，确保主面板完全加载）
        // 移动设备检测：如果是移动设备则跳过首次打开弹窗
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth <= 768;
        const firstOpenKey = '[SiilyTavern]世界书管理器-首次打开';
        if (!localStorage.getItem(firstOpenKey)) {
            if (isMobile) {
                // 移动设备直接标记为已打开，不显示弹窗
                localStorage.setItem(firstOpenKey, 'true');
            } else {
                setTimeout(() => {
                    this.showFirstOpenHintModal();
                    localStorage.setItem(firstOpenKey, 'true');
                }, 50);
            }
        }
    },

    openReleaseNotes() {
        const overlay = document.createElement('div');
        overlay.className = 'wb-sort-modal-overlay';
        overlay.innerHTML = `
            <div class="wb-sort-modal" role="dialog" aria-modal="true" aria-labelledby="wb-release-notes-title">
                <div class="wb-sort-header">
                    <span id="wb-release-notes-title">版本更新说明</span>
                    <button class="wb-btn-black" type="button">关闭</button>
                </div>
                <div class="wb-sort-body"></div>
            </div>`;
        const body = overlay.querySelector('.wb-sort-body');
        for (const { version, changes } of RELEASE_NOTES.slice(0, 2)) {
            const heading = document.createElement('h3');
            heading.textContent = version;
            const list = document.createElement('ul');
            for (const change of changes) {
                const item = document.createElement('li');
                item.textContent = change;
                list.appendChild(item);
            }
            body.append(heading, list);
        }
        const closeButton = overlay.querySelector('button');
        closeButton.onclick = () => overlay.remove();
        overlay.onclick = (event) => { if (event.target === overlay) overlay.remove(); };
        document.body.appendChild(overlay);
        closeButton.focus();
    },

    showFirstOpenHintModal() {
        return showNotice('操作提示', '在电脑上，按 Esc 可返回上一层或关闭当前弹窗。');
    },

    attachTagFilter(container, prefix, applyFilters) {
        const controls = document.createElement('div');
        controls.className = 'wb-tag-filter-controls';
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = `wb-tag-filter-trigger wb-${prefix}-tag-filter`;
        trigger.title = '按标签筛选';
        trigger.setAttribute('aria-expanded', 'false');
        trigger.setAttribute('aria-label', '按标签筛选');
        trigger.innerHTML = '<i class="fa-solid fa-tag" aria-hidden="true"></i>';
        const caption = document.createElement('span');
        caption.className = 'wb-tag-filter-caption';
        caption.hidden = true;
        trigger.appendChild(caption);
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'wb-tag-filter-clear';
        clear.setAttribute('aria-label', '清除标签筛选');
        clear.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
        clear.hidden = true;
        const menuId = `wb-${prefix}-tag-menu-overlay`;
        trigger.setAttribute('aria-controls', menuId);
        controls.append(trigger, clear);
        container.appendChild(controls);

        let activeTag = null;
        const selectTag = tag => {
            activeTag = tag;
            caption.textContent = tag ?? '';
            caption.hidden = clear.hidden = tag === null;
            trigger.toggleAttribute('data-filtered', tag !== null);
            trigger.setAttribute('aria-label', tag === null ? '按标签筛选' : `按标签筛选，当前为「${tag}」`);
            applyFilters();
        };
        clear.onclick = e => {
            e.stopPropagation();
            document.getElementById(menuId)?.remove(false);
            selectTag(null);
            trigger.focus({ preventScroll: true });
        };
        trigger.onclick = e => {
            e.stopPropagation();
            const hintKey = '[SillyTavern]世界书管理器-标签筛选提示';
            if (!localStorage.getItem(hintKey)) {
                localStorage.setItem(hintKey, 'true');
                this.showTagFilterHintModal();
                return;
            }

            const existing = document.querySelector('.wb-tag-menu');
            if (existing) {
                const same = trigger.getAttribute('aria-expanded') === 'true';
                existing.remove(same);
                if (same) return;
            }
            const menu = document.createElement('div');
            menu.id = menuId;
            menu.className = `wb-tag-menu wb-${prefix}-tag-menu-overlay`;
            menu.setAttribute('role', 'group');
            menu.setAttribute('aria-label', '世界书标签');
            const tags = [...new Set(Object.values(STATE.metadata || {}).flatMap(item => item.tags || []))].sort();
            const buttons = [null, ...tags].map(tag => {
                const option = document.createElement('button');
                option.type = 'button';
                option.className = `wb-tag-menu-option wb-${prefix}-tag-option`;
                option.textContent = tag ?? '全部标签';
                option.setAttribute('aria-pressed', String(tag === activeTag));
                option.onclick = () => {
                    selectTag(tag);
                    menu.remove();
                };
                return option;
            });
            menu.append(...buttons);
            menu.onclick = event => event.stopPropagation();
            document.body.appendChild(menu);
            trigger.setAttribute('aria-expanded', 'true');

            const events = new AbortController();
            const remove = menu.remove.bind(menu);
            menu.remove = (restoreFocus = true) => {
                events.abort();
                trigger.setAttribute('aria-expanded', 'false');
                remove();
                if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
            };
            const viewport = window.visualViewport;
            const position = event => {
                if (event?.target instanceof Node && menu.contains(event.target)) return;
                const { top, right, bottom, width } = trigger.getBoundingClientRect();
                const viewportTop = viewport?.offsetTop ?? 0;
                const viewportLeft = viewport?.offsetLeft ?? 0;
                const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
                const viewportRight = viewportLeft + (viewport?.width ?? window.innerWidth);
                if (!width || bottom < viewportTop || top > viewportBottom) {
                    menu.remove(false);
                    return;
                }
                menu.style.maxWidth = `${Math.max(0, viewportRight - viewportLeft - 16)}px`;
                const below = Math.max(0, viewportBottom - bottom - 12);
                const above = Math.max(0, top - viewportTop - 12);
                const openAbove = below < Math.min(menu.scrollHeight, 280) && above > below;
                menu.style.maxHeight = `${Math.min(openAbove ? above : below, 280)}px`;
                menu.style.top = `${openAbove ? top - menu.offsetHeight - 4 : bottom + 4}px`;
                menu.style.left = `${Math.min(viewportRight - menu.offsetWidth - 8, Math.max(viewportLeft + 8, right - menu.offsetWidth))}px`;
            };
            const dismissOutside = event => {
                if (!menu.contains(event.target) && !controls.contains(event.target)) menu.remove(false);
            };
            const { signal } = events;
            document.addEventListener('pointerdown', dismissOutside, { capture: true, signal });
            document.addEventListener('focusin', dismissOutside, { signal });
            window.addEventListener('scroll', position, { capture: true, passive: true, signal });
            window.addEventListener('resize', position, { passive: true, signal });
            viewport?.addEventListener('resize', position, { passive: true, signal });
            viewport?.addEventListener('scroll', position, { passive: true, signal });
            menu.onkeydown = event => {
                const { key } = event;
                if (key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    menu.remove();
                } else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) {
                    event.preventDefault();
                    const index = buttons.indexOf(document.activeElement);
                    const next = key === 'Home' ? 0 : key === 'End' ? buttons.length - 1
                        : (index + (key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
                    buttons[next].focus();
                }
            };
            position();
            if (menu.isConnected) (buttons.find(button => button.getAttribute('aria-pressed') === 'true') ?? buttons[0]).focus();
        };
        return bookName => activeTag === null || Boolean(STATE.metadata?.[bookName]?.tags?.includes(activeTag));
    },

    showTagFilterHintModal() {
        return showNotice('标签筛选提示', '在「管理 → 自定义 → 管理标签」给世界书添加标签，就可以按标签筛选。');
    },

    renderBookSelector() {
        const selector = document.getElementById('wb-book-selector');
        if (!selector) return;
        const { char, global, chat } = STATE.bindings;
        const allNames = STATE.allBookNames;
        const charBooks = new Set([char.primary, ...char.additional].filter(Boolean));
        const globalBooks = new Set(global);
        const chatBook = chat;

        let html = '';
        if (char.primary) html += `<optgroup label="主要世界书"><option value="${char.primary}">${char.primary}</option></optgroup>`;
        
        const additionalBooks = char.additional.filter(name => name && name !== char.primary);
        if (additionalBooks.length > 0) {
            html += `<optgroup label="附加世界书">`;
            additionalBooks.forEach(name => html += `<option value="${name}">${name}</option>`);
            html += `</optgroup>`;
        }
        if (globalBooks.size > 0) {
            html += `<optgroup label="全局启用">`;
            globalBooks.forEach(name => html += `<option value="${name}">${name}</option>`);
            html += `</optgroup>`;
        }
        if (chatBook) html += `<optgroup label="当前聊天"><option value="${chatBook}">${chatBook}</option></optgroup>`;
        
        html += `<optgroup label="其他">`;
        allNames.forEach(name => html += `<option value="${name}">${name}</option>`);
        html += `</optgroup>`;

        selector.innerHTML = html;
        if (STATE.currentBookName) selector.value = STATE.currentBookName;
        this.applyCustomDropdown('wb-book-selector');
    },

    renderBindingView() {
        this._closeBindingDropdown?.();
        const allNames = STATE.allBookNames;
        const { char, global, chat } = STATE.bindings;
        const view = document.getElementById('wb-view-binding');
        if (!view) return;

        const createOpts = (selectedVal) => {
            let html = '<option value="">(无)</option>';
            allNames.forEach(name => {
                const sel = name === selectedVal ? 'selected' : '';
                html += `<option value="${name}" ${sel}>${name}</option>`;
            });
            return html;
        };

        const createMultiSelect = (containerSelector, initialSelectedArray, dataClass) => {
            const container = view.querySelector(containerSelector);
            if (!container) return;
            container.innerHTML = '';
            container.className = 'wb-multi-select';
            const selectedSet = new Set(initialSelectedArray.filter(n => allNames.includes(n)));
            const dom = document.createElement('div');
            dom.innerHTML = `
                <div class="wb-ms-tags"></div>
                <div class="wb-ms-dropdown">
                    <div class="wb-ms-search"><input type="search" aria-label="搜索世界书" placeholder="搜索世界书"></div>
                    <div class="wb-ms-list"></div>
                </div>
            `;
            container.appendChild(dom);
            const tagsEl = dom.querySelector('.wb-ms-tags');
            const dropEl = dom.querySelector('.wb-ms-dropdown');
            const inputEl = dom.querySelector('input');
            const listEl = dom.querySelector('.wb-ms-list');
            const searchBox = dom.querySelector('.wb-ms-search');
            searchBox.style.position = 'relative';

            const matchesTag = this.attachTagFilter(searchBox, 'ms', () => applyFilters());
            const applyFilters = () => {
                const term = inputEl.value.toLowerCase();
                listEl.querySelectorAll('.wb-ms-item').forEach(item => {
                    const textMatch = item.textContent.toLowerCase().includes(term);
                    item.classList.toggle('hidden', !(textMatch && matchesTag(item.dataset.value)));
                });
            };

            const refresh = () => {
                tagsEl.innerHTML = '';
                if (selectedSet.size === 0) tagsEl.innerHTML = `<div class="wb-ms-placeholder">点击选择世界书...</div>`;
                else {
                    selectedSet.forEach(name => {
                        const tag = document.createElement('div');
                        tag.className = 'wb-ms-tag';
                        tag.dataset.val = name;
                        tag.dataset.bindType = dataClass;
                        tag.innerHTML = '<span></span><span class="wb-ms-tag-close">×</span>';
                        tag.firstElementChild.textContent = name;
                        tag.querySelector('.wb-ms-tag-close').onclick = (e) => {
                            e.stopPropagation();
                            selectedSet.delete(name);
                            refresh();
                            Actions.saveBindings();
                        };
                        tagsEl.appendChild(tag);
                    });
                }
                listEl.innerHTML = '';
                // 过滤掉已选中的选项，只显示未选中的，并按字母顺序排序
                const availableOptions = [...allNames].filter(name => !selectedSet.has(name)).sort((a, b) => a.localeCompare(b));
                if (availableOptions.length === 0) {
                    listEl.innerHTML = `<div style="padding:10px;color:#666;text-align:center">没有可用选项</div>`;
                } else {
                    availableOptions.forEach(name => {
                        const item = document.createElement('div');
                        item.className = 'wb-ms-item';
                        item.textContent = name;
                        item.dataset.value = name;
                        item.onclick = () => {
                            selectedSet.add(name);
                            inputEl.value = '';
                            refresh();
                            Actions.saveBindings();
                            // 多选组件：添加选项后不关闭下拉框
                        };
                        listEl.appendChild(item);
                    });
                    applyFilters();
                }
            };

            tagsEl.onclick = () => this.toggleBindingDropdown(dom, tagsEl, dropEl);
            inputEl.oninput = applyFilters;
            refresh();
        };

        createMultiSelect('#wb-bind-global-list', global, 'wb-bind-global');
        this.createSingleSelect('wb-bind-char-primary', allNames, char.primary, 'wb-bind-char-primary');
        createMultiSelect('#wb-bind-char-list', char.additional, 'wb-bind-char-add');
        this.createSingleSelect('wb-bind-chat', allNames, chat, 'wb-bind-chat');
    },

    // 带搜索功能的单选组件
    createSingleSelect(containerId, options, selectedValue, dataClass) {
        const view = document.getElementById('wb-view-binding');
        if (!view) return;
        const container = view.querySelector(`#${containerId}`);
        if (!container) return;

        container.innerHTML = '';
        container.className = 'wb-multi-select';

        const dom = document.createElement('div');
        dom.innerHTML = `
            <div class="wb-ms-tags"></div>
            <div class="wb-ms-dropdown">
                <div class="wb-ms-search"><input type="search" aria-label="搜索世界书" placeholder="搜索世界书"></div>
                <div class="wb-ms-list"></div>
            </div>
        `;
        container.appendChild(dom);

        const tagsEl = dom.querySelector('.wb-ms-tags');
        const dropEl = dom.querySelector('.wb-ms-dropdown');
        const inputEl = dom.querySelector('input');
        const listEl = dom.querySelector('.wb-ms-list');
        const searchBox = dom.querySelector('.wb-ms-search');
        searchBox.style.position = 'relative';

        const matchesTag = this.attachTagFilter(searchBox, 'ms', () => applyFilters());
        let currentValue = selectedValue || '';
        // 同步容器 value 属性，以便 saveBindings() 可以读取
        container.value = currentValue;

        const updateDisplay = () => {
            tagsEl.innerHTML = '';
            if (currentValue) {
                // 有选中值：添加 has-value 类，显示名称和关闭图标
                tagsEl.classList.add('has-value');
                const nameSpan = document.createElement('span');
                nameSpan.className = 'wb-ms-tag-name';
                nameSpan.textContent = currentValue;
                tagsEl.appendChild(nameSpan);

                const closeIcon = document.createElement('span');
                closeIcon.className = 'wb-ms-close-icon';
                closeIcon.innerHTML = '<i class="fa-solid fa-times"></i>';
                closeIcon.onclick = (e) => {
                    e.stopPropagation();
                    currentValue = '';
                    container.value = currentValue;
                    updateDisplay();
                    Actions.saveBindings();
                };
                tagsEl.appendChild(closeIcon);
            } else {
                // 无选中值：移除 has-value 类，显示占位文本
                tagsEl.classList.remove('has-value');
                tagsEl.innerHTML = `<div class="wb-ms-placeholder">点击选择世界书...</div>`;
            }

            // 过滤掉当前选中的选项，只显示未选中的，并按字母顺序排序
            const availableOptions = [...options].filter(name => name !== currentValue).sort((a, b) => a.localeCompare(b));

            listEl.innerHTML = '';
            availableOptions.forEach(name => {
                const item = document.createElement('div');
                item.className = 'wb-ms-item';
                item.textContent = name;
                item.dataset.value = name;
                item.onclick = () => {
                    // 点击选项：选中并关闭下拉框
                    currentValue = name;
                    container.value = currentValue;
                    inputEl.value = '';
                    updateDisplay();
                    this._closeBindingDropdown?.();
                    Actions.saveBindings();
                };
                listEl.appendChild(item);
            });
            applyFilters();
        };

        const applyFilters = () => {
            const term = inputEl.value.toLowerCase();
            listEl.querySelectorAll('.wb-ms-item').forEach(item => {
                const textMatch = item.textContent.toLowerCase().includes(term);
                item.classList.toggle('hidden', !(textMatch && matchesTag(item.dataset.value)));
            });
        };

        tagsEl.onclick = () => this.toggleBindingDropdown(dom, tagsEl, dropEl);
        inputEl.oninput = applyFilters;

        updateDisplay();
    },

    trackBookDropdown(dropdown, anchor, close, signal) {
        const viewport = window.visualViewport;
        const update = event => {
            if (event?.target instanceof Node && dropdown.contains(event.target)) return;
            const rect = anchor.getBoundingClientRect();
            const viewportTop = viewport?.offsetTop ?? 0;
            const viewportLeft = viewport?.offsetLeft ?? 0;
            const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
            const viewportRight = viewportLeft + (viewport?.width ?? window.innerWidth);
            const view = anchor.closest('#wb-view-binding')?.getBoundingClientRect();
            if (!rect.width || rect.bottom <= Math.max(viewportTop, view?.top ?? 0)
                || rect.top >= Math.min(viewportBottom, view?.bottom ?? viewportBottom)) {
                close();
                return;
            }
            const below = Math.max(0, viewportBottom - rect.bottom - 12);
            const above = Math.max(0, rect.top - viewportTop - 12);
            const openAbove = below < 270 && above > below;
            const width = Math.min(rect.width, viewportRight - viewportLeft - 16);
            dropdown.style.width = `${width}px`;
            dropdown.style.maxHeight = `${Math.min(270, openAbove ? above : below)}px`;
            dropdown.style.left = `${Math.max(viewportLeft + 8, Math.min(rect.left, viewportRight - width - 8))}px`;
            dropdown.style.top = `${openAbove ? rect.top - dropdown.offsetHeight - 4 : rect.bottom + 4}px`;
        };
        window.addEventListener('scroll', update, { capture: true, passive: true, signal });
        window.addEventListener('resize', update, { passive: true, signal });
        viewport?.addEventListener('scroll', update, { passive: true, signal });
        viewport?.addEventListener('resize', update, { passive: true, signal });
        update();
    },

    toggleBindingDropdown(container, trigger, dropdown) {
        const wasOpen = dropdown.classList.contains('show');
        this._closeBindingDropdown?.();
        if (wasOpen) return;
        dropdown.classList.add('show');
        const events = new AbortController();
        const close = () => {
            events.abort();
            dropdown.classList.remove('show');
            document.getElementById('wb-ms-tag-menu-overlay')?.remove(false);
            this._closeBindingDropdown = undefined;
        };
        this._closeBindingDropdown = close;
        const { signal } = events;
        document.addEventListener('pointerdown', event => {
            if (!container.contains(event.target) && !event.target.closest('.wb-tag-menu, .wb-action-dialog')) close();
        }, { capture: true, signal });
        this.trackBookDropdown(dropdown, trigger, close, signal);
    },

    updateHeaderInfo() {
        this.renderGlobalStats();
        const selector = document.getElementById('wb-book-selector');
        if (selector && STATE.currentBookName) selector.value = STATE.currentBookName;

        const footerEl = document.getElementById('wb-footer-info');
        if (footerEl) {
            const context = getContext();
            const charId = context.characterId;
            const charName = (context.characters && context.characters[charId]) ? context.characters[charId].name : '无';
            const avatarImgEl = document.getElementById('avatar_load_preview');
            const avatarHtml = (avatarImgEl && avatarImgEl.src) ? `<img src="${avatarImgEl.src}" class="wb-footer-avatar">` : '';
            const chatName = context.chatId ? String(context.chatId).replace(/\.json$/i, '') : '无';
            footerEl.innerHTML = `<div>当前角色为${avatarHtml}<strong>${charName}</strong></div><div>当前聊天为 <strong>${chatName}</strong></div>`;
        }
    },

    getWarningList() {
        return STATE.entries.filter(entry => entry.disable === false && entry.constant === false && !entry.vectorized && !(entry.key?.length > 0));
    },

    getExcludeRecursionWarningList() {
        return STATE.entries.filter(entry => entry.disable === false && entry.constant === false && entry.excludeRecursion !== true);
    },

    renderGlobalStats() {
        const countEl = document.getElementById('wb-display-count');
        const warningEl = document.getElementById('wb-warning-stat');
        const warningNumEl = document.getElementById('wb-warning-count');
        const erStatEl = document.getElementById('wb-exclude-recursion-stat');
        const erCountEl = document.getElementById('wb-exclude-recursion-count');
        if (countEl) {
            let blueTokens = 0, greenTokens = 0;
            STATE.entries.forEach(entry => {
                if (entry.disable === false) {
                    // 统计行可能随输入高频刷新，这里只读缓存/估算值，不触发后台精确计数
                    const t = Actions.getTokenCountFast(entry.content);
                    if (entry.constant === true) blueTokens += t;
                    else greenTokens += t;
                }
            });
            countEl.innerHTML = `<span style="margin-right:5px">${STATE.entries.length} 条目 | ${blueTokens + greenTokens} Tokens</span><span style="font-size:0.9em; color:#6b7280">( <span class="wb-text-blue" title="蓝灯">${blueTokens}</span> + <span class="wb-text-green" title="绿灯">${greenTokens}</span> )</span>`;
        }
        if (warningEl && warningNumEl) {
            const warnings = this.getWarningList();
            if (warnings.length > 0) {
                warningEl.classList.remove('hidden');
                warningNumEl.textContent = warnings.length;
                warningEl.onclick = () => this.openWarningListModal();
            } else warningEl.classList.add('hidden');
        }
        if (erStatEl && erCountEl) {
            const erWarnings = this.getExcludeRecursionWarningList();
            if (erWarnings.length > 0) {
                erStatEl.classList.remove('hidden');
                erCountEl.textContent = erWarnings.length;
                erStatEl.onclick = () => this.openExcludeRecursionModal();
            } else erStatEl.classList.add('hidden');
        }
    },

    updateCardStatus(uid) {
        const entry = STATE.entries.find(e => e.uid === uid);
        const card = document.querySelector(`.wb-card[data-uid="${CSS.escape(String(uid))}"]`);
        if (!entry || !card) return;

        card.classList.remove('disabled', 'type-green', 'type-blue');

        if (entry.disable) {
            card.classList.add('disabled');
        } else {
            if (entry.constant) card.classList.add('type-blue');
            else card.classList.add('type-green');
        }
        const typeToggle = card.querySelector('.inp-type');
        if (typeToggle) typeToggle.checked = Boolean(entry.constant);
        const vectorLabel = card.querySelector('.wb-entry-vector');
        if (vectorLabel) vectorLabel.hidden = !entry.vectorized || !!entry.constant;

        const tokenEl = card.querySelector('.wb-token-display');
        if (tokenEl) tokenEl.textContent = Actions.getTokenCountFast(entry.content);
        const warnContainer = card.querySelector('.wb-warning-container');
        if (warnContainer) {
            const showWarning = entry.disable === false && entry.constant === false && !entry.vectorized && !(entry.key?.length > 0);
            warnContainer.innerHTML = showWarning ? `<i class="fa-solid fa-circle-exclamation wb-keyword-warning" style="color:#ef4444!important; margin-right:6px!important; cursor:pointer!important;" data-wb-tooltip="警告：绿灯条目已启用但未设置关键词，将无法触发"></i>` : '';
            // 为警告图标添加点击事件
            const warningIcon = warnContainer.querySelector('.wb-keyword-warning');
            if (warningIcon) {
                warningIcon.onclick = (e) => {
                    e.stopPropagation();
                    this.openWarningListModal();
                };
            }
        }
        const erWarningContainer = card.querySelector('.wb-exclude-recursion-warning-container');
        if (erWarningContainer) {
            const showERWarning = entry.disable === false && entry.constant === false && entry.excludeRecursion !== true;
            erWarningContainer.innerHTML = showERWarning ? `<i class="fa-solid fa-triangle-exclamation wb-exclude-recursion-warning" style="color:#eab308!important; margin-right:6px!important; cursor:pointer!important;" data-wb-tooltip="警告：此条目可能引发递归冲突，建议启用「不可递归」"></i>` : '';
            // 为递归警告图标添加点击事件
            const erWarningIcon = erWarningContainer.querySelector('.wb-exclude-recursion-warning');
            if (erWarningIcon) {
                erWarningIcon.onclick = (e) => {
                    e.stopPropagation();
                    this.openExcludeRecursionModal();
                };
            }
        }
    },

    // ===== 条目列表虚拟滚动 =====
    // 数百条目时全量卡片会带来三类卡顿：打开面板要建数百个复杂卡片节点、
    // 滚动时整个列表参与样式/布局计算、body 主题属性一变就要对整棵卡片树做
    // 样式重算（实测单次主题切换 0.6~2.2s）。这里只在 DOM 中保留视口附近的
    // 卡片，其余高度用占位层撑开。
    _VIRTUAL_OVERSCAN: 4,
    _VIRTUAL_GAP: 10,           // 与 .wb-list 原 flex gap 一致，虚拟模式下由 JS 计入行高
    _VIRTUAL_BOTTOM_PAD: 150,   // 等价于原列表的 padding-bottom，避免底部遮挡
    _VIRTUAL_FALLBACK_H: 70,    // 行高未知时的估计值，首帧后按实测卡高校准

    _virtual: { spacer: null, rowH: 0, first: -1, last: -1, count: 0, indices: null, needsCalibrate: true },

    _initVirtualList() {
        const list = document.getElementById('wb-entry-list');
        if (!list) return null;
        if (!list.classList.contains('wb-virtual')) {
            // 面板每次打开都会新建列表元素，这里重建占位层并挂载滚动监听
            list.classList.add('wb-virtual');
            list.innerHTML = '';
            const spacer = document.createElement('div');
            spacer.className = 'wb-vspacer';
            list.appendChild(spacer);
            this._virtual.spacer = spacer;
            this._virtual.needsCalibrate = true;
            list.addEventListener('scroll', () => { this._scheduleVirtualRender(); }, { passive: true });
            if (!this._resizeBound) {
                this._resizeBound = true;
                window.addEventListener('resize', () => {
                    const activeTab = document.querySelector('#enhanced-wb-panel-v6 .wb-tab.active');
                    if (activeTab) this.updateGlider(activeTab.dataset.tab);
                    // 响应式布局变化后卡片高度可能改变，重新校准
                    this._virtual.needsCalibrate = true;
                    this._scheduleVirtualRender(true);
                });
            }
        } else if (!this._virtual.spacer || this._virtual.spacer.parentElement !== list) {
            this._virtual.spacer = list.querySelector('.wb-vspacer');
            this._virtual.needsCalibrate = true;
        }
        return list;
    },

    _scheduleVirtualRender(force = false) {
        this._virtualForce = this._virtualForce || force;
        if (this._virtualRaf || this._virtualTimer) return;
        const invoke = () => {
            if (this._virtualRaf) { cancelAnimationFrame(this._virtualRaf); this._virtualRaf = null; }
            if (this._virtualTimer) { clearTimeout(this._virtualTimer); this._virtualTimer = null; }
            const f = this._virtualForce;
            this._virtualForce = false;
            this._renderVisibleRange(f);
        };
        // rAF 让出主线程；页面处于后台/被节流时 rAF 可能长时间不触发，用定时器兜底
        this._virtualRaf = requestAnimationFrame(invoke);
        this._virtualTimer = setTimeout(invoke, 150);
    },

    /** 搜索文本惰性缓存（WeakMap，随条目对象回收；不写入条目本身以免被保存进世界书） */
    getEntrySearchText(entry) {
        if (!this._searchTextCache) this._searchTextCache = new WeakMap();
        let text = this._searchTextCache.get(entry);
        if (text === undefined) {
            text = [entry.comment, ...(Array.isArray(entry.key) ? entry.key : []), ...(Array.isArray(entry.keysecondary) ? entry.keysecondary : []), entry.content].join('\n').toLowerCase();
            this._searchTextCache.set(entry, text);
        }
        return text;
    },

    invalidateSearchTextCache(entry) {
        if (this._searchTextCache && entry) this._searchTextCache.delete(entry);
    },

    syncEntrySelection() {
        const selection = this._entrySelection;
        const bar = document.getElementById('wb-entry-selection');
        if (!selection || !bar) return;
        bar.hidden = !selection.active;
        document.getElementById('wb-toggle-entry-selection').setAttribute('aria-pressed', String(selection.active));
        const list = document.getElementById('wb-entry-list');
        list.classList.toggle('wb-entry-multi-mode', selection.active);
        for (const checkbox of list.querySelectorAll('.wb-entry-select')) {
            checkbox.hidden = !selection.active;
            checkbox.checked = selection.uids.has(checkbox.closest('.wb-card').dataset.uid);
        }
        bar.querySelector('output').textContent = `已选 ${selection.uids.size} 条`;
        for (const button of bar.querySelectorAll('[data-entry-tool="clear"], [data-entry-tool="change"], [data-entry-tool="transfer"]')) {
            button.disabled = !selection.uids.size;
        }
        this.syncEntryUndo();
    },

    syncEntryUndo() {
        const button = document.querySelector('#wb-entry-selection [data-entry-tool="undo"]');
        if (button) button.disabled = !Actions.canUndoEntryBatch(STATE.currentBookName);
    },

    renderList(filterText = '', opts = {}) {
        const list = this._initVirtualList();
        if (!list) return;
        const term = (filterText || '').trim().toLowerCase();
        const entries = STATE.entries;
        const v = this._virtual;
        const selection = this._entrySelection;
        if (selection && selection.book !== STATE.currentBookName) {
            selection.book = STATE.currentBookName;
            selection.uids.clear();
        } else if (selection?.uids.size && selection.entries !== entries) {
            const existing = new Set(entries.map(entry => String(entry.uid)));
            for (const uid of selection.uids) if (!existing.has(uid)) selection.uids.delete(uid);
        }
        if (selection) selection.entries = entries;

        // 过滤只在数据层完成，DOM 里永远只有视口附近的卡片
        let indices = null;
        if (term) {
            indices = [];
            for (let i = 0; i < entries.length; i++) {
                if (this.getEntrySearchText(entries[i]).includes(term)) indices.push(i);
            }
        }
        v.indices = indices;
        v.count = indices ? indices.length : entries.length;
        v.first = -1;
        v.last = -1;

        const rowH = v.rowH > 0 ? v.rowH : this._VIRTUAL_FALLBACK_H;
        v.spacer.style.height = `${v.count * rowH + this._VIRTUAL_BOTTOM_PAD}px`;
        if (opts.keepScroll !== true) list.scrollTop = 0;

        for (const card of Array.from(v.spacer.children)) card.remove();
        this._renderVisibleRange(true);
        this.syncEntrySelection();
    },

    _renderVisibleRange(force = false) {
        const list = document.getElementById('wb-entry-list');
        const v = this._virtual;
        const spacer = v.spacer;
        if (!list || !spacer || spacer.parentElement !== list) return;

        if (v.count === 0) {
            for (const card of Array.from(spacer.children)) card.remove();
            v.first = v.last = -1;
            spacer.style.height = `${this._VIRTUAL_BOTTOM_PAD}px`;
            return;
        }

        const rowH = v.rowH > 0 ? v.rowH : this._VIRTUAL_FALLBACK_H;
        const viewH = list.clientHeight || 520;
        const first = Math.max(0, Math.floor(list.scrollTop / rowH) - this._VIRTUAL_OVERSCAN);
        const last = Math.min(v.count - 1, Math.floor((list.scrollTop + viewH) / rowH) + this._VIRTUAL_OVERSCAN);
        if (!force && first === v.first && last === v.last) return;
        v.first = first;
        v.last = last;

        // 复用仍在范围内的卡片，只增删差异部分
        const pending = new Set();
        for (let i = first; i <= last; i++) pending.add(i);
        for (const card of Array.from(spacer.children)) {
            const i = Number(card.dataset.vIndex);
            if (!pending.has(i)) card.remove();
            else pending.delete(i);
        }

        const frag = document.createDocumentFragment();
        const newCards = [];
        for (let i = first; i <= last; i++) {
            if (!pending.has(i)) continue;
            const entryIndex = v.indices ? v.indices[i] : i;
            const entry = STATE.entries[entryIndex];
            if (!entry) continue;
            const card = this.createCard(entry, entryIndex);
            card.dataset.vIndex = i;
            card.style.top = `${i * rowH}px`;
            newCards.push(card);
            frag.appendChild(card);
        }
        spacer.appendChild(frag);
        for (const card of newCards) this.applyCustomDropdown(`wb-pos-${card.dataset.uid}`);

        // 首帧/尺寸变化后：用真实卡高校准行高与占位高度
        if (v.needsCalibrate) {
            const probe = spacer.firstElementChild;
            const measured = probe ? Math.round(probe.getBoundingClientRect().height) : 0;
            if (measured > 0) {
                v.needsCalibrate = false;
                const trueRowH = measured + this._VIRTUAL_GAP;
                if (trueRowH !== v.rowH) {
                    v.rowH = trueRowH;
                    spacer.style.height = `${v.count * trueRowH + this._VIRTUAL_BOTTOM_PAD}px`;
                    for (const card of Array.from(spacer.children)) {
                        card.style.top = `${Number(card.dataset.vIndex) * trueRowH}px`;
                    }
                    // 行高修正后可视范围会变化，下一帧再补一次渲染
                    this._scheduleVirtualRender(true);
                }
            }
        }
    },

    /**
     * Token 精确计数陆续返回后的合并刷新（由 Actions 的异步计数池调用）。
     * 节流合并，避免每条计数都触发一次全量 DOM 更新。
     */
    onTokensRefined() {
        if (this._tokenRefineTimer) return;
        this._tokenRefineTimer = setTimeout(() => {
            this._tokenRefineTimer = null;
            const list = document.getElementById('wb-entry-list');
            if (!list) return;
            const entryMap = new Map(STATE.entries.map(e => [e.uid, e]));
            list.querySelectorAll('.wb-card').forEach(card => {
                const entry = entryMap.get(Number(card.dataset.uid));
                const tokenEl = card.querySelector('.wb-token-display');
                if (!entry || !tokenEl) return;
                const val = String(Actions.getTokenCountFast(entry.content));
                if (tokenEl.textContent !== val) tokenEl.textContent = val;
            });
            this.renderGlobalStats();
        }, 300);
    },

    /** 统计行刷新防抖入口（输入场景高频调用） */
    scheduleStatsRefresh() {
        if (this._statsRefreshTimer) clearTimeout(this._statsRefreshTimer);
        this._statsRefreshTimer = setTimeout(() => {
            this._statsRefreshTimer = null;
            this.renderGlobalStats();
        }, 200);
    },

    createCard(entry, index) {
        const context = getContext();
        const currentAnDepth = (context.chatMetadata?.note_depth) ?? (context.extensionSettings?.note?.defaultDepth) ?? 4;
        const isEnabled = !entry.disable;
        const isConstant = !!entry.constant;
        const keys = entry.key || [];

        const card = document.createElement('div');
        let typeClass = '';
        if (isEnabled) typeClass = isConstant ? 'type-blue' : 'type-green';

        card.className = `wb-card ${isEnabled ? '' : 'disabled'} ${typeClass}`;
        card.dataset.uid = entry.uid;
        card.dataset.index = index;
        card.draggable = false;

        const escapeHtml = (str) => (str || '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#039;'}[m]));
        const curPosInt = typeof entry.position === 'number' ? entry.position : 1;
        const curPosStr = WI_POSITION_MAP[curPosInt] || 'after_character_definition';

        const corePositions = ['before_character_definition', 'after_character_definition', 'at_depth'];
        const allPosOptions = [
            { v: 'before_character_definition', t: '角色定义之前' },
            { v: 'after_character_definition', t: '角色定义之后' },
            { v: 'before_example_messages', t: '示例消息之前' },
            { v: 'after_example_messages', t: '示例消息之后' },
            { v: 'before_author_note', t: `作者注释之前` },
            { v: 'after_author_note', t: `作者注释之后` },
            { v: 'at_depth', t: '@D' },
            { v: 'outlet', t: 'Outlet' },
        ];

        const showCoreOnly = corePositions.includes(curPosStr);
        const hasKeys = keys.length > 0;
        const showWarning = isEnabled && !isConstant && !entry.vectorized && !hasKeys;
        const warningIcon = showWarning ? `<i class="fa-solid fa-circle-exclamation wb-keyword-warning" style="margin-right:6px!important; cursor:pointer!important;" data-wb-tooltip="警告：绿灯条目已启用但未设置关键词，将无法触发"></i>` : '';
        const showExcludeRecursionWarning = isEnabled && !isConstant && entry.excludeRecursion !== true;
        const excludeRecursionWarningIcon = showExcludeRecursionWarning ? `<i class="fa-solid fa-triangle-exclamation wb-exclude-recursion-warning" style="margin-right:6px!important; cursor:pointer!important;" data-wb-tooltip="警告：此条目可能引发递归冲突，建议启用「不可递归」"></i>` : '';

        let optionsHtml = '';
        allPosOptions.forEach(opt => {
            if (showCoreOnly && !corePositions.includes(opt.v)) return;
            const selected = opt.v === curPosStr ? 'selected' : '';
            optionsHtml += `<option value="${opt.v}" ${selected}>${opt.t}</option>`;
        });

        card.innerHTML = `
            <div class="wb-card-header">
                <!-- 启用开关 -->
                <div class="wb-header-item wb-item-enable">
                    <input type="checkbox" class="wb-entry-select" aria-label="选中条目" ${this._entrySelection?.active ? '' : 'hidden'} ${this._entrySelection?.uids.has(String(entry.uid)) ? 'checked' : ''}>
                    <div class="wb-ctrl-group"><label class="wb-switch"><input type="checkbox" class="inp-enable" ${isEnabled ? 'checked' : ''}><span class="wb-slider purple"></span></label></div>
                </div>
                <!-- 类型开关 -->
                <div class="wb-header-item wb-item-type">
                    <div class="wb-ctrl-group"><label class="wb-switch"><input type="checkbox" class="inp-type" ${isConstant ? 'checked' : ''}><span class="wb-slider blue"></span></label></div>
                    <i class="fa-solid fa-link wb-entry-vector" title="向量化" aria-label="向量化" ${entry.vectorized && !isConstant ? '' : 'hidden'}></i>
                </div>
                <!-- 标题输入和警告图标 -->
                <div class="wb-header-item wb-item-title">
                    <div class="wb-title-wrapper">
                        <input class="wb-inp-title inp-name" value="${escapeHtml(entry.comment)}" placeholder="条目名称 (Comment)">
                        <div class="wb-warning-container" style="margin-right:4px!important;">${warningIcon}</div>
                        <div class="wb-exclude-recursion-warning-container">${excludeRecursionWarningIcon}</div>
                    </div>
                </div>
                <!-- 位置和顺序 -->
                <div class="wb-header-item wb-item-pos-order">
                    <div class="wb-pos-wrapper ${curPosStr === 'at_depth' ? 'show-depth' : ''}">
                        <select id="wb-pos-${entry.uid}" class="wb-input-dark inp-pos" style="font-size:0.85em">${optionsHtml}</select>
                        <input type="number" class="wb-inp-num inp-pos-depth" style="display: ${curPosStr === 'at_depth' ? 'block' : 'none'};" placeholder="D" value="${entry.depth ?? 4}">
                    </div>
                    <div class="wb-ctrl-group order-group" title="顺序"><span>顺序</span><input type="number" class="wb-inp-num inp-order" style="width:65px;height:24px;font-size:0.85em" value="${entry.order ?? 0}"></div>
                </div>
                <!-- Token 显示 -->
                <div class="wb-header-item wb-item-token">
                    <div class="wb-input-dark wb-token-display" title="Tokens">${Actions.getTokenCount(entry.content)}</div>
                </div>
                <!-- 预览和删除按钮 -->
                <div class="wb-header-item wb-item-actions">
                    <button type="button" class="wb-btn-circle btn-preview" title="编辑条目" aria-label="编辑条目"><i class="fa-solid fa-eye" aria-hidden="true"></i></button>
                    <i class="fa-solid fa-trash btn-delete" style="cursor:pointer!important;padding:5px!important;margin-left:5px!important;" title="删除条目"></i>
                </div>
            </div>
        `;

        // 为警告图标添加点击事件
        const keywordWarningIcon = card.querySelector('.wb-keyword-warning');
        if (keywordWarningIcon) {
            keywordWarningIcon.onclick = (e) => {
                e.stopPropagation();
                this.openWarningListModal();
            };
        }
        const erWarningIcon = card.querySelector('.wb-exclude-recursion-warning');
        if (erWarningIcon) {
            erWarningIcon.onclick = (e) => {
                e.stopPropagation();
                this.openExcludeRecursionModal();
            };
        }

        // 事件委托：不在卡片上绑定，改为在父容器统一处理

        return card;
    },

    compareGroupNames(a, b) {
        const systemOrder = {
            '角色定义之前': 10, '角色定义': 20, '角色定义之后': 30, '普通': 40,
            '[InitVar]1st': 45, '作者注释之前': 50, '作者注释': 60, '作者注释之后': 70
        };
        const weightA = systemOrder[a] || 9999;
        const weightB = systemOrder[b] || 9999;
        if (weightA !== 9999 || weightB !== 9999) return weightA - weightB;

        const isAD = (str) => str.startsWith('@D');
        if (isAD(a) && isAD(b)) {
            const numA = parseInt(a.replace(/[^0-9]/g, '')) || 0;
            const numB = parseInt(b.replace(/[^0-9]/g, '')) || 0;
            return numA - numB;
        }
        if (isAD(a)) return 1;
        if (isAD(b)) return -1;
        return a.localeCompare(b);
    },

    renderManageView(filterText = '') {
        const container = document.getElementById('wb-manage-content');
        if (!container) return;
        const term = filterText.toLowerCase();

        // 检测筛选条件是否变化
        const currentFilters = JSON.stringify(STATE.manageFilters);
        const filtersChanged = currentFilters !== (this._lastManageFilters || '');
        this._lastManageFilters = currentFilters;

        // 快速增量搜索路径：仅当没有脏标记、未切换标签、且筛选条件未变化时使用
        if (!STATE.isManageDirty && container.children.length > 0 && this._lastManageTab === STATE.manageTab && !filtersChanged) {
            container.querySelectorAll('.wb-group').forEach(groupDiv => {
                let visibleCount = 0;
                groupDiv.querySelectorAll('.wb-manage-card').forEach(card => {
                    const searchText = card.dataset.searchText || '';
                    const match = searchText.includes(term);
                    card.style.display = match ? '' : 'none';
                    if (match) visibleCount++;
                });
                groupDiv.style.display = visibleCount > 0 ? '' : 'none';
                const countEl = groupDiv.querySelector('.wb-group-count');
                if (countEl) countEl.textContent = visibleCount;
            });
            return;
        }

        // 下面是完整的重新渲染逻辑
        this._lastManageTab = STATE.manageTab;
        STATE.isManageDirty = false;

        container.classList.toggle('mode-custom', STATE.manageTab === 'custom');
        container.classList.toggle('mode-worldbook', STATE.manageTab === 'worldbook');

        const renderGroup = (groupName, items, isCustomTab = false, customBoundMap = null) => {
            if (!isCustomTab && items.length === 0) return;

            if (STATE.manageTab === 'worldbook' || STATE.manageTab === 'custom') {
                items.sort((a, b) => {
                    const pinA = STATE.metadata[a]?.pinned ? 1 : 0;
                    const pinB = STATE.metadata[b]?.pinned ? 1 : 0;
                    return pinB - pinA || a.localeCompare(b);
                });
            } else {
                items.sort((a, b) => a.localeCompare(b));
            }

            const groupDiv = document.createElement('div');
            groupDiv.className = 'wb-group';
            const isSystem = groupName === '已绑定' || groupName === '未绑定' || groupName === '未标签化';
            const shouldExpand = term.length > 0 || STATE.manageExpandedGroups.has(groupName);

            groupDiv.innerHTML = `<div class="wb-group-header ${shouldExpand ? 'expanded' : ''}"><span class="wb-group-title ${isSystem ? 'system' : ''}">${groupName}</span><div style="display:flex;align-items:center"><span class="wb-group-count">${items.length}</span><i class="fa-solid fa-chevron-right wb-group-arrow"></i></div></div><div class="wb-group-body ${shouldExpand ? 'show' : ''}"></div>`;
            const header = groupDiv.querySelector('.wb-group-header');
            const body = groupDiv.querySelector('.wb-group-body');

            header.onclick = (e) => {
                const isExpanding = !header.classList.contains('expanded');
                header.classList.toggle('expanded', isExpanding);
                body.classList.toggle('show', isExpanding);
                if (isExpanding) STATE.manageExpandedGroups.add(groupName);
                else STATE.manageExpandedGroups.delete(groupName);
            };

            items.forEach(itemName => {
                if (STATE.manageTab === 'worldbook' || STATE.manageTab === 'custom' || isCustomTab) {
                    const bookName = itemName;
                    const meta = STATE.metadata[bookName] || {};
                    const bindInfo = customBoundMap ? (customBoundMap[bookName] || { primary: [], aux: [], global: false, chat: [] }) : (STATE.boundBooksSet[bookName] || { primary: [], aux: [], global: false, chat: [] });

                    let isVisibleInBindGroup = false;
                    let subTitleHtml = '';

                    if (STATE.manageTab === 'custom' || isCustomTab) {
                        // 自定义标签页不显示标签信息栏
                    } else if (groupName === '主要世界书') {
                        // 只要有绑定角色就显示
                        if (bindInfo.primary && bindInfo.primary.length > 0) {
                            isVisibleInBindGroup = true;
                            // 使用竖线分割角色名称
                            const charNames = bindInfo.primary.join(' | ');
                            subTitleHtml = `<div class="wb-card-subtitle bind-info-row wb-bind-multiple" style="font-size:0.8em; color:#70a1ff; margin-top:4px; cursor:pointer;" title="绑定角色: ${charNames}">${charNames}</div>`;
                        } else {
                            isVisibleInBindGroup = false;
                        }
                        if (!isVisibleInBindGroup) return;
                    } else if (groupName === '非主要世界书') {
                        // 直接显示，不需要副标题
                        isVisibleInBindGroup = true;
                    }

                    const card = document.createElement('div');
                    card.className = 'wb-manage-card';
                    // 给卡片附加上用于快速过滤的文本缓存
                    card.dataset.searchText = `${bookName} ${meta.note || ''}`.toLowerCase();
                    if (meta.pinned) card.style.borderLeft = `3px solid ${CONFIG.colors.accent}`;

                    let iconsHtml = '';
                    iconsHtml += `<div class="wb-icon-action btn-view" title="跳转到编辑"><i class="fa-solid fa-eye"></i></div>`;
                    iconsHtml += `<div class="wb-icon-action btn-del" title="删除世界书"><i class="fa-solid fa-trash"></i></div>`;

                    if (isCustomTab) {
                        if (groupName !== '未标签化') {
                            iconsHtml += `<div class="wb-icon-action btn-tag" title="从当前标签分组移除"><i class="fa-solid fa-tag"></i></div>`;
                        }
                    } else {
                        iconsHtml += `<div class="wb-icon-action btn-pin ${meta.pinned ? 'pinned' : ''}" title="${meta.pinned ? '取消顶置' : '组内顶置'}"><i class="fa-solid fa-thumbtack"></i></div>`;
                    }

                    let titleHtml = `<span class="wb-card-title">${bookName}</span>${subTitleHtml}`;
                    card.innerHTML = `<div class="wb-card-top"><div class="wb-card-info">${titleHtml}</div><div class="wb-manage-icons">${iconsHtml}</div></div>`;

                    const q = (s) => card.querySelector(s);
                    const subEl = q('.wb-card-subtitle');
                    if (subEl && STATE.manageTab !== 'custom' && !isCustomTab) {
                        subEl.onclick = () => this.showBindingDetailsModal(bookName, bindInfo);
                        subEl.onmouseover = () => subEl.style.opacity = '0.8';
                        subEl.onmouseout = () => subEl.style.opacity = '1';
                    }

                    q('.btn-view').onclick = () => Actions.jumpToEditor(bookName);
                    q('.btn-del').onclick = () => Actions.deleteBookDirectly(bookName);
                    if (isCustomTab) {
                        const tagButton = q('.btn-tag');
                        if (tagButton) tagButton.onclick = async (e) => {
                            e.stopPropagation();
                            if (await confirmAction({ title: '从分组移除', message: `从「${bookName}」移除标签「${groupName}」。`, confirmLabel: '移除标签' })) {
                                await Actions.removeTagFromWorldbook(bookName, groupName);
                            }
                        };
                    } else {
                        q('.btn-pin').onclick = () => Actions.togglePin(bookName);
                    }

                    body.appendChild(card);
                }
            });
            container.appendChild(groupDiv);
        };

        if (STATE.manageTab === 'custom') {
            const groups = {};
            // 收集所有在元数据中出现的标签，无论对应世界书是否存在
            Object.entries(STATE.metadata).forEach(([bookName, meta]) => {
                const tags = meta.tags || [];
                tags.forEach(tag => {
                    if (!groups[tag]) groups[tag] = [];
                    groups[tag].push(bookName);
                });
            });

            container.innerHTML = '';
            const groupNames = Object.keys(groups).sort((a, b) => a.localeCompare(b));
            if (groupNames.length > 0) {
                groupNames.forEach(tagName => {
                    const allBooksWithTag = groups[tagName];
                    // 只显示在当前世界书列表中的书
                    const validBooks = allBooksWithTag.filter(name => STATE.allBookNames.includes(name));
                    // 只要该标签在元数据中存在（即 allBooksWithTag 非空），就显示分组
                    renderGroup(tagName, validBooks, true, STATE.boundBooksSet);
                });
            } else {
                container.innerHTML += `<div style="text-align:center; color:#9ca3af; padding:40px;">暂无自定义分组<br><span style="font-size:0.9em">请点击上方"管理标签"添加</span></div>`;
            }

            // 未标签化的书：所有无标签的有效世界书
            const ungrouped = STATE.allBookNames.filter(name => {
                const meta = STATE.metadata[name] || {};
                const tags = meta.tags || [];
                return tags.length === 0;
            });
            if (ungrouped.length > 0) renderGroup('未标签化', ungrouped, true, STATE.boundBooksSet);
            return;
        }

        const boundMap = STATE.boundBooksSet || {};
        const groups = { '主要世界书': [], '非主要世界书': [] };
        if (STATE.manageTab === 'worldbook') {
            Actions.getExistingGroups().forEach(g => groups[g] = []);
            STATE.allBookNames.forEach(name => {
                const meta = STATE.metadata[name] || {};
                if (term && !name.toLowerCase().includes(term) && !(meta.note || '').toLowerCase().includes(term)) return;
                let gName = meta.group;
                const bindInfo = boundMap[name];

                // 判断是否被任何角色作为主要世界书绑定
                const isPrimaryBound = bindInfo && bindInfo.primary && bindInfo.primary.length > 0;

                // 如果未分组，则归入我们定义好的两个大类
                if (!gName || gName === '未分组' || gName === '已绑定角色' || gName === '未绑定角色' || gName === '已绑定' || gName === '未绑定') {
                    gName = isPrimaryBound ? '主要世界书' : '非主要世界书';
                }

                if (!groups[gName]) groups[gName] = [];
                groups[gName].push(name);
            });
        }

        container.innerHTML = '';
        if (groups['非主要世界书'] && groups['非主要世界书'].length > 0) renderGroup('非主要世界书', groups['非主要世界书']);
        Object.keys(groups).sort(this.compareGroupNames.bind(this)).forEach(g => {
            if (g !== '主要世界书' && g !== '非主要世界书') renderGroup(g, groups[g]);
        });
        if (groups['主要世界书'] && groups['主要世界书'].length > 0) renderGroup('主要世界书', groups['主要世界书']);

        // Old-style global settings: append directly to container, no negative margin
        const config = Actions.getGlobalConfig();
        const settingsDiv = document.createElement('div');
        settingsDiv.className = 'wb-manage-settings';
        settingsDiv.innerHTML = `
            <div class="wb-setting-row">
                <div>
                    <div class="wb-setting-label">联级删除主要世界书</div>
                    <div class="wb-setting-desc">删除角色卡时，询问是否也删除其绑定的主要世界书</div>
                </div>
                <div class="wb-ctrl-group">
                    <label class="wb-switch"><input type="checkbox" id="wb-setting-del-wb" ${config.deleteWbWithChar ? 'checked' : ''}><span class="wb-slider purple"></span></label>
                </div>
            </div>`;
        container.appendChild(settingsDiv);

        // 绑定事件
        settingsDiv.querySelector('#wb-setting-del-wb').onchange = async (e) => {
            await Actions.saveGlobalConfig({ deleteWbWithChar: e.target.checked });
        };

        // 如果在重建时本身就带有搜索词，立刻执行一遍快速隐藏
        if (term) {
            container.querySelectorAll('.wb-group').forEach(groupDiv => {
                let visibleCount = 0;
                groupDiv.querySelectorAll('.wb-manage-card').forEach(card => {
                    const searchText = card.dataset.searchText || '';
                    const match = searchText.includes(term);
                    card.style.display = match ? '' : 'none';
                    if (match) visibleCount++;
                });
                groupDiv.style.display = visibleCount > 0 ? '' : 'none';
                const countEl = groupDiv.querySelector('.wb-group-count');
                if (countEl) countEl.textContent = visibleCount;
            });
        }
    },

    applyCustomDropdown(selectId) {
        const originalSelect = document.getElementById(selectId);
        if (!originalSelect) return;
        let trigger = document.getElementById(`wb-trigger-${selectId}`);
        if (originalSelect.style.display !== 'none') {
            originalSelect.style.display = 'none';
            if (trigger) trigger.remove();
            trigger = document.createElement('div');
            trigger.id = `wb-trigger-${selectId}`;
            trigger.className = 'wb-gr-trigger';
            originalSelect.parentNode.insertBefore(trigger, originalSelect.nextSibling);
            trigger.onclick = (e) => { e.stopPropagation(); this.toggleCustomDropdown(selectId, trigger); };
        }
        const update = () => {
            const selectedOpt = originalSelect.options[originalSelect.selectedIndex];
            const label = document.createElement('span');
            label.className = 'wb-gr-trigger-caption';
            label.textContent = selectedOpt?.text ?? '请选择…';
            trigger.replaceChildren(label);
        };
        update();
        originalSelect.addEventListener('change', update);
    },

    toggleCustomDropdown(selectId, triggerElem) {
        const existing = document.getElementById('wb-active-dropdown');
        if (existing) {
            const isSame = existing.dataset.source === selectId;
            existing.remove();
            if (isSame) return;
        }
        const originalSelect = document.getElementById(selectId);
        const dropdown = document.createElement('div');
        dropdown.id = 'wb-active-dropdown';
        dropdown.className = 'wb-gr-dropdown show';
        dropdown.dataset.source = selectId;

        // 判断是否为位置选择器（位置选择器不需要搜索框和标签筛选）
        const isPositionSelector = selectId.startsWith('wb-pos-');

        let searchBox, searchInput, matchesTag;

        // 只有非位置选择器才显示搜索框和标签筛选
        if (!isPositionSelector) {
            searchBox = document.createElement('div');
            searchBox.className = 'wb-gr-search-box';
            searchBox.style.position = 'relative';
            searchInput = document.createElement('input');
            searchInput.type = 'search';
            searchInput.className = 'wb-gr-search-input';
            searchInput.placeholder = '搜索世界书';
            searchInput.setAttribute('aria-label', '搜索世界书');
            searchInput.onclick = (e) => e.stopPropagation();
            searchBox.appendChild(searchInput);
            matchesTag = this.attachTagFilter(searchBox, 'gr', () => applyFilters());
        }

        const optionsContainer = document.createElement('div');
        optionsContainer.className = 'wb-gr-options-container';

        const applyFilters = () => {
            if (!searchInput) return;
            const term = searchInput.value.toLowerCase();
            optionsContainer.querySelectorAll('.wb-gr-option').forEach(o => {
                const textMatch = o.textContent.toLowerCase().includes(term);
                o.classList.toggle('hidden', !(textMatch && matchesTag(o.dataset.value)));
            });
        };

        const createOption = (optNode) => {
            const div = document.createElement('div');
            div.className = 'wb-gr-option';
            div.textContent = optNode.text;
            div.dataset.value = optNode.value;
            if (optNode.selected) div.classList.add('selected');
            div.onclick = (e) => {
                e.stopPropagation();
                originalSelect.value = optNode.value;
                originalSelect.dispatchEvent(new Event('change', { bubbles: true }));
                dropdown.remove();
            };
            optionsContainer.appendChild(div);
        };

        Array.from(originalSelect.children).forEach(child => {
            if (child.tagName === 'OPTGROUP') {
                const label = document.createElement('div');
                label.className = 'wb-gr-group-label';
                label.textContent = child.label;
                optionsContainer.appendChild(label);
                Array.from(child.children).forEach(createOption);
            } else if (child.tagName === 'OPTION') createOption(child);
        });

        // 只有非位置选择器才显示搜索框
        if (searchBox) {
            dropdown.appendChild(searchBox);
        }
        dropdown.appendChild(optionsContainer);
        document.body.appendChild(dropdown);

        const events = new AbortController();
        const remove = dropdown.remove.bind(dropdown);
        dropdown.remove = () => {
            events.abort();
            document.getElementById('wb-gr-tag-menu-overlay')?.remove(false);
            remove();
        };
        this.trackBookDropdown(dropdown, triggerElem, dropdown.remove, events.signal);

        // 只有非位置选择器才设置搜索输入事件
        if (searchInput) {
            // 不自动聚焦搜索框，避免移动端弹出虚拟键盘
            // const isTouchDevice = window.matchMedia('(pointer: coarse)').matches;
            // if (!isTouchDevice) searchInput.focus();

            searchInput.oninput = applyFilters;
            applyFilters();
        }

        document.addEventListener('pointerdown', event => {
            if (!dropdown.contains(event.target) && !triggerElem.contains(event.target)
                && !event.target.closest('.wb-tag-menu, .wb-action-dialog')) {
                dropdown.remove();
            }
        }, { capture: true, signal: events.signal });
    },

    openSortingModal() {
        document.getElementById('btn-group-sort')?.blur();
        if (!STATE.currentBookName) return toastr.warning("请先选择一本世界书");

        const groups = {};
        const groupKeys = [];
        const priorityMap = {
            'before_character_definition': 10, 'after_character_definition': 20,
            'before_author_note': 30, 'after_author_note': 40,
            'at_depth': 50, 'before_example_messages': 60, 'after_example_messages': 70
        };
        const typeLabels = {
            'before_character_definition': '角色定义之前', 'after_character_definition': '角色定义之后',
            'before_example_messages': '示例消息之前', 'after_example_messages': '示例消息之后',
            'before_author_note': '作者注释之前', 'after_author_note': '作者注释之后', 'at_depth': '@D'
        };

        const sortedEntries = [...STATE.entries].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        sortedEntries.forEach(entry => {
            const posInt = typeof entry.position === 'number' ? entry.position : 1;
            const posStr = WI_POSITION_MAP[posInt] || 'after_character_definition';
            let key = posStr === 'at_depth' ? `at_depth_${entry.depth ?? 0}` : posStr;
            let label = posStr === 'at_depth' ? `@D ${entry.depth ?? 0}` : (typeLabels[key] || key);
            const rawType = posStr;
            const depthVal = entry.depth ?? 0;

            if (!groups[key]) {
                groups[key] = { label, items: [], rawType, depthVal };
                groupKeys.push(key);
            }
            groups[key].items.push(entry);
        });

        groupKeys.sort((keyA, keyB) => {
            const gA = groups[keyA];
            const gB = groups[keyB];
            const pA = priorityMap[gA.rawType] ?? 999;
            const pB = priorityMap[gB.rawType] ?? 999;
            if (pA !== pB) return pA - pB;
            if (gA.rawType === 'at_depth') return gB.depthVal - gA.depthVal;
            return 0;
        });

        const overlay = document.createElement('div');
        overlay.className = 'wb-sort-modal-overlay';
        overlay.innerHTML = `<div class="wb-sort-modal" role="dialog" aria-modal="true" aria-labelledby="wb-sort-title"><div class="wb-sort-header"><span id="wb-sort-title"><i class="fa-solid fa-arrow-down-9-1" aria-hidden="true"></i> 分组排序管理</span><button class="wb-dialog-icon" type="button" id="wb-sort-close" aria-label="关闭"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div><div class="wb-sort-body" id="wb-sort-body"></div><div class="wb-sort-footer wb-dialog-actions" style="display:flex; justify-content:center; gap:15px;"><button class="wb-btn-rect" id="wb-sort-cancel" style="font-size:0.9em;padding:8px 20px; background:#fff; color:#000; border:1px solid #e5e7eb;">取消</button><button class="wb-btn-rect" id="wb-sort-save" style="font-size:0.9em;padding:8px 20px">保存</button></div></div>`;
        document.body.appendChild(overlay);

        const bodyEl = overlay.querySelector('#wb-sort-body');
        const isDark = () => document.body.getAttribute('data-theme') === 'dark';
        const getBg = (i) => isDark() ? `hsl(${(i * 137.5) % 360}, 20%, 18%)` : `hsl(${(i * 137.5) % 360}, 70%, 95%)`;
        const getBdr = (i) => isDark() ? `hsl(${(i * 137.5) % 360}, 40%, 28%)` : `hsl(${(i * 137.5) % 360}, 60%, 80%)`;
        const getTxt = (i) => isDark() ? `hsl(${(i * 137.5) % 360}, 80%, 85%)` : `hsl(${(i * 137.5) % 360}, 80%, 30%)`;

        groupKeys.forEach((key, i) => {
            const group = groups[key];
            const container = document.createElement('div');
            container.className = 'wb-sort-group-container';
            container.style.backgroundColor = getBg(i);
            container.style.borderColor = getBdr(i);

            container.innerHTML = `
                <div class="wb-sort-group-title" style="color:${getTxt(i)}"><span>${group.label} <span style="font-weight:normal;font-size:0.8em;opacity:0.8">(${group.items.length})</span></span><i class="fa-solid fa-chevron-down wb-sort-arrow"></i></div>
                <div class="wb-sort-group-list" data-group-key="${key}"></div>`;

            const titleEl = container.querySelector('.wb-sort-group-title');
            const listEl = container.querySelector('.wb-sort-group-list');

            titleEl.onclick = () => {
                const isCollapsed = listEl.classList.contains('collapsed');
                if (isCollapsed) { listEl.classList.remove('collapsed'); titleEl.classList.remove('collapsed'); } 
                else { listEl.classList.add('collapsed'); titleEl.classList.add('collapsed'); }
            };

            const itemsHtml = group.items.map(entry => {
                const safeTitle = (entry.comment || '无标题').replace(/&/g, '&amp;').replace(/</g, '&lt;');
                return `
                <div class="wb-sort-item" data-uid="${entry.uid}" data-group="${key}" draggable="true">
                    <div class="wb-sort-item-order">${entry.order ?? 0}</div>
                    <div style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:none;">${safeTitle}</div>
                    <div class="wb-sort-handle"><i class="fa-solid fa-bars" style="color:#ccc; pointer-events:none;"></i></div>
                </div>`;
            }).join('');

            listEl.innerHTML = itemsHtml;
            this.initSortableGroup(listEl, key);
            bodyEl.appendChild(container);
        });

        overlay.querySelector('#wb-sort-close').onclick = () => overlay.remove();
        overlay.querySelector('#wb-sort-cancel').onclick = () => overlay.remove();
        const saveButton = overlay.querySelector('#wb-sort-save');
        saveButton.onclick = async () => {
            saveButton.disabled = true;
            try {
                Actions.queueEntrySave();
                await Actions.flushPendingSave();
                Actions.sortByPriority();
                overlay.remove();
            } catch (error) {
                toastr.error(`保存分组排序失败。${error.message}。可再次保存以重试。`);
            } finally {
                saveButton.disabled = false;
            }
        };
    },

    initSortableGroup(listEl, groupKey) {
        const updateOrder = () => {
            // 预建 uid 映射，避免每个条目都做一次全表 find（O(n²)）
            const byUid = new Map(STATE.entries.map(e => [e.uid, e]));
            [...listEl.querySelectorAll('.wb-sort-item')].forEach((el, idx) => {
                const newOrder = idx + 1;
                el.querySelector('.wb-sort-item-order').textContent = newOrder;
                const entry = byUid.get(Number(el.dataset.uid));
                if (entry) { entry.order = newOrder; }
            });
        };

        listEl.addEventListener('dragstart', (e) => {
            const item = e.target.closest('.wb-sort-item');
            if (!item) return;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/uid', item.dataset.uid);
            e.dataTransfer.setData('text/group', groupKey);
            item.classList.add('pc-dragging');
        });

        listEl.addEventListener('dragend', (e) => {
            const item = e.target.closest('.wb-sort-item');
            if (item) item.classList.remove('pc-dragging');
            updateOrder();
        });

        listEl.addEventListener('dragover', (e) => {
            e.preventDefault(); 
            const dragging = listEl.querySelector('.pc-dragging');
            if (!dragging) return;
            const siblings = [...listEl.querySelectorAll('.wb-sort-item:not(.pc-dragging)')];
            const next = siblings.find(s => {
                const rect = s.getBoundingClientRect();
                return e.clientY <= rect.top + rect.height / 2;
            });
            listEl.insertBefore(dragging, next);
        });

        let touchItem = null;
        let touchTimer = null;
        let startX = 0, startY = 0;
        const TOUCH_TOLERANCE = 10;
        let rAF = null; 

        listEl.addEventListener('touchstart', (e) => {
            const handle = e.target.closest('.wb-sort-handle');
            if (!handle) return;
            e.preventDefault();
            const item = handle.closest('.wb-sort-item');
            if (!item) return;
            const touch = e.touches[0];
            startX = touch.clientX;
            startY = touch.clientY;
            touchItem = item;
            touchTimer = setTimeout(() => {
                if (touchItem) {
                    touchItem.classList.add('mobile-dragging');
                    if (navigator.vibrate) navigator.vibrate(50);
                    document.body.style.overflow = 'hidden'; 
                }
            }, 150);
        }, { passive: false });

        listEl.addEventListener('touchmove', (e) => {
            if (!touchItem) return;
            const touch = e.touches[0];
            if (!touchItem.classList.contains('mobile-dragging')) {
                const diffX = Math.abs(touch.clientX - startX);
                const diffY = Math.abs(touch.clientY - startY);
                if (diffX > TOUCH_TOLERANCE || diffY > TOUCH_TOLERANCE) {
                    clearTimeout(touchTimer);
                    touchItem = null;
                }
                return;
            }
            e.preventDefault();
            if (rAF) return;
            rAF = requestAnimationFrame(() => {
                rAF = null; 
                const target = document.elementFromPoint(touch.clientX, touch.clientY);
                if (!target) return;
                const swapItem = target.closest('.wb-sort-item');
                if (swapItem && swapItem !== touchItem && listEl.contains(swapItem)) {
                    const rect = swapItem.getBoundingClientRect();
                    const next = (touch.clientY - rect.top) / rect.height > 0.5;
                    const sibling = next ? swapItem.nextSibling : swapItem;
                    if (sibling !== touchItem && sibling !== touchItem.nextSibling) listEl.insertBefore(touchItem, sibling);
                }
            });
        }, { passive: false });

        const endDrag = () => {
            if (touchTimer) clearTimeout(touchTimer);
            if (touchItem) {
                touchItem.classList.remove('mobile-dragging');
                touchItem = null;
                document.body.style.overflow = ''; 
                updateOrder();
            }
        };

        listEl.addEventListener('touchend', endDrag);
        listEl.addEventListener('touchcancel', endDrag);
    },

    openAnalysisModal() {
        if (!STATE.currentBookName) return toastr.warning("请先选择一本世界书");

        let showAll = false;
        const overlay = document.createElement('div');
        overlay.className = 'wb-sort-modal-overlay';
        overlay.innerHTML = `
            <div class="wb-sort-modal" id="wb-analysis-box" role="dialog" aria-modal="true" aria-labelledby="wb-analysis-title" style="width:550px; height:auto;">
                <div class="wb-sort-header">
                    <span class="wb-analysis-heading"><i class="fa-solid fa-chart-pie" aria-hidden="true"></i><span id="wb-analysis-title"></span></span>
                    <div class="wb-dialog-actions">
                        <button class="wb-dialog-icon wb-action-icon" id="wb-analysis-toggle" type="button" aria-label="切换：仅已启用或所有条目" title="切换：仅已启用 / 所有条目"><i class="fa-solid fa-repeat" aria-hidden="true"></i></button>
                        <button class="wb-dialog-icon wb-close-modal" type="button" aria-label="关闭"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                    </div>
                </div>
                <div class="wb-sort-body" style="padding:0;"><div id="wb-analysis-content" class="wb-stats-container"></div></div>
            </div>`;
        document.body.appendChild(overlay);
        this.setupModalPositioning(overlay.querySelector('#wb-analysis-box'), overlay);

        const render = () => {
            const sourceEntries = STATE.entries;
            const targetEntries = showAll ? sourceEntries : sourceEntries.filter(e => e.disable === false);
            const titleEl = overlay.querySelector('#wb-analysis-title');
            const scope = document.createElement('small');
            scope.textContent = showAll ? '（所有条目）' : '（仅已启用）';
            titleEl.replaceChildren(document.createTextNode(STATE.currentBookName), scope);

            if (targetEntries.length === 0) {
                overlay.querySelector('#wb-analysis-content').innerHTML = `<div style="text-align:center; color:#9ca3af; padding:40px;">暂无数据</div>`;
                return;
            }

            // 统计所有条目的tokens（用于右上角显示）
            let allEnabledTokens = 0, allDisabledTokens = 0;
            sourceEntries.forEach(entry => {
                const t = Actions.getTokenCount(entry.content);
                if (entry.disable) { allDisabledTokens += t; } else { allEnabledTokens += t; }
            });

            let blueTokens = 0, greenTokens = 0, blueCount = 0, greenCount = 0;
            const rankList = [];

            targetEntries.forEach(entry => {
                const t = Actions.getTokenCount(entry.content);
                const isBlue = !!entry.constant;
                const isDisabled = !!entry.disable;
                if (isBlue) { blueTokens += t; blueCount++; } else { greenTokens += t; greenCount++; }
                rankList.push({ name: entry.comment || '未命名', tokens: t, isBlue: isBlue, isDisabled: isDisabled, uid: entry.uid });
            });

            const totalTokens = blueTokens + greenTokens;
            const totalCount = blueCount + greenCount;
            const bluePercent = totalTokens > 0 ? (blueTokens / totalTokens * 100).toFixed(1) : 0;
            const greenPercent = totalTokens > 0 ? (greenTokens / totalTokens * 100).toFixed(1) : 0;
            const blueCountPercent = totalCount > 0 ? (blueCount / totalCount * 100).toFixed(1) : 0;
            const greenCountPercent = totalCount > 0 ? (greenCount / totalCount * 100).toFixed(1) : 0;

            rankList.sort((a, b) => {
                if (a.isBlue !== b.isBlue) return a.isBlue ? -1 : 1; 
                return b.tokens - a.tokens; 
            });

            // 右上角显示的总 tokens：根据 showAll 状态决定显示已启用还是全部
            const displayTotalTokens = showAll ? (allEnabledTokens + allDisabledTokens) : allEnabledTokens;

            const progressHtml = `
                <div class="wb-stats-row">
                    <div class="wb-stats-label"><span>Token 占比</span><span class="wb-stats-total">${displayTotalTokens}</span></div>
                    <div class="wb-progress-bar">
                        <div class="wb-bar-seg wb-bg-blue" style="width:${bluePercent}%">${blueTokens > 0 ? blueTokens : ''}</div>
                        <div class="wb-bar-seg wb-bg-green" style="width:${greenPercent}%">${greenTokens > 0 ? greenTokens : ''}</div>
                    </div>
                    <div class="wb-bar-legend">
                        <span><span class="wb-legend-dot wb-dot-blue"></span>蓝灯: ${bluePercent}%</span>
                        <span><span class="wb-legend-dot wb-dot-green"></span>绿灯: ${greenPercent}%</span>
                    </div>
                </div>`;

            const pieGradient = `conic-gradient(#3b82f6 0% ${blueCountPercent}%, #22c55e ${blueCountPercent}% 100%)`;
            const pieHtml = `
                <div class="wb-pie-row">
                    <div class="wb-pie-chart" style="background: ${pieGradient};"></div>
                    <div class="wb-pie-legend">
                        <div class="wb-pie-legend-item"><span class="wb-legend-dot wb-dot-blue"></span> 蓝灯条目: <strong>${blueCount}</strong> <span style="font-size:0.9em;color:#6b7280;margin-left:4px">(${blueCountPercent}%)</span></div>
                        <div class="wb-pie-legend-item"><span class="wb-legend-dot wb-dot-green"></span> 绿灯条目: <strong>${greenCount}</strong> <span style="font-size:0.9em;color:#6b7280;margin-left:4px">(${greenCountPercent}%)</span></div>
                        <div class="wb-pie-sub">共 ${totalCount} 条</div>
                    </div>
                </div>`;

            let rankHtmlItems = '';
            rankList.forEach(item => {
                const percent = totalTokens > 0 ? (item.tokens / totalTokens * 100).toFixed(1) : 0;
                const isDark = document.body.getAttribute('data-theme') === 'dark';
                let barColor, trackColor;
                if (isDark) {
                    barColor = item.isBlue ? 'rgba(59, 130, 246, 0.25)' : 'rgba(34, 197, 94, 0.25)';
                    trackColor = '#2b2b2b'; 
                } else {
                    barColor = item.isBlue ? '#dbeafe' : '#dcfce7';
                    trackColor = '#f8fafc';
                }
                const bgStyle = `background: linear-gradient(to right, ${barColor} ${percent}%, ${trackColor} ${percent}%);`;
                const disabledStyle = item.isDisabled ? 'font-style:italic; text-decoration:underline;' : '';

                rankHtmlItems += `
                    <div class="wb-rank-pill" style="${bgStyle}">
                        <div class="wb-rank-pill-name" title="${item.name}" style="${disabledStyle}">${item.name}</div><div class="wb-rank-pill-val" style="${disabledStyle}">${item.tokens}</div>
                    </div>`;
            });

            // 右下角显示：根据 showAll 状态决定显示格式
            const displayRankTotal = showAll
                ? `${allEnabledTokens} + <span style="font-style:italic;">${allDisabledTokens}</span>`
                : `${allEnabledTokens}`;

            const rankHtml = `
                <div class="wb-stats-row" style="flex:1; min-height:0;">
                    <div class="wb-stats-label"><span>Token 排行 (蓝前绿后)</span><span class="wb-stats-total">${displayRankTotal}</span></div>
                    <div class="wb-rank-list">${rankHtmlItems}</div>
                </div>`;

            overlay.querySelector('#wb-analysis-content').innerHTML = progressHtml + pieHtml + rankHtml;
        };

        const toggleBtn = overlay.querySelector('#wb-analysis-toggle');
        toggleBtn.onclick = () => { showAll = !showAll; render(); };
        overlay.querySelector('.wb-close-modal').onclick = () => overlay.remove();
        overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };

        render();
    },

    openLogViewerModal() {
        const escapeHtml = (str) => (str || '').replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
        })[m]);

        const overlay = document.createElement('div');
        overlay.className = 'wb-sort-modal-overlay';
        overlay.innerHTML = `
            <div class="wb-sort-modal wb-log-dialog" role="dialog" aria-modal="true" aria-labelledby="wb-log-title" style="width:700px;">
                <div class="wb-sort-header">
                    <span id="wb-log-title"><i class="fa-solid fa-file-lines" aria-hidden="true"></i> 插件日志</span>
                    <div class="wb-dialog-actions wb-log-controls">
                        <button id="btn-copy-logs" class="wb-btn-rect" style="font-size:0.9em;padding:6px 15px; background:#fff; color:#374151; border:1px solid #d1d5db;">复制</button>
                        <button id="btn-download-logs" class="wb-btn-rect" style="font-size:0.9em;padding:6px 15px; background:#fff; color:#374151; border:1px solid #d1d5db;">下载</button>
                        <button class="wb-dialog-icon wb-close-modal" type="button" aria-label="关闭"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                    </div>
                </div>
                <div class="wb-sort-body" style="padding:0;">
                    <div class="wb-log-filters" style="display:flex; gap:15px; padding:10px; background:rgba(0,0,0,0.05); border-bottom:1px solid var(--SmartThemeBorderColor);">
                        <label style="cursor:pointer; display:flex; align-items:center; gap:5px;"><input type="radio" name="log-level" value="all" checked> 全部</label>
                        <label style="cursor:pointer; display:flex; align-items:center; gap:5px;"><input type="radio" name="log-level" value="info"> 信息</label>
                        <label style="cursor:pointer; display:flex; align-items:center; gap:5px;"><input type="radio" name="log-level" value="warn"> 警告</label>
                        <label style="cursor:pointer; display:flex; align-items:center; gap:5px;"><input type="radio" name="log-level" value="error"> 错误</label>
                    </div>
                    <div class="wb-log-list" style="flex:1; overflow-y:auto; padding:10px; background:#fff;"></div>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        this.setupModalPositioning(overlay.querySelector('.wb-sort-modal'), overlay);

        const logListEl = overlay.querySelector('.wb-log-list');
        const levelRadios = overlay.querySelectorAll('input[name="log-level"]');

        const renderLogs = (filterLevel) => {
            const logs = logger.getLogs(filterLevel === 'all' ? null : filterLevel);
            logListEl.innerHTML = '';
            if (logs.length === 0) {
                logListEl.innerHTML = '<div style="text-align:center; color:#9ca3af; padding:20px;">暂无日志</div>';
                return;
            }
            logs.forEach(log => {
                const entry = document.createElement('div');
                entry.style.padding = '6px 10px';
                entry.style.borderBottom = '1px solid #f3f4f6';
                entry.style.fontSize = '0.9em';
                entry.style.fontFamily = 'monospace';
                let levelColor = '#000';
                if (log.level === 'error') levelColor = '#ef4444';
                else if (log.level === 'warn') levelColor = '#f59e0b';
                else if (log.level === 'info') levelColor = '#3b82f6';
                else if (log.level === 'debug') levelColor = '#6b7280';

                let displayMsg = log.message;
                if (log.args && log.args.length > 0) {
                    displayMsg += ' ' + log.args.map(arg =>
                        typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
                    ).join(' ');
                }

                entry.innerHTML = `<span style="color:#9ca3af; margin-right:8px;">${log.timestamp}</span><span style="color:${levelColor}; font-weight:bold; margin-right:8px;">[${log.level.toUpperCase()}]</span><span>${escapeHtml(displayMsg)}</span>`;
                logListEl.appendChild(entry);
            });
        };

        // Initial render
        renderLogs('all');

        // Filter change
        levelRadios.forEach(radio => {
            radio.addEventListener('change', (e) => {
                if (e.target.checked) renderLogs(e.target.value);
            });
        });

        // Copy button
        overlay.querySelector('#btn-copy-logs').onclick = () => {
            const filterLevel = overlay.querySelector('input[name="log-level"]:checked').value;
            const logs = logger.getLogs(filterLevel === 'all' ? null : filterLevel);
            const text = logs.map(log => {
                let line = `[${log.timestamp}] [${log.level.toUpperCase()}] ${log.message}`;
                if (log.args && log.args.length > 0) {
                    line += ' ' + log.args.map(arg =>
                        typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
                    ).join(' ');
                }
                return line;
            }).join('\n');
            navigator.clipboard.writeText(text).then(() => toastr.success('日志已复制到剪贴板')).catch(err => toastr.error('复制失败: ' + err));
        };

        // Download button
        overlay.querySelector('#btn-download-logs').onclick = () => {
            const filterLevel = overlay.querySelector('input[name="log-level"]:checked').value;
            const logs = logger.getLogs(filterLevel === 'all' ? null : filterLevel);
            const text = logs.map(log => {
                let line = `[${log.timestamp}] [${log.level.toUpperCase()}] ${log.message}`;
                if (log.args && log.args.length > 0) {
                    line += ' ' + log.args.map(arg =>
                        typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
                    ).join(' ');
                }
                return line;
            }).join('\n');
            const blob = new Blob([text], { type: 'text/plain' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `worldbook_logs_${new Date().toISOString().slice(0,19).replace(/[:T]/g, '_')}.txt`;
            a.click();
            URL.revokeObjectURL(url);
            toastr.success('日志已下载');
        };

        // Close handlers
        overlay.querySelector('.wb-close-modal').onclick = () => overlay.remove();
        overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
    },

    openWarningListModal() {
        const warnings = this.getWarningList();
        if (warnings.length === 0) return toastr.info("没有警告条目");

        const escapeHtml = (str) => (str || '').replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
        })[m]);

        const overlay = document.createElement('div');
        overlay.className = 'wb-sort-modal-overlay';

        let listHtml = '';
        warnings.forEach(entry => {
            listHtml += `
            <div class="wb-warning-item" data-uid="${entry.uid}">
                <div class="wb-warning-item-info">
                    <div class="wb-warning-icon">
                        <i class="fa-solid fa-circle-exclamation"></i>
                    </div>
                    <div class="wb-warning-item-content">
                        <span class="wb-warning-item-name">${escapeHtml(entry.comment) || '未命名条目'}</span>
                    </div>
                </div>
                <button class="wb-warning-item-action" data-edit="${entry.uid}" type="button" title="编辑">
                    <i class="fa-solid fa-pen-to-square"></i>
                </button>
            </div>`;
        });

        overlay.innerHTML = `
            <div class="wb-warning-modal">
                <div class="wb-warning-header">
                    <div class="wb-warning-title">
                        <i class="fa-solid fa-triangle-exclamation"></i>
                        <span>关键词缺失警告</span>
                        <span class="wb-warning-badge">${warnings.length}</span>
                    </div>
                    <button class="wb-warning-close" aria-label="关闭">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
                <div class="wb-warning-body">
                    <div class="wb-warning-alert">
                        <i class="fa-solid fa-circle-info"></i>
                        <span>这些绿灯条目已启用但未设置关键词，在聊天中永远不会被触发。您可以点击编辑按钮为每个条目添加关键词。</span>
                    </div>
                    <div class="wb-warning-list">
                        ${listHtml}
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);
        this.setupModalPositioning(overlay.querySelector('.wb-warning-modal'), overlay);

        overlay.addEventListener('click', (e) => {
            const button = e.target.closest('[data-edit]');
            if (button) {
                const entry = STATE.entries.find(en => String(en.uid) === button.dataset.edit);
                if (entry) {
                    openEntryEditor(entry);
                    overlay.remove();
                }
            }
        });

        overlay.querySelector('.wb-warning-close').onclick = () => overlay.remove();
        overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
    },

    openExcludeRecursionModal() {
        const badEntries = this.getExcludeRecursionWarningList();
        if (badEntries.length === 0) return toastr.info("没有需要修复的条目");

        const escapeHtml = (str) => (str || '').replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
        })[m]);

        const overlay = document.createElement('div');
        overlay.className = 'wb-sort-modal-overlay';

        let listHtml = '';
        badEntries.forEach(entry => {
            listHtml += `
            <div class="wb-warning-item" data-uid="${entry.uid}">
                <div class="wb-warning-item-info">
                    <div class="wb-warning-icon">
                        <i class="fa-solid fa-triangle-exclamation"></i>
                    </div>
                    <div class="wb-warning-item-content">
                        <span class="wb-warning-item-name">${escapeHtml(entry.comment) || '未命名条目'}</span>
                    </div>
                </div>
            </div>`;
        });

        overlay.innerHTML = `
            <div class="wb-warning-modal wb-warning-modal-warm">
                <div class="wb-warning-header">
                    <div class="wb-warning-title">
                        <i class="fa-solid fa-triangle-exclamation"></i>
                        <span>不可递归警告</span>
                        <span class="wb-warning-badge">${badEntries.length}</span>
                    </div>
                    <button class="wb-warning-close" aria-label="关闭">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
                <div class="wb-warning-body">
                    <div class="wb-warning-alert">
                        <i class="fa-solid fa-shield-halved"></i>
                        <span>以下这些绿灯条目未启用「不可递归」，可能会被世界书的其他条目始终激活触发。</span>
                    </div>
                    <div class="wb-warning-list">
                        ${listHtml}
                    </div>
                </div>
                <div class="wb-warning-footer">
                    <button class="wb-warning-btn-primary" id="btn-ers-fix-all">
                        <i class="fa-solid fa-check"></i>
                        <span>一键启用不可递归</span>
                    </button>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);
        this.setupModalPositioning(overlay.querySelector('.wb-warning-modal'), overlay);

        const fixAllBtn = overlay.querySelector('#btn-ers-fix-all');
        fixAllBtn.onclick = async () => {
            const bookName = STATE.currentBookName;
            if (!await confirmAction({ title: '批量设为不可递归', message: `将「${bookName}」中的 ${badEntries.length} 个条目设为不可递归。`, confirmLabel: '应用设置' })) return;
            if (bookName !== STATE.currentBookName) return;
            try {
                await Actions.batchSetExcludeRecursion(badEntries.map(e => e.uid));
                toastr.success('已批量更新');
                overlay.remove();
                this.renderGlobalStats();
                badEntries.forEach(e => this.updateCardStatus(e.uid));
            } catch (e) {
                toastr.error('批量更新失败: ' + e.message);
            }
        };

        overlay.querySelector('.wb-warning-close').onclick = () => overlay.remove();
        overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
    },

    async openContextPreviewModal() {
        if (!STATE.currentBookName) return toastr.warning("请先选择一本世界书");

        const loadingToast = toastr.info("正在分析上下文...", "请稍候", { timeOut: 0, extendedTimeOut: 0 });

        try {
            const context = getContext();
            const charId = context.characterId;
            const charData = context.characters[charId] || {};
            let fullText = (charData.description || '') + '\n' + (charData.persona || '') + '\n';
            const chat = context.chat || [];
            const recentChat = chat.slice(-30);
            fullText += recentChat.map(c => (c.name || '') + ': ' + (c.mes || '')).join('\n');
            const searchContext = fullText.toLowerCase();

            let activatedEntries = STATE.entries.filter(entry => {
                if (entry.disable) return false;
                if (entry.constant) return true;
                if (!entry.key || entry.key.length === 0) return false;
                return entry.key.some(k => {
                    const keyStr = String(k).trim();
                    if (!keyStr) return false;
                    if (keyStr.startsWith('/') && keyStr.endsWith('/') && keyStr.length > 2) {
                        try {
                            const regexBody = keyStr.substring(1, keyStr.lastIndexOf('/'));
                            const flags = keyStr.substring(keyStr.lastIndexOf('/') + 1) + 'i';
                            const regex = new RegExp(regexBody, flags);
                            return regex.test(fullText);
                        } catch (e) { return false; }
                    } else {
                        return searchContext.includes(keyStr.toLowerCase());
                    }
                });
            });

            toastr.clear(loadingToast);

            Actions.sortEntries(activatedEntries);

            let sidebarHtml = '';
            let contentHtml = '';
            const originalContentMap = new Map();

            const posMapping = {
                0: '角色定义之前', 1: '角色定义之后', 2: 'AN 之前', 3: 'AN 之后',
                4: '@D', 5: '示例消息之前', 6: '示例消息之后'
            };

            if (activatedEntries.length === 0) {
                sidebarHtml = `<div style="padding:20px 15px;color:#9ca3af;text-align:center;font-size:0.9em;">无激活条目</div>`;
                contentHtml = `
                    <div style="display:flex;height:100%;align-items:center;justify-content:center;color:#9ca3af;flex-direction:column">
                        <i class="fa-solid fa-ghost" style="font-size:3em;margin-bottom:15px;opacity:0.5"></i>
                        <div>当前上下文未激活任何条目</div>
                    </div>`;
            } else {
                activatedEntries.forEach((entry, idx) => {
                    const title = entry.comment || (entry.key && entry.key.length ? entry.key[0] : `Entry #${entry.uid}`);
                    const isConstant = !!entry.constant;
                    const itemTypeClass = isConstant ? 'type-blue' : 'type-green';
                    const barColorClass = isConstant ? 'wb-bar-blue' : 'wb-bar-green';

                    let posVal = typeof entry.position === 'number' ? entry.position : 1;
                    let posText = posMapping[posVal] || '未知位置';
                    if (posVal === 4) posText = `@D ${entry.depth ?? 4}`;

                    const typeLabel = isConstant ? '蓝灯' : '绿灯';
                    const orderVal = entry.order ?? 0;
                    const tooltipText = `${typeLabel} ${posText} ${orderVal}`;
                    const colorMode = isConstant ? 'blue' : 'green';

                    const rawContent = (entry.content || '').replace(/</g, '&lt;');
                    originalContentMap.set(`ctx-block-${idx}`, { title, content: rawContent });

                    sidebarHtml += `
                        <div class="wb-ctx-sidebar-item ${itemTypeClass}" data-target="ctx-block-${idx}" id="sidebar-item-${idx}" title="${tooltipText}" data-color-mode="${colorMode}">
                            <div class="wb-ctx-bar ${barColorClass}"></div>
                            <div class="wb-ctx-info"><span class="wb-ctx-name">${title}</span></div>
                        </div>`;

                    contentHtml += `
                        <div id="ctx-block-${idx}" class="wb-ctx-block" data-idx="${idx}">
                            <div class="wb-ctx-block-title">
                                <span class="title-text">${title}</span>
                                <span style="font-size:0.8em; font-weight:normal; color:#9ca3af; margin-left:auto; font-family: 'Segoe UI', sans-serif;">${posText}</span>
                            </div>
                            <div class="wb-ctx-block-content">${rawContent}</div>
                        </div>`;
                });
            }

            const overlay = document.createElement('div');
            overlay.className = 'wb-sort-modal-overlay';
            overlay.style.zIndex = '22000';

            const storedSidebar = localStorage.getItem('wb_ctx_sidebar_collapsed');
            const isSidebarCollapsed = storedSidebar === null ? window.matchMedia('(max-width: 600px)').matches : storedSidebar === 'true';

            overlay.innerHTML = `
                <div class="wb-sort-modal wb-context-dialog" role="dialog" aria-modal="true" aria-labelledby="wb-context-title" style="width:1000px; height:85vh;">
                    <div class="wb-sort-header wb-context-header">
                        <span class="wb-context-title">
                            <button class="wb-dialog-icon" id="wb-ctx-toggle-sidebar" type="button" aria-controls="wb-ctx-sidebar" aria-expanded="${!isSidebarCollapsed}" aria-label="切换侧边栏"><i class="fa-solid fa-align-left" aria-hidden="true"></i></button>
                            <span class="wb-ctx-header-title-text" id="wb-context-title">实际上下文预览</span>
                        </span>
                        <div class="wb-context-controls">
                            <div class="wb-ctx-search-container">
                                <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                                <input type="search" class="wb-ctx-search-input" placeholder="检索关键词..." aria-label="检索上下文关键词">
                                <div class="wb-ctx-nav-controls">
                                    <button class="wb-ctx-nav-btn" id="wb-search-up" type="button" aria-label="上一个匹配" disabled><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>
                                    <button class="wb-ctx-nav-btn" id="wb-search-down" type="button" aria-label="下一个匹配" disabled><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></button>
                                    <div class="wb-ctx-nav-info">0/0</div>
                                </div>
                            </div>
                            <button class="wb-dialog-icon" id="wb-ctx-toggle-clean" type="button" aria-label="切换纯净模式" aria-pressed="false"><i class="fa-solid fa-heading" aria-hidden="true"></i></button>
                        </div>
                        <button class="wb-dialog-icon wb-close-btn" type="button" aria-label="关闭"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                    </div>
                    <div class="wb-ctx-layout-container">
                        <div class="wb-ctx-sidebar-panel ${isSidebarCollapsed ? 'collapsed' : ''}" id="wb-ctx-sidebar">${sidebarHtml}</div>
                        <div class="wb-ctx-viewer-panel" id="wb-ctx-viewer">${contentHtml}</div>
                    </div>
                </div>`;

            document.body.appendChild(overlay);
            this.setupModalPositioning(overlay.querySelector('.wb-sort-modal'), overlay);

            const sidebar = overlay.querySelector('#wb-ctx-sidebar');
            const viewer = overlay.querySelector('#wb-ctx-viewer');
            const sidebarItems = Array.from(sidebar.querySelectorAll('.wb-ctx-sidebar-item'));
            const blocks = Array.from(viewer.querySelectorAll('.wb-ctx-block'));
            const toggleBtn = overlay.querySelector('#wb-ctx-toggle-sidebar');
            const searchInput = overlay.querySelector('.wb-ctx-search-input');
            const navControls = overlay.querySelector('.wb-ctx-nav-controls');
            const navInfo = overlay.querySelector('.wb-ctx-nav-info');
            const btnUp = overlay.querySelector('#wb-search-up');
            const btnDown = overlay.querySelector('#wb-search-down');
            const cleanBtn = overlay.querySelector('#wb-ctx-toggle-clean');

            cleanBtn.onclick = () => {
                viewer.classList.toggle('wb-clean-mode');
                const isClean = viewer.classList.contains('wb-clean-mode');
                cleanBtn.setAttribute('aria-pressed', String(isClean));
                cleanBtn.style.color = isClean ? '#3b82f6' : '#9ca3af';
            };

            toggleBtn.onclick = () => {
                sidebar.classList.toggle('collapsed');
                const isCollapsed = sidebar.classList.contains('collapsed');
                toggleBtn.setAttribute('aria-expanded', String(!isCollapsed));
                toggleBtn.style.color = isCollapsed ? '#d1d5db' : '#6b7280';
                localStorage.setItem('wb_ctx_sidebar_collapsed', isCollapsed);
            };

            const scrollToBlock = (targetId) => {
                const targetEl = viewer.querySelector(`#${targetId}`);
                if (targetEl) {
                    const topPos = targetEl.offsetTop - 20;
                    viewer.scrollTo({ top: topPos, behavior: 'smooth' });
                }
            };

            sidebarItems.forEach(item => {
                item.onclick = () => {
                    sidebarItems.forEach(i => i.classList.remove('active'));
                    item.classList.add('active');
                    scrollToBlock(item.dataset.target);
                };
            });

            let scrollTimeout;
            viewer.addEventListener('scroll', () => {
                if (scrollTimeout) clearTimeout(scrollTimeout);
                scrollTimeout = setTimeout(() => {
                    const viewerTop = viewer.scrollTop;
                    let activeId = null;
                    const visibleBlocks = blocks.filter(b => b.style.display !== 'none');

                    for (let block of visibleBlocks) {
                        if (block.offsetTop <= viewerTop + 100) { activeId = block.id; }
                        else {
                            if (!activeId) activeId = block.id;
                            break;
                        }
                    }

                    if (activeId) {
                        sidebarItems.forEach(i => {
                            if (i.dataset.target === activeId) i.classList.add('active');
                            else i.classList.remove('active');
                        });
                        // 禁用侧边栏自动滚动，避免造成抖动
                    }
                }, 100);
            });
            viewer.dispatchEvent(new Event('scroll'));

            let searchDebounce;
            let currentMatches = []; 
            let currentMatchIndex = -1;

            const updateNavInfo = () => {
                btnUp.disabled = btnDown.disabled = currentMatches.length === 0;
                if (currentMatches.length > 0) {
                    navControls.classList.add('show');
                    navInfo.textContent = `${currentMatchIndex + 1}/${currentMatches.length}`;
                } else {
                    navControls.classList.remove('show');
                    navInfo.textContent = "0/0";
                }
            };

            const jumpToMatch = (index) => {
                if (index < 0 || index >= currentMatches.length) return;
                currentMatchIndex = index;
                currentMatches.forEach(el => el.classList.remove('active'));
                const target = currentMatches[index];
                target.classList.add('active');

                // 修复二：弃用引发抖动的 scrollIntoView，改用安全的相对定位滚动
                let offsetTop = 0;
                let el = target;
                while(el && el !== viewer) {
                    offsetTop += el.offsetTop;
                    el = el.offsetParent;
                }
                const topPos = offsetTop - viewer.offsetHeight / 2 + target.offsetHeight / 2;
                viewer.scrollTo({ top: Math.max(0, topPos), behavior: 'smooth' });

                updateNavInfo();
            };

            searchInput.addEventListener('input', (e) => {
                const term = e.target.value.trim();
                if (searchDebounce) clearTimeout(searchDebounce);
                searchDebounce = setTimeout(() => {
                    currentMatches = [];
                    currentMatchIndex = -1;

                    if (!term) {
                        blocks.forEach(block => {
                            const data = originalContentMap.get(block.id);
                            if (data) {
                                block.querySelector('.wb-ctx-block-content').innerHTML = data.content;
                                block.querySelector('.title-text').innerHTML = data.title;
                            }
                            block.classList.remove('filtered-out');
                        });
                        sidebarItems.forEach(item => item.classList.remove('filtered-out'));
                        updateNavInfo();
                        viewer.dispatchEvent(new Event('scroll'));
                        return;
                    }

                    const regex = new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');

                    blocks.forEach((block, i) => {
                        const data = originalContentMap.get(block.id);
                        if (!data) return;
                        const titleMatch = regex.test(data.title);
                        const contentMatch = regex.test(data.content);
                        const hasMatch = titleMatch || contentMatch;

                        if (hasMatch) {
                            block.classList.remove('filtered-out');
                            sidebarItems[i].classList.remove('filtered-out');
                            if (contentMatch) block.querySelector('.wb-ctx-block-content').innerHTML = data.content.replace(regex, '<span class="wb-search-highlight">$1</span>');
                            else block.querySelector('.wb-ctx-block-content').innerHTML = data.content;

                            if (titleMatch) block.querySelector('.title-text').innerHTML = data.title.replace(regex, '<span class="wb-search-highlight">$1</span>');
                            else block.querySelector('.title-text').innerHTML = data.title;
                        } else {
                            block.classList.add('filtered-out');
                            sidebarItems[i].classList.add('filtered-out');
                        }
                    });

                    currentMatches = Array.from(viewer.querySelectorAll('.wb-search-highlight'));
                    if (currentMatches.length > 0) jumpToMatch(0);
                    else updateNavInfo();

                }, 300); 
            });

            btnUp.onclick = () => {
                let next = currentMatchIndex - 1;
                if (next < 0) next = currentMatches.length - 1; 
                jumpToMatch(next);
            };
            btnDown.onclick = () => {
                let next = currentMatchIndex + 1;
                if (next >= currentMatches.length) next = 0; 
                jumpToMatch(next);
            };

            const close = () => overlay.remove();
            overlay.querySelector('.wb-close-btn').onclick = close;
            overlay.onclick = (e) => { if (e.target === overlay) close(); };

        } catch (e) {
            toastr.clear(loadingToast);
            logger.error("计算上下文失败:", e);
            toastr.error("计算上下文失败: " + e.message);
        }
    },

    showDeleteWbConfirmModal(bookName, onConfirm, onDisable) {
        const opener = document.activeElement;
        const overlay = document.createElement('div');
        overlay.className = 'wb-sort-modal-overlay wb-viewport-overlay';
        overlay.style.zIndex = '25000';
        overlay.innerHTML = `
            <section class="wb-sort-modal wb-pro-modal wb-cascade-dialog" id="wb-del-confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="wb-cascade-delete-title" aria-describedby="wb-cascade-delete-message">
                <header class="wb-action-header"><h2 id="wb-cascade-delete-title">关联删除世界书</h2></header>
                <div class="wb-action-body">
                    <p id="wb-cascade-delete-message">角色已删除。是否同时永久删除它的主要世界书「<strong data-cascade-book></strong>」？</p>
                    <button type="button" class="wb-dialog-button" data-cascade-disable>停用关联删除提示</button>
                    <output role="status"></output>
                </div>
                <footer class="wb-action-footer">
                    <button type="button" class="wb-dialog-button btn-cancel">保留世界书</button>
                    <button type="button" class="wb-dialog-button wb-dialog-primary wb-dialog-danger btn-confirm">永久删除</button>
                </footer>
            </section>`;
        document.body.appendChild(overlay);
        fitDialogViewport(overlay);
        const dialog = overlay.firstElementChild;
        const cancel = dialog.querySelector('.btn-cancel');
        const buttons = [...dialog.querySelectorAll('button')];
        let saving = false;
        dialog.querySelector('[data-cascade-book]').textContent = bookName;
        const remove = overlay.remove.bind(overlay);
        overlay.remove = () => {
            if (saving) return;
            remove();
            opener?.focus({ preventScroll: true });
        };
        const apply = async (action, message) => {
            if (saving) return;
            saving = true;
            dialog.setAttribute('aria-busy', 'true');
            buttons.forEach(button => { button.disabled = true; });
            try {
                await action();
                if (message) toastr.success(message);
                saving = false;
                overlay.remove();
            } catch (err) {
                dialog.querySelector('output').textContent = `操作失败。${err?.message || err}`;
            } finally {
                saving = false;
                dialog.removeAttribute('aria-busy');
                buttons.forEach(button => { button.disabled = false; });
            }
        };
        cancel.onclick = () => overlay.remove();
        dialog.querySelector('.btn-confirm').onclick = () => apply(onConfirm, `已删除世界书「${bookName}」。`);
        dialog.querySelector('[data-cascade-disable]').onclick = () => apply(onDisable);
        dialog.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            overlay.remove();
        });
        cancel.focus({ preventScroll: true });
    },

    showBindingDetailsModal(bookName, bindInfo) {
        // HTML转义辅助函数
        const escapeHtml = (str) => (str || '').replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
        })[m]);

        // 创建遮罩层
        const overlay = document.createElement('div');
        overlay.className = 'wb-sort-modal-overlay';

        // 创建弹窗
        const modal = document.createElement('div');
        modal.className = 'wb-sort-modal wb-binding-details-dialog';
        modal.style.width = '380px';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'wb-binding-details-title');

        // 构建内容
        let html = '';

        // 弹窗头部：标题和右上角关闭按钮
        html += `<div class="wb-sort-header">`;
        html += `<h3 id="wb-binding-details-title" style="margin:0;color:#000;font-size:18px;font-weight:700;">${escapeHtml(bookName)}</h3>`;
        html += `<button class="wb-dialog-icon wb-binding-close-btn" type="button" aria-label="关闭"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
        html += `</div>`;

        html += `<div class="wb-sort-body wb-binding-details-scroll" style="padding:20px;display:flex;flex-direction:column;gap:16px;font-size:14px;">`;

        // 全局绑定
        if (bindInfo.global) {
            html += `<div><div style="color:#000;font-weight:700;">绑定到全局</div></div>`;
        }

        // 主要世界书绑定
        if (bindInfo.primary && bindInfo.primary.length > 0) {
            const primaryText = bindInfo.primary.map(p => escapeHtml(p)).join(' 和 ');
            html += `<div><div style="color:#000;font-weight:700;margin-bottom:4px;">主要</div><div style="color:#9ca3af;">${primaryText}</div></div>`;
        }

        // 附加世界书绑定
        if (bindInfo.aux && bindInfo.aux.length > 0) {
            const auxText = bindInfo.aux.map(a => escapeHtml(a)).join(' 和 ');
            html += `<div><div style="color:#000;font-weight:700;margin-bottom:4px;">附加</div><div style="color:#9ca3af;">${auxText}</div></div>`;
        }

        // 聊天世界书绑定
        if (bindInfo.chat && bindInfo.chat.length > 0) {
            const chatMap = {};
            bindInfo.chat.forEach(item => {
                if (typeof item === 'string') {
                    chatMap[''] = chatMap[''] || [];
                    chatMap[''].push(item);
                } else {
                    const key = item.charName || '';
                    if (!chatMap[key]) chatMap[key] = [];
                    chatMap[key].push(item.chatName);
                }
            });

            const chatSections = [];
            Object.entries(chatMap).forEach(([charName, chats]) => {
                const uniqueChats = [...new Set(chats)];
                if (charName) {
                    const chatDisplay = uniqueChats.map(c => escapeHtml(c)).join(' 和 ');
                    chatSections.push(`<div style="color:#9ca3af;">${escapeHtml(charName)} <i style="font-style:italic;">的</i> ${chatDisplay}</div>`);
                } else {
                    uniqueChats.forEach(chat => {
                        chatSections.push(`<div style="color:#9ca3af;">${escapeHtml(chat)}</div>`);
                    });
                }
            });

            html += `<div><div style="color:#000;font-weight:700;margin-bottom:4px;">聊天</div>${chatSections.join('')}</div>`;
        }

        html += `</div>`;

        modal.innerHTML = html;
        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        // 定位弹窗
        this.setupModalPositioning(modal, overlay);

        // 深色主题支持
        const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        if (isDark) {
            modal.style.background = '#1f2937';
            modal.style.color = '#d1d5db';
            modal.style.border = '1px solid #374151';
            modal.querySelector('h3').style.color = '#f3f4f6';
            modal.children[0].style.borderBottomColor = '#374151';
            modal.querySelector('.wb-binding-close-btn').style.color = '#9ca3af';
        }

        // 关闭事件
        const close = () => overlay.remove();
        modal.querySelector('.wb-binding-close-btn').onclick = close;
        overlay.onclick = (e) => { if(e.target === overlay) close(); };
    },

    showCharBindingDetailsModal(charName, bindData) {
        const overlay = document.createElement('div');
        overlay.className = 'wb-sort-modal-overlay';
        overlay.style.zIndex = '25000';

        let html = `<div class="wb-sort-modal wb-binding-details-dialog" role="dialog" aria-modal="true" aria-labelledby="wb-character-details-title" style="width:400px;">
            <div class="wb-sort-header" style="background:var(--SmartThemeBlurTintColor, #1f2937); text-align:center; display:block;">
                <h3 id="wb-character-details-title" style="margin:0; color:var(--SmartThemeQuoteColor, #70a1ff); font-size:18px;">${charName}</h3>
                <div style="font-size:12px; color:gray; margin-top:4px;">角色绑定详情</div>
            </div>
            <div class="wb-sort-body wb-binding-details-scroll" style="padding:20px; text-align:center; display:flex; flex-direction:column; gap:16px; font-size:14px; color:var(--SmartThemeBodyColor, #d1d5db);">
        `;

        if (bindData.primary) html += `<div><strong style="color:var(--SmartThemeQuoteColor, #70a1ff);">👤 已绑定主要世界书：</strong><br><span style="color:#9ca3af">${bindData.primary}</span></div>`;
        else html += `<div><strong style="color:var(--SmartThemeQuoteColor, #70a1ff);">👤 已绑定主要世界书：</strong><br><span style="color:#9ca3af">无</span></div>`;
        
        if (bindData.aux.length > 0) html += `<div><strong style="color:var(--SmartThemeQuoteColor, #70a1ff);">🔗 已绑定附加世界书：</strong><br><span style="color:#9ca3af">${bindData.aux.join(', ')}</span></div>`;
        else html += `<div><strong style="color:var(--SmartThemeQuoteColor, #70a1ff);">🔗 已绑定附加世界书：</strong><br><span style="color:#9ca3af">无</span></div>`;

        if (bindData.chats.length > 0) {
            const chatStrs = bindData.chats.map(c => `${c.chatName} 已绑定 ${c.wbName}`);
            html += `<div><strong style="color:var(--SmartThemeQuoteColor, #70a1ff);">💬 聊天绑定情况：</strong><br><span style="color:#9ca3af">${chatStrs.join('<br>')}</span></div>`;
        } else html += `<div><strong style="color:var(--SmartThemeQuoteColor, #70a1ff);">💬 聊天绑定情况：</strong><br><span style="color:#9ca3af">无</span></div>`;

        html += `
            </div>
            <div class="wb-sort-footer" style="background:var(--SmartThemeBlurTintColor, #f9fafb); padding:15px; display:flex; justify-content:center; border-top:1px solid var(--SmartThemeBorderColor, #e5e7eb);">
                <button class="wb-btn-modal btn-cancel" style="padding:8px 35px; border-radius:6px; background:var(--SmartThemeBotMesColor, #374151); color:var(--SmartThemeBodyColor, #fff); border:1px solid var(--SmartThemeBorderColor, gray); cursor:pointer;">关闭详情</button>
            </div>
        </div>`;

        overlay.innerHTML = html;
        document.body.appendChild(overlay);
        this.setupModalPositioning(overlay.querySelector('.wb-sort-modal'), overlay);

        const close = () => overlay.remove();
        overlay.querySelector('.btn-cancel').onclick = close;
        overlay.onclick = (e) => { if(e.target === overlay) close(); };
    },
    
    openCustomGroupModal() {
        if (document.getElementById('wb-custom-group-modal')) return;
        const opener = document.activeElement;
        const overlay = document.createElement('div');
        overlay.className = 'wb-sort-modal-overlay wb-viewport-overlay';
        overlay.style.zIndex = '25000';
        overlay.innerHTML = `
            <section class="wb-sort-modal wb-pro-modal wb-tag-dialog" id="wb-custom-group-modal" role="dialog" aria-modal="true" aria-labelledby="wb-tag-title">
                <header class="wb-sort-header wb-tag-header">
                    <button class="wb-dialog-icon" type="button" data-tag-back aria-label="返回分组列表" hidden><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button>
                    <div><h2 id="wb-tag-title">自定义分组</h2><p class="wb-dialog-subtitle" data-tag-book></p></div>
                    <button class="wb-dialog-icon btn-close-custom" type="button" aria-label="关闭"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                </header>
                <div class="wb-tag-browse">
                    <div class="wb-tag-controls">
                        <input type="search" class="wb-dialog-input" id="custom-search-input" placeholder="搜索世界书" aria-label="搜索世界书">
                        <label><input type="checkbox" id="custom-filter-primary" checked> 隐藏已设为主书的世界书</label>
                    </div>
                    <ul class="wb-tag-list" id="custom-list-container" aria-label="世界书列表"></ul>
                    <div class="wb-sort-footer wb-tag-pages" role="group" aria-label="世界书分页">
                        <button class="wb-dialog-button" type="button" data-tag-page="-1">上一页</button>
                        <span data-tag-page-count aria-live="polite"></span>
                        <button class="wb-dialog-button" type="button" data-tag-page="1">下一页</button>
                    </div>
                </div>
                <div class="wb-tag-edit" hidden>
                    <div class="wb-tag-edit-scroll">
                        <section aria-labelledby="wb-current-tags">
                            <div class="wb-tag-section-head"><h4 id="wb-current-tags">分组标签</h4><span data-tag-count></span></div>
                            <ul class="wb-tag-chips" aria-label="已有标签"></ul>
                        </section>
                        <form id="wb-add-tag-form" novalidate>
                            <label class="wb-action-field"><span>新标签</span><input class="wb-dialog-input" name="tag" placeholder="输入标签名称" aria-describedby="wb-tag-status"></label>
                        </form>
                        <output id="wb-tag-status" role="status"></output>
                    </div>
                    <footer class="wb-sort-footer wb-tag-footer">
                        <span class="wb-tag-limit">每本世界书最多 5 个标签</span>
                        <button type="submit" form="wb-add-tag-form" class="wb-dialog-button wb-dialog-primary" data-add-tag>添加标签</button>
                    </footer>
                </div>
            </section>`;
        const box = overlay.firstElementChild;
        const find = selector => box.querySelector(selector);
        const title = find('#wb-tag-title');
        const browse = find('.wb-tag-browse');
        const back = find('[data-tag-back]');
        const closeButton = find('.btn-close-custom');
        const editor = find('.wb-tag-edit');
        const list = find('#custom-list-container');
        const search = find('#custom-search-input');
        const filter = find('#custom-filter-primary');
        const pages = find('.wb-tag-pages');
        const previous = find('[data-tag-page="-1"]');
        const next = find('[data-tag-page="1"]');
        const pageCount = find('[data-tag-page-count]');
        const tagBook = find('[data-tag-book]');
        const tagCount = find('[data-tag-count]');
        const tags = find('.wb-tag-chips');
        const form = find('#wb-add-tag-form');
        const input = form.elements.namedItem('tag');
        const add = find('[data-add-tag]');
        const status = find('#wb-tag-status');
        const pageSize = 24;
        let currentBook = null;
        let page = 0;
        let browseScroll = 0;
        let saving = false;
        document.body.appendChild(overlay);
        fitDialogViewport(overlay);

        const bookTags = name => STATE.metadata[name]?.tags || [];
        const refreshBooks = () => STATE.allBookNames.map(name => {
            const labels = bookTags(name);
            return {
                name, searchText: name.toLowerCase(), labels,
                isPrimary: Boolean(STATE.boundBooksSet[name]?.primary?.length),
            };
        }).sort((a, b) => b.labels.length - a.labels.length || a.labels.join('').localeCompare(b.labels.join('')) || a.name.localeCompare(b.name));

        let books = refreshBooks();
        const renderList = () => {
            const query = search.value.trim().toLowerCase();
            const matches = books.filter(book => (!filter.checked || !book.isPrimary) && book.searchText.includes(query));
            const pageTotal = Math.max(1, Math.ceil(matches.length / pageSize));
            page = Math.min(page, pageTotal - 1);
            const rows = matches.slice(page * pageSize, (page + 1) * pageSize).map(book => {
                const row = document.createElement('li');
                row.className = 'wb-tag-row';
                const detail = document.createElement('div');
                const name = document.createElement('strong');
                name.textContent = book.name;
                detail.append(name);
                if (book.labels.length || book.isPrimary) {
                    const labels = document.createElement('div');
                    labels.className = 'wb-tag-labels';
                    for (const text of [...book.labels, ...(book.isPrimary ? ['主书'] : [])]) {
                        const label = document.createElement('span');
                        label.textContent = text;
                        labels.append(label);
                    }
                    detail.append(labels);
                }
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'wb-dialog-button';
                button.dataset.book = book.name;
                button.textContent = '编辑标签';
                row.append(detail, button);
                return row;
            });
            if (!rows.length) {
                const empty = document.createElement('li');
                empty.className = 'wb-dialog-empty';
                empty.textContent = '没有符合条件的世界书。';
                rows.push(empty);
            }
            list.replaceChildren(...rows);
            list.scrollTop = 0;
            pages.hidden = pageTotal === 1;
            tagBook.textContent = `共 ${matches.length} 本世界书`;
            pageCount.textContent = `${page + 1} / ${pageTotal} 页 · ${matches.length} 本`;
            previous.disabled = page === 0;
            next.disabled = page + 1 === pageTotal;
        };

        const renderEditor = () => {
            const labels = bookTags(currentBook);
            tagBook.textContent = currentBook;
            tagCount.textContent = `${labels.length} / 5`;
            input.disabled = add.disabled = labels.length >= 5;
            const rows = labels.map(text => {
                const row = document.createElement('li');
                const label = document.createElement('span');
                label.textContent = text;
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'wb-dialog-button wb-tag-remove';
                button.dataset.removeTag = text;
                button.setAttribute('aria-label', `移除标签 ${text}`);
                button.textContent = '移除';
                row.append(label, button);
                return row;
            });
            if (!rows.length) {
                const empty = document.createElement('li');
                empty.className = 'wb-dialog-empty';
                empty.textContent = '还没有标签。';
                rows.push(empty);
            }
            tags.replaceChildren(...rows);
        };

        const saveTag = async (update, success) => {
            saving = true;
            back.disabled = closeButton.disabled = add.disabled = true;
            editor.setAttribute('aria-busy', 'true');
            try {
                await update();
                books = refreshBooks();
                STATE.isManageDirty = true;
                status.textContent = success;
                return true;
            } catch (error) {
                status.textContent = `保存标签失败。${error.message}`;
                return false;
            } finally {
                saving = false;
                back.disabled = closeButton.disabled = false;
                editor.removeAttribute('aria-busy');
                renderEditor();
            }
        };

        list.onclick = event => {
            const button = event.target.closest('button[data-book]');
            if (!button) return;
            currentBook = button.dataset.book;
            browseScroll = list.scrollTop;
            title.textContent = '编辑标签';
            browse.hidden = true;
            editor.hidden = back.hidden = false;
            input.value = status.textContent = '';
            renderEditor();
            back.focus();
        };
        back.onclick = () => {
            const name = currentBook;
            currentBook = null;
            title.textContent = '自定义分组';
            editor.hidden = back.hidden = true;
            browse.hidden = false;
            renderList();
            list.scrollTop = browseScroll;
            const button = [...list.querySelectorAll('button[data-book]')].find(control => control.dataset.book === name);
            (button ?? search).focus({ preventScroll: true });
        };
        input.oninput = () => { status.textContent = ''; };
        form.onsubmit = async event => {
            event.preventDefault();
            if (saving) return;
            const text = input.value.trim();
            const labels = bookTags(currentBook);
            if (!text || labels.includes(text) || labels.length >= 5) {
                status.textContent = !text ? '请输入标签名称。' : labels.includes(text) ? '这个标签已经存在。' : '每本世界书最多有 5 个标签。';
                return;
            }
            if (await saveTag(() => Actions.addCustomTag(currentBook, text), '标签已添加。')) {
                input.value = '';
                if (input.disabled) back.focus();
                else input.focus({ preventScroll: true });
            }
        };
        tags.onclick = async event => {
            const button = event.target.closest('button[data-remove-tag]');
            if (!button || saving) return;
            const tag = button.dataset.removeTag;
            if (!await confirmAction({ title: '移除标签', message: `从「${currentBook}」移除标签「${tag}」。`, confirmLabel: '移除标签' })) return;
            await saveTag(() => Actions.removeTagFromWorldbook(currentBook, tag), '标签已移除。');
            back.focus();
        };
        const resetPage = () => { page = 0; renderList(); };
        search.oninput = this.debounce(resetPage, 120);
        filter.onchange = resetPage;
        previous.onclick = () => { page--; renderList(); };
        next.onclick = () => { page++; renderList(); };
        const remove = overlay.remove.bind(overlay);
        overlay.remove = () => {
            if (saving) return;
            remove();
            const manageSearch = document.getElementById('wb-manage-search');
            if (STATE.manageTab === 'custom' && manageSearch) this.renderManageView(manageSearch.value);
            opener?.focus({ preventScroll: true });
        };
        closeButton.onclick = () => overlay.remove();
        overlay.onclick = event => { if (event.target === overlay) overlay.remove(); };
        box.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            if (saving) return;
            if (currentBook) back.click();
            else overlay.remove();
        });
        renderList();
        closeButton.focus({ preventScroll: true });
    },

    initTooltips() {
        if (this._tooltipInited) return;
        this._tooltipInited = true;
        const tipEl = document.createElement('div');
        tipEl.className = 'wb-tooltip';
        document.body.appendChild(tipEl);

        const show = (text, x, y, colorMode) => {
            tipEl.textContent = text;
            tipEl.classList.remove('blue', 'green');
            if (colorMode) tipEl.classList.add(colorMode);
            tipEl.classList.add('show');

            const rect = tipEl.getBoundingClientRect();
            let left = x + 15;
            let top = y + 15;
            if (left + rect.width > window.innerWidth) left = x - rect.width - 5;
            if (top + rect.height > window.innerHeight) top = y - rect.height - 5;

            tipEl.style.left = Math.max(8, Math.min(left, window.innerWidth - rect.width - 8)) + 'px';
            tipEl.style.top = Math.max(8, Math.min(top, window.innerHeight - rect.height - 8)) + 'px';
        };
        const hide = () => { tipEl.classList.remove('show', 'blue', 'green'); };

        let isTouchInteraction = false;
        document.body.addEventListener('mouseover', (e) => {
            if (isTouchInteraction) return; 
            const container = e.target.closest(`#${CONFIG.id}, .wb-modal-overlay, .wb-sort-modal-overlay`);
            if (!container) return;

            const target = e.target.closest('[title], [data-wb-tooltip]');
            if (target) {
                const text = target.getAttribute('title') || target.getAttribute('data-wb-tooltip');
                const colorMode = target.dataset.colorMode;
                if (target.getAttribute('title')) { target.setAttribute('data-wb-tooltip', text); target.removeAttribute('title'); }
                if (text) show(text, e.clientX, e.clientY, colorMode);
            }
        });
        document.body.addEventListener('mouseout', hide);

        let touchTimer = null;
        document.body.addEventListener('touchstart', (e) => {
            isTouchInteraction = true;
            hide();
            const container = e.target.closest(`#${CONFIG.id}, .wb-modal-overlay, .wb-sort-modal-overlay`);
            if (!container) return;

            const target = e.target.closest('[title], [data-wb-tooltip]');
            if (!target) return;

            const text = target.getAttribute('title') || target.getAttribute('data-wb-tooltip');
            const colorMode = target.dataset.colorMode;
            if (target.getAttribute('title')) { target.setAttribute('data-wb-tooltip', text); target.removeAttribute('title'); }

            if (text) {
                touchTimer = setTimeout(() => {
                    const touch = e.touches[0];
                    show(text, touch.clientX, touch.clientY, colorMode);
                }, 500);
            }
        }, { passive: true });

        const cancelTouch = () => {
            if (touchTimer) { clearTimeout(touchTimer); touchTimer = null; }
            setTimeout(() => { isTouchInteraction = false; }, 500);
            hide();
        };

        document.body.addEventListener('touchend', cancelTouch);
        document.body.addEventListener('touchmove', () => { if (touchTimer) clearTimeout(touchTimer); });
    },

    // 事件委托初始化：为动态生成的卡片统一监听事件
    initEntryListDelegation() {
        const list = document.getElementById('wb-entry-list');
        if (!list) return;

        // 监听输入框变化
        list.addEventListener('input', (e) => {
            const card = e.target.closest('.wb-card');
            if (!card) return;
            const uid = STATE.entries[Number(card.dataset.index)]?.uid;

            if (e.target.classList.contains('inp-name')) {
                Actions.updateEntry(uid, d => d.comment = e.target.value);
            } else if (e.target.classList.contains('inp-pos-depth')) {
                Actions.updateEntry(uid, d => d.depth = Number(e.target.value));
            } else if (e.target.classList.contains('inp-order')) {
                Actions.updateEntry(uid, d => d.order = Number(e.target.value));
            }
        });

        // 监听复选框和下拉框变化
        list.addEventListener('change', (e) => {
            const card = e.target.closest('.wb-card');
            if (!card) return;
            const uid = STATE.entries[Number(card.dataset.index)]?.uid;

            if (e.target.classList.contains('wb-entry-select')) {
                if (e.target.checked) this._entrySelection.uids.add(card.dataset.uid);
                else this._entrySelection.uids.delete(card.dataset.uid);
                this.syncEntrySelection();
            } else if (e.target.classList.contains('inp-enable')) {
                card.classList.toggle('disabled', !e.target.checked);
                Actions.updateEntry(uid, d => d.disable = !e.target.checked);
            } else if (e.target.classList.contains('inp-type')) {
                Actions.updateEntry(uid, d => {
                    d.constant = e.target.checked;
                    d.vectorized = false;
                });
            } else if (e.target.classList.contains('inp-pos')) {
                const val = e.target.value;
                const depthInput = card.querySelector('.inp-pos-depth');
                const posWrapper = card.querySelector('.wb-pos-wrapper');
                if (depthInput) depthInput.style.display = val === 'at_depth' ? 'block' : 'none';
                if (posWrapper) posWrapper.classList.toggle('show-depth', val === 'at_depth');
                const intVal = WI_POSITION_MAP_REV[val] ?? 1;
                Actions.updateEntry(uid, d => d.position = intVal);
            }
        });

        // 监听点击事件
        list.addEventListener('click', (e) => {
            const card = e.target.closest('.wb-card');
            if (!card) return;
            const uid = STATE.entries[Number(card.dataset.index)]?.uid;

            if (e.target.closest('.btn-delete')) {
                if (uid !== undefined) void Actions.deleteEntry(uid);
            } else if (e.target.closest('.btn-preview')) {
                const entry = STATE.entries.find(e => e.uid === uid);
                if (entry) openEntryEditor(entry, e.target.closest('.btn-preview'));
            }
        });
    }
};

export function adjustSortModalLayout() {
    const modal = document.querySelector('.wb-sort-modal');
    if (!modal) return;
    const vh = window.innerHeight;
    const maxLimit = vh * 0.85;

    modal.style.height = 'auto';
    modal.style.maxHeight = 'none';
    let targetHeight = modal.offsetHeight;

    if (targetHeight > maxLimit) {
        targetHeight = maxLimit;
        modal.style.height = targetHeight + 'px';
    } else {
        modal.style.height = 'auto';
    }

    modal.style.maxHeight = maxLimit + 'px';
    const topPosition = (vh - targetHeight) / 2;
    modal.style.top = `${Math.max(20, topPosition)}px`;
    modal.style.left = '50%';
    modal.style.transform = 'translateX(-50%)'; 
    modal.style.margin = '0'; 
}
