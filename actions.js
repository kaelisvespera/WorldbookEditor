// actions.js

import { getContext } from '../../../extensions.js';
import { event_types, eventSource } from '../../../../script.js';
import { getCharaFilename } from '../../../utils.js';
import { CONFIG, STATE, THEME_KEY } from './state.js';
import {
    API, setCharBindings, charSetAuxWorlds, invalidateBoundBooksCache, extractPrimaryWorld,
    normalizeBookName, persistSettings, setGlobalBindings, isOwnWorldInfoWrite,
} from './api.js';
import { UI } from './ui.js';
import { logger } from './logger.js';
import { confirmAction, fitDialogViewport, requestText } from './dialogs.js';

// ===== Token 计数：非阻塞异步方案 =====
// SillyTavern 在 main_api=openai 时，同步版 getTokenCount() 会发起阻塞式 XHR（async:false），
// 大世界书（数百条目）打开面板时会冻结主线程数秒。这里改为：
//   1) 先用与 ST guesstimate 相同的公式给出估算值，保证 UI 立即可用；
//   2) 后台低并发异步调用 getTokenCountAsync 拿精确值并回填缓存；
//   3) 精确值到位后通过 UI.onTokensRefined() 合并刷新界面。
const TOKEN_ESTIMATE_BYTES_PER_TOKEN = 3.35;
const TOKEN_MAX_CONCURRENCY = 4;
const TOKEN_CACHE_LIMIT = 2000;
const tokenCountCache = new Map(); // text -> 精确 token 数
const estimateCache = new Map();   // text -> 估算 token 数（统计行高频遍历时避免重复编码）
const tokenQueue = new Set();
const tokenInFlight = new Map();
const editedTokenEntries = new Set();
let tokenActive = 0;
let tokenGeneration = 0;
let tokenEditTimer;
let tokenTextEncoder = null;
let bookLoad;
let editVersion = 0;
let pendingEdit;
let pendingEditTimer;
let pendingEditSave;
let entryBatchUndo;
let activeTransfer;

function estimateTokens(text) {
    const hit = estimateCache.get(text);
    if (typeof hit === 'number') return hit;
    let value;
    try {
        if (!tokenTextEncoder) tokenTextEncoder = new TextEncoder();
        value = Math.ceil(tokenTextEncoder.encode(text).length / TOKEN_ESTIMATE_BYTES_PER_TOKEN);
    } catch (e) {
        value = Math.ceil(text.length / 3);
    }
    if (estimateCache.size > TOKEN_CACHE_LIMIT) {
        estimateCache.delete(estimateCache.keys().next().value);
    }
    estimateCache.set(text, value);
    return value;
}

function pumpTokenQueue() {
    while (tokenActive < TOKEN_MAX_CONCURRENCY && tokenQueue.size > 0) {
        const text = tokenQueue.values().next().value;
        tokenQueue.delete(text);
        const generation = tokenGeneration;
        tokenInFlight.set(text, generation);
        tokenActive++;
        Promise.resolve()
            .then(() => {
                if (generation !== tokenGeneration) return null;
                const ctx = getContext();
                if (typeof ctx.getTokenCountAsync === 'function') return ctx.getTokenCountAsync(text);
                // 旧版本 ST 兼容：退化为同步计数（仅在异步接口缺失时）
                return typeof ctx.getTokenCount === 'function' ? ctx.getTokenCount(text) : null;
            })
            .then((count) => {
                if (generation === tokenGeneration && typeof count === 'number' && Number.isFinite(count) && count >= 0) {
                    tokenCountCache.set(text, count);
                    if (tokenCountCache.size > TOKEN_CACHE_LIMIT) {
                        tokenCountCache.delete(tokenCountCache.keys().next().value);
                    }
                    UI.onTokensRefined();
                }
            })
            .catch(() => { /* 保留估算值 */ })
            .finally(() => {
                if (tokenInFlight.get(text) === generation) tokenInFlight.delete(text);
                tokenActive--;
                pumpTokenQueue();
            });
    }
}

function scheduleTokenCount(text) {
    if (!text || tokenInFlight.has(text) || tokenCountCache.has(text)) return;
    // 面板未打开时不预热，避免无意义的请求
    if (!document.getElementById(CONFIG.id)) return;
    tokenQueue.add(text);
    pumpTokenQueue();
}

function getEntrySortScore(entry, anDepth) {
    const pos = typeof entry.position === 'number' ? entry.position : 1;

    if (pos === 0) return 100000;
    if (pos === 1) return 90000;
    if (pos === 5) return 80000;
    if (pos === 6) return 70000;
    if (pos === 4) return entry.depth ?? 4;
    if (pos === 2) return anDepth + 0.6;
    if (pos === 3) return anDepth + 0.4;
    return -9999;
}

function syncBookSelector() {
    const selector = document.getElementById('wb-book-selector');
    if (!selector) return;
    selector.value = STATE.currentBookName || '';
    const label = document.querySelector('#wb-trigger-wb-book-selector span');
    if (label) label.textContent = selector.selectedOptions[0]?.text || '请选择...';
}

function redrawChangedEntries() {
    const search = document.getElementById('wb-search-entry');
    UI.renderList(search?.value || '', { keepScroll: true });
    UI.updateHeaderInfo();
    Actions.hydrateTokenCounts();
}

export const Actions = {
    async flushPendingSave() {
        while (pendingEdit || pendingEditSave) {
            clearTimeout(pendingEditTimer);
            if (!pendingEditSave) {
                const edit = pendingEdit;
                pendingEdit = undefined;
                pendingEditSave = API.saveBookEntries(edit.name, edit.entries).catch(error => {
                    pendingEdit ??= edit;
                    throw error;
                }).finally(() => { pendingEditSave = undefined; });
            }
            await pendingEditSave;
        }
    },

    async loadBoundBooksSetAsync() {
        return await API.getAllBoundBookNames();
    },

    sortEntries(entries) {
        const context = getContext();
        const anDepth = context.chatMetadata?.note_depth ?? context.extensionSettings?.note?.defaultDepth ?? 4;
        return entries.sort((a, b) => {
            const scoreA = getEntrySortScore(a, anDepth);
            const scoreB = getEntrySortScore(b, anDepth);
            if (scoreA !== scoreB) return scoreB - scoreA;
            return (a.order ?? 0) - (b.order ?? 0) || a.uid - b.uid;
        });
    },

    async init() {
        if (STATE.isInitialized) return;
        UI.initTooltips();
        this.registerCharDeleteListener();

        const es = eventSource;
        const et = event_types;

        es.on(et.SETTINGS_UPDATED, () => { if (document.getElementById(CONFIG.id)) this.refreshAllContext(); });
        es.on(et.WORLDINFO_UPDATED, (name, data) => {
            if (STATE.currentBookName !== name || bookLoad || isOwnWorldInfoWrite(data) || !document.getElementById(CONFIG.id)) return;
            void this.loadBook(name);
        });
        const refreshBindings = () => {
            invalidateBoundBooksCache();
            STATE.isManageDirty = true;
            if (document.getElementById(CONFIG.id)) void this.refreshAllContext();
        };
        for (const event of [
            et.CHAT_CHANGED, et.CHARACTER_SELECTED, et.CHARACTER_EDITED,
            et.CHARACTER_RENAMED, et.WORLDINFO_SETTINGS_UPDATED,
        ]) {
            if (event) es.on(event, refreshBindings);
        }
        if (et.CHARACTER_PAGE_LOADED) es.on(et.CHARACTER_PAGE_LOADED, invalidateBoundBooksCache);

        // Tokenizer 模型/来源切换后，已缓存的精确 token 数不再可信
        const clearTokenCache = () => {
            tokenGeneration++;
            tokenInFlight.clear();
            this.clearPendingTokenCounts();
            tokenCountCache.clear();
            this.hydrateTokenCounts();
            UI.onTokensRefined();
        };
        es.on(et.CHATCOMPLETION_SOURCE_CHANGED, clearTokenCache);
        es.on(et.CHATCOMPLETION_MODEL_CHANGED, clearTokenCache);

        STATE.isInitialized = true;
        await this.refreshAllContext();
        logger.info("Initialization complete.");
    },

    async refreshAllContext() {
        try {
            // 快速加载核心数据（不包含耗时的 boundBooksSet）
            const [all, char, glob, chat] = await Promise.all([
                API.getAllBookNames(),
                API.getCharBindings(),
                API.getGlobalBindings(),
                API.getChatBinding()
            ]);

            STATE.allBookNames = all.sort((a, b) => a.localeCompare(b));
            STATE.bindings.char = char;
            STATE.bindings.global = glob;
            STATE.bindings.chat = chat;
            STATE.metadata = API.getMetadata();

            // 清理已删除世界书的孤儿元数据（以 __ 开头的键是插件内部配置，如 __GLOBAL_CONFIG__，必须保留）
            const metaKeys = Object.keys(STATE.metadata);
            let needsSave = false;
            metaKeys.forEach(key => {
                if (key.startsWith('__')) return;
                if (!STATE.allBookNames.includes(key)) {
                    delete STATE.metadata[key];
                    needsSave = true;
                }
            });
            if (needsSave) {
                await API.saveMetadata(STATE.metadata);
            }

            // 后台异步加载绑定映射，避免阻塞UI
            this.loadBoundBooksSetAsync().then(boundSet => {
                STATE.boundBooksSet = boundSet;
                // 如果当前在管理视图，刷新以显示正确的绑定状态
                if (STATE.currentView === 'manage') {
                    UI.renderManageView();
                }
            }).catch(e => {
                logger.error("Async load of bound books set failed:", e);
            });

            UI.renderBookSelector();
        } catch (e) {
            logger.error("Failed to refresh context:", e);
        }
    },

    async switchView(viewName) {
        try {
            if (activeTransfer) await activeTransfer.catch(() => {});
            await this.flushPendingSave();
        } catch (error) {
            toastr.error(`保存世界书失败。${error.message}`);
            return;
        }
        UI.updateGlider(viewName);
        document.querySelectorAll('.wb-tab').forEach(el => {
            el.classList.toggle('active', el.dataset.tab === viewName);
        });

        setTimeout(() => {
            STATE.currentView = viewName;
            document.querySelectorAll('.wb-view-section').forEach(el => el.classList.add('wb-hidden'));
            const targetView = document.getElementById(`wb-view-${viewName}`);
            if (targetView) targetView.classList.remove('wb-hidden');

            if (viewName === 'binding') {
                UI.renderBindingView();
            } else if (viewName === 'manage') {
                // 修复一：确保视图显示后再计算滑块位置
                UI.updateManageGlider(STATE.manageTab);

                if (STATE.isManageDirty) {
                    UI.renderManageView();
                    // 这里原本直接修改，移到 renderManageView 内部管理
                }
            } else if (viewName === 'editor') {
                if (STATE.currentBookName && !STATE.allBookNames.includes(STATE.currentBookName)) {
                    STATE.currentBookName = null;
                    STATE.entries = [];
                    UI.renderList();
                }
                UI.renderBookSelector();
                UI.updateHeaderInfo();
            }
        }, 10);
    },

    async loadBook(name) {
        if (!name) return;
        const request = { name };
        bookLoad = request;
        this.clearPendingTokenCounts();

        try {
            if (activeTransfer) await activeTransfer.catch(() => {});
            await this.flushPendingSave();
            if (bookLoad !== request) return;
            const version = editVersion;
            const loadedEntries = await API.loadBook(name);
            if (bookLoad !== request) return;
            await this.flushPendingSave();
            if (bookLoad !== request) return;
            // 重读当前书时保留读取期间编辑的条目。
            if (STATE.currentBookName === name && version !== editVersion) return;

            STATE.currentBookName = name;
            STATE.entries = this.sortEntries(loadedEntries);
            entryBatchUndo = undefined;

            UI.updateHeaderInfo();
            UI.renderList();

            // 首屏卡片已用估算值渲染；其余条目的精确值在后台低并发补齐，
            // 让统计行/分析弹窗最终显示精确 token 数（ST 侧带持久缓存，重复加载几乎无开销）
            this.hydrateTokenCounts();

            syncBookSelector();
        } catch (error) {
            if (bookLoad === request) {
                syncBookSelector();
                logger.error('Load book failed', error);
                toastr.error(`无法打开世界书「${name}」。${error.message}`);
            }
        } finally {
            if (bookLoad === request) bookLoad = undefined;
        }
    },

    updateEntry(uid, updater) {
        const entry = STATE.entries.find(e => e.uid === uid);
        if (!entry) return;

        const { content, comment, disable, constant, vectorized, excludeRecursion, key, keysecondary } = entry;
        const hadKeys = entry.key?.length > 0;
        updater(entry);
        const contentChanged = entry.content !== content;
        if (contentChanged) {
            editedTokenEntries.add(entry);
            clearTimeout(tokenEditTimer);
            tokenEditTimer = setTimeout(() => {
                for (const editedEntry of editedTokenEntries) scheduleTokenCount(editedEntry.content);
                editedTokenEntries.clear();
            }, 300);
        }
        if (contentChanged || entry.disable !== disable || entry.constant !== constant || entry.vectorized !== vectorized ||
            entry.excludeRecursion !== excludeRecursion || (entry.key?.length > 0) !== hadKeys) {
            UI.updateCardStatus(uid);
            UI.scheduleStatsRefresh();
        }
        if (contentChanged || entry.comment !== comment || entry.key !== key || entry.keysecondary !== keysecondary) {
            UI.invalidateSearchTextCache(entry);
        }

        this.queueEntrySave();
        clearTimeout(pendingEditTimer);
        pendingEditTimer = setTimeout(() => {
            this.flushPendingSave().catch(error => toastr.error(`保存世界书失败。${error.message}`));
        }, 1500);
    },

    async saveEntryFields(bookName, entry, patch) {
        await this.flushPendingSave();
        if (STATE.currentBookName !== bookName || bookLoad || !STATE.entries.includes(entry)) {
            throw new Error('该条目已更新，请重新打开编辑');
        }
        const saved = await API.saveEntryFields(bookName, entry.uid, patch);
        if (STATE.currentBookName !== bookName || !STATE.entries.includes(entry)) return;
        const contentChanged = saved.content !== entry.content;
        const insertionChanged = saved.position !== entry.position || saved.depth !== entry.depth;
        Object.assign(entry, saved);
        editVersion++;
        entryBatchUndo = undefined;
        UI.syncEntryUndo?.();
        UI.invalidateSearchTextCache(entry);
        if (insertionChanged) {
            this.sortEntries(STATE.entries);
            redrawChangedEntries();
        } else {
            UI.updateCardStatus(entry.uid);
            UI.scheduleStatsRefresh();
            if (contentChanged) scheduleTokenCount(entry.content);
        }
    },

    queueEntrySave() {
        if (!STATE.currentBookName) return;
        editVersion++;
        entryBatchUndo = undefined;
        UI.syncEntryUndo?.();
        pendingEdit = { name: STATE.currentBookName, entries: STATE.entries };
    },

    async applyEntryBatch(bookName, next) {
        if (bookName !== STATE.currentBookName || bookLoad || activeTransfer) {
            throw new Error('当前世界书发生变化，请重新选择条目');
        }
        const previous = STATE.entries;
        const entries = typeof next === 'function' ? next(previous) : next;
        if (entries === previous) return false;
        STATE.entries = this.sortEntries(entries);
        this.queueEntrySave();
        entryBatchUndo = { bookName, entries: previous };
        redrawChangedEntries();
        await this.flushPendingSave();
        return true;
    },

    canUndoEntryBatch(bookName) {
        return !activeTransfer && !bookLoad && entryBatchUndo?.bookName === bookName;
    },

    async undoEntryBatch(bookName) {
        if (!this.canUndoEntryBatch(bookName) || STATE.currentBookName !== bookName) {
            throw new Error('当前没有可撤销的批量修改');
        }
        STATE.entries = entryBatchUndo.entries;
        this.queueEntrySave();
        redrawChangedEntries();
        await this.flushPendingSave();
    },

    async transferEntries(bookName, uids, targetName, move) {
        if (bookName !== STATE.currentBookName || bookLoad || activeTransfer) {
            throw new Error('当前世界书发生变化，请重新选择条目');
        }
        const task = (async () => {
            await this.flushPendingSave();
            if (bookName !== STATE.currentBookName) throw new Error('源世界书已切换');
            const result = await API.transferBookEntries(bookName, uids, targetName, move);
            if (result.entries && bookName === STATE.currentBookName) {
                const previous = STATE.entries;
                STATE.entries = this.sortEntries(result.entries);
                editVersion++;
                entryBatchUndo = targetName === bookName ? { bookName, entries: previous } : undefined;
                redrawChangedEntries();
            }
            return result.count;
        })();
        activeTransfer = task;
        try {
            return await task;
        } finally {
            activeTransfer = undefined;
            UI.syncEntryUndo?.();
        }
    },
    
    async addNewEntry() {
        if (!STATE.currentBookName) return toastr.warning("请先选择一本世界书");
        const maxUid = STATE.entries.reduce((max, e) => Math.max(max, Number(e.uid) || 0), -1);
        const newUid = maxUid + 1;

        const newEntry = {
            uid: newUid,
            comment: '新建条目', disable: false, content: '',
            constant: true, key: [], order: 0, position: 0, depth: 4, probability: 100, selective: true
        };
        STATE.entries.unshift(newEntry);
        this.sortEntries(STATE.entries);
        this.queueEntrySave();
        UI.renderList();
        try {
            await this.flushPendingSave();
        } catch (error) {
            toastr.error(`新增条目保存失败。${error.message}`);
        }
    },

    async deleteEntry(uid) {
        const bookName = STATE.currentBookName;
        const entry = STATE.entries.find(item => item.uid === uid);
        if (!bookName || !entry) return;
        if (!await confirmAction({
            title: '删除条目',
            message: `从「${bookName}」删除「${entry.comment || '未命名条目'}」。`,
            confirmLabel: '删除条目',
            danger: true,
        })) return;
        if (STATE.currentBookName !== bookName || !STATE.entries.includes(entry) || activeTransfer || bookLoad) {
            return toastr.warning('当前条目列表已变化，请重新选择要删除的条目。');
        }
        STATE.entries = STATE.entries.filter(entry => entry.uid !== uid);
        this.queueEntrySave();
        UI.renderList();
        try {
            await this.flushPendingSave();
        } catch (error) {
            toastr.error(`删除条目保存失败。${error.message}`);
        }
    },

    sortByPriority() {
        if (!STATE.currentBookName) return;
        this.sortEntries(STATE.entries);
        UI.renderList();
        toastr.success('已重新按上下文逻辑重排');
    },

    async batchSetExcludeRecursion(uids, value = true) {
        if (!STATE.currentBookName) throw new Error('No book loaded');
        let modified = false;
        STATE.entries.forEach(entry => {
            if (uids.includes(entry.uid) && entry.excludeRecursion !== value) {
                entry.excludeRecursion = value;
                modified = true;
            }
        });
        if (modified) {
            this.queueEntrySave();
            await this.flushPendingSave();
            UI.renderGlobalStats();
            uids.forEach(uid => UI.updateCardStatus(uid));
        }
    },
    
    applyTheme(theme) {
      const themeBtn = document.getElementById('btn-wb-menu-theme-toggle');
      if (themeBtn) {
          if (theme === 'light') themeBtn.classList.replace('fa-moon', 'fa-sun');
          else themeBtn.classList.replace('fa-sun', 'fa-moon');
      }
      document.body.setAttribute('data-theme', theme === 'light' ? 'light' : 'dark');
    },

    /**
     * 带"波纹揭示"的主题切换：借助 View Transitions，对 ::view-transition-new(root)
     * 做 clip-path 圆形扩散——圆心在左下角、半径取视口对角线，于是波前呈圆弧状
     * 斜向扫过整屏，右上角最后被新主题覆盖。
     * 不支持 View Transitions 或用户偏好减少动效时，退回瞬时切换。
     */
    applyThemeWithRipple(theme) {
      const reduceMotion = typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (typeof document.startViewTransition !== 'function' || reduceMotion) {
          this.applyTheme(theme);
          return;
      }

      // 波纹进行时临时禁用元素自身的颜色过渡（见 style.css 的 .wb-theme-instant），
      // 否则"新主题快照"会捕获到过渡中间态颜色；用计数保证连点时不提前解除
      this._themeRippleCount = (this._themeRippleCount || 0) + 1;
      document.body.classList.add('wb-theme-instant');
      let released = false;
      const release = () => {
          if (released) return;
          released = true;
          this._themeRippleCount = Math.max(0, (this._themeRippleCount || 1) - 1);
          if (this._themeRippleCount === 0) document.body.classList.remove('wb-theme-instant');
      };

      let transition;
      try {
          transition = document.startViewTransition(() => this.applyTheme(theme));
      } catch (e) {
          // 极端情况下 startViewTransition 同步抛错：立即降级为瞬时切换
          release();
          this.applyTheme(theme);
          return;
      }
      transition.ready.then(() => {
          const radius = Math.ceil(Math.hypot(window.innerWidth, window.innerHeight));
          try {
              document.documentElement.animate(
                  { clipPath: [`circle(0px at 0% 100%)`, `circle(${radius}px at 0% 100%)`] },
                  {
                      duration: 700,
                      easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
                      pseudoElement: '::view-transition-new(root)',
                  }
              );
          } catch (e) {
              logger.warn('Theme ripple animation failed, theme applied instantly:', e);
          }
      }).catch(() => { /* 过渡被后续切换跳过：忽略，主题本身已应用 */ });
      transition.finished.then(release, release);
      // 双保险：极端情况下 finished 长时间不触发也不会让过渡被永久禁用
      setTimeout(release, 2500);
    },

    switchTheme() {
      const currentTheme = (localStorage.getItem(THEME_KEY) || 'light') === 'light' ? 'dark' : 'light';
      this.applyThemeWithRipple(currentTheme);
      localStorage.setItem(THEME_KEY, currentTheme);
    },

    async saveBindings() {
        const view = document.getElementById('wb-view-binding');
        const charPrimary = view.querySelector('#wb-bind-char-primary').value;
        const charAddTags = view.querySelectorAll('.wb-ms-tag[data-bind-type="wb-bind-char-add"]');
        const charAdditional = Array.from(charAddTags).map(el => el.dataset.val);
        const globalTags = view.querySelectorAll('.wb-ms-tag[data-bind-type="wb-bind-global"]');
        const globalBooks = Array.from(globalTags).map(el => el.dataset.val);
        const chatBook = view.querySelector('#wb-bind-chat').value;

        try {
            const context = getContext();
            const avatar = context.characters?.[context.characterId]?.avatar;
            const fileName = avatar && getCharaFilename(null, { manualAvatarKey: avatar });
            await setCharBindings('primary', charPrimary, Boolean(charPrimary));

            const previousGlobal = await API.getGlobalBindings();
            const previousAux = (await API.getCharBindings()).additional;
            const globalChanged = previousGlobal.length !== globalBooks.length || previousGlobal.some(name => !globalBooks.includes(name));
            const auxChanged = fileName && (previousAux.length !== charAdditional.length || previousAux.some(name => !charAdditional.includes(name)));
            if (globalChanged) setGlobalBindings(globalBooks);
            if (auxChanged) charSetAuxWorlds(fileName, charAdditional, false);
            if (globalChanged || auxChanged) {
                try {
                    await persistSettings();
                } catch (error) {
                    if (globalChanged) setGlobalBindings(previousGlobal);
                    if (auxChanged) charSetAuxWorlds(fileName, previousAux, false);
                    throw error;
                }
            }
            if (globalChanged && event_types.WORLDINFO_SETTINGS_UPDATED) {
                await eventSource.emit(event_types.WORLDINFO_SETTINGS_UPDATED);
            }
            await setCharBindings('chat', chatBook, Boolean(chatBook));
            toastr.success('绑定设置已保存');
        } catch (e) {
            toastr.error('保存失败: ' + e.message);
        } finally {
            invalidateBoundBooksCache();
            STATE.isManageDirty = true;
            await this.refreshAllContext();
            if (STATE.currentView === 'binding') UI.renderBindingView();
        }
    },

    getTokenCount(text) {
        if (!text) return 0;
        const cached = tokenCountCache.get(text);
        if (typeof cached === 'number') return cached;
        // 未命中缓存：先返回估算值保证渲染不阻塞，同时排队后台精确计数
        const estimate = estimateTokens(text);
        scheduleTokenCount(text);
        return estimate;
    },

    /**
     * 仅读取缓存/估算值的版本：用于统计行等会高频全量遍历的场景，
     * 不为未渲染的条目排队精确计数请求（数百条目会产生数百次 XHR）。
     */
    getTokenCountFast(text) {
        if (!text) return 0;
        const cached = tokenCountCache.get(text);
        if (typeof cached === 'number') return cached;
        return estimateTokens(text);
    },

    clearPendingTokenCounts() {
        tokenQueue.clear();
        clearTimeout(tokenEditTimer);
        editedTokenEntries.clear();
    },

    /**
     * 为当前世界书的所有条目排队后台精确 token 计数。
     * 队列按文本去重、低并发执行，可安全重复调用；面板关闭时不排队。
     */
    hydrateTokenCounts() {
        if (!document.getElementById(CONFIG.id)) return;
        for (const entry of STATE.entries) {
            if (!entry.content) continue;
            if (tokenCountCache.has(entry.content)) continue;
            scheduleTokenCount(entry.content);
        }
    },
    
    getExistingGroups() {
        const groups = new Set();
        Object.values(STATE.metadata).forEach(m => {
            if (m.group && m.group !== '未分组') groups.add(m.group);
        });
        return Array.from(groups).sort();
    },

    async reorderEntry(fromIndex, toIndex) {
        if (fromIndex === toIndex) return;
        const [item] = STATE.entries.splice(fromIndex, 1);
        STATE.entries.splice(toIndex, 0, item);
        UI.renderList();
        this.queueEntrySave();
        try {
            await this.flushPendingSave();
        } catch (error) {
            toastr.error(`排序保存失败。${error.message}`);
        }
    },

    async updateMeta(bookName, updater) {
        if (!STATE.metadata[bookName]) { STATE.metadata[bookName] = { group: '', note: '' }; }
        updater(STATE.metadata[bookName]);
        await API.saveMetadata(STATE.metadata);
    },
    async setBookGroup(bookName, groupName) {
        await this.updateMeta(bookName, (meta) => { meta.group = groupName; });
        UI.renderManageView();
    },
    updateNote(bookName, note) { this.updateMeta(bookName, (meta) => { meta.note = note; }); },
    async togglePin(bookName) {
        await this.updateMeta(bookName, (meta) => { meta.pinned = !meta.pinned; });
        STATE.isManageDirty = true; // 强制完整重排以应用新的置顶顺序
        UI.renderManageView();
    },
    async addCustomTag(bookName, tagText) {
        await this.updateMeta(bookName, (meta) => {
            if (!meta.tags) meta.tags = [];
            if (meta.tags.length < 5 && !meta.tags.includes(tagText)) meta.tags.push(tagText);
        });
    },
    async removeCustomTag(bookName, index) {
        await this.updateMeta(bookName, (meta) => {
            if (meta.tags && meta.tags.length > index) meta.tags.splice(index, 1);
        });
    },

    async deleteBookDirectly(bookName) {
        if (!await confirmAction({
            title: '永久删除世界书',
            message: `将永久删除「${bookName}」及其中的条目。`,
            confirmLabel: '删除世界书',
            danger: true,
        })) return;
        try {
            if (STATE.currentBookName === bookName) await this.flushPendingSave();
            await API.deleteWorldbook(bookName);
            // 删除对应的元数据条目
            if (STATE.metadata[bookName]) {
                delete STATE.metadata[bookName];
                await API.saveMetadata(STATE.metadata);
            }
            this.clearDeletedBook(bookName);
            await this.refreshAllContext();
            STATE.isManageDirty = true;
            UI.renderManageView();
        } catch (e) { toastr.error("删除失败: " + e.message); }
    },

    clearDeletedBook(name) {
        if (bookLoad?.name === name) bookLoad = undefined;
        if (pendingEdit?.name === name) pendingEdit = undefined;
        if (entryBatchUndo?.bookName === name) entryBatchUndo = undefined;
        if (STATE.currentBookName !== name) return;
        this.clearPendingTokenCounts();
        STATE.currentBookName = null;
        STATE.entries = [];
        UI.renderList();
        UI.updateHeaderInfo();
    },

    async jumpToEditor(bookName) {
        await this.loadBook(bookName);
        this.switchView('editor');
    },

    async toggleBindState(bookName, targetCharName, isUnbind) {
        const context = getContext();
        const card = context.characters?.[context.characterId];
        if (!card?.name) return toastr.warning('请先打开要更改绑定的角色。');
        if (!await confirmAction({
            title: isUnbind ? '解除主要世界书' : '设置主要世界书',
            message: isUnbind
                ? `解除「${targetCharName}」与主要世界书「${bookName}」的绑定。`
                : `将「${bookName}」设为「${card.name}」的主要世界书。`,
            confirmLabel: isUnbind ? '解除绑定' : '保存绑定',
        })) return;

        const latest = getContext();
        const active = latest.characters?.[latest.characterId];
        if (!(card.avatar ? card.avatar === active?.avatar : card === active)) {
            return toastr.warning('当前角色已切换，请重新选择绑定。');
        }
        if (isUnbind) {
            if (active.name !== targetCharName || extractPrimaryWorld(active) !== bookName) {
                return toastr.warning('角色的主要世界书已变化，请重新选择绑定。');
            }
            try {
                await setCharBindings('primary', bookName, false);
                await this.refreshAllContext();
                STATE.isManageDirty = true;
                UI.renderManageView();
            } catch (e) { toastr.error("解绑失败: " + e.message); }
        } else {
            try {
                await setCharBindings('primary', bookName, true);
                await this.refreshAllContext();
                STATE.isManageDirty = true;
                if (bookName) await this.loadBook(bookName);
                UI.renderManageView();
            } catch (e) { toastr.error("绑定失败: " + e.message); }
        }
    },

    async actionImport() { document.getElementById('wb-import-file').click(); },
    
    async actionHandleImport(file) {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const content = JSON.parse(e.target.result);
                let entries = content.entries ? Object.values(content.entries) : content;
                if (!Array.isArray(entries)) entries = [];

                const requestedName = await requestText({
                    title: '导入世界书',
                    label: '世界书名称',
                    confirmLabel: '继续导入',
                    value: file.name.replace(/\.(json|wb)$/i, ''),
                });
                if (!requestedName) return;
                const name = await normalizeBookName(requestedName);

                const exists = await API.worldbookExists(name);
                if (exists) {
                    if (!await confirmAction({
                        title: '覆盖已有世界书',
                        message: `导入文件的条目将替换「${name}」的现有条目。`,
                        confirmLabel: '覆盖并导入',
                        danger: true,
                    })) return;
                }
                if (!exists) await API.createWorldbook(name);
                if (STATE.currentBookName === name) {
                    STATE.entries = this.sortEntries(entries);
                    this.queueEntrySave();
                    await this.flushPendingSave();
                } else {
                    await API.saveBookEntries(name, entries);
                }
                toastr.success(`导入成功: ${name}`);
                await this.refreshAllContext();
                await this.loadBook(name);
            } catch (err) { toastr.error("导入失败: " + err.message); }
        };
        reader.readAsText(file);
    },

    async actionExport() {
        const name = STATE.currentBookName;
        if (!name) return toastr.warning("请先选择一本世界书");
        try {
            await this.flushPendingSave();
            const entries = await API.loadBook(name);
            const entriesObj = {};
            entries.forEach(entry => { entriesObj[entry.uid] = entry; });
            const exportData = { entries: entriesObj };
            const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${name}.json`;
            a.click();
            URL.revokeObjectURL(url);
        } catch (e) { toastr.error("导出失败: " + e.message); }
    },

    async actionExportTxt() {
        const bookName = STATE.currentBookName;
        if (!bookName) return toastr.warning("请先选择一本世界书");

        const opener = document.activeElement;
        const overlay = document.createElement('div');
        overlay.className = 'wb-sort-modal-overlay wb-viewport-overlay';
        overlay.style.zIndex = '25000';
        const group = (scope, label) => `<fieldset class="wb-export-options">
            <legend>${label}</legend>
            <div class="wb-export-grid">
                <button type="button" class="wb-dialog-button" data-type="${scope}-title">包含标题</button>
                <button type="button" class="wb-dialog-button" data-type="${scope}-no-title">仅正文</button>
            </div>
        </fieldset>`;
        overlay.innerHTML = `
            <div class="wb-sort-modal wb-pro-modal wb-export-dialog" role="dialog" aria-modal="true" aria-labelledby="wb-export-title">
                <header class="wb-sort-header">
                    <div><h2 id="wb-export-title">导出为 TXT</h2><p data-book-name></p></div>
                    <button type="button" class="wb-dialog-icon" data-close aria-label="关闭"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                </header>
                <div class="wb-sort-body wb-pro-body">
                    ${group('all', '全部条目')}
                    ${group('enabled', '仅已启用的条目')}
                </div>
            </div>`;
        overlay.querySelector('[data-book-name]').textContent = bookName;
        document.body.appendChild(overlay);
        fitDialogViewport(overlay);
        const close = () => {
            overlay.remove();
            opener?.focus({ preventScroll: true });
        };
        const closeButton = overlay.querySelector('[data-close]');
        closeButton.onclick = close;
        closeButton.focus({ preventScroll: true });
        overlay.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            close();
        });
        overlay.onclick = e => { if (e.target === overlay) close(); };

        const processExport = (type) => {
            try {
                if (STATE.currentBookName !== bookName) return toastr.warning('当前世界书已切换，请重新打开导出。');
                let targetEntries = [...STATE.entries];
                if (type.startsWith('enabled')) targetEntries = targetEntries.filter(e => !e.disable);
                this.sortEntries(targetEntries);

                if (targetEntries.length === 0) return toastr.warning("没有符合条件的条目可导出");
                const includeTitle = !type.includes('no-title');
                let txtContent = "";
                targetEntries.forEach(entry => {
                    const title = entry.comment || '无标题条目';
                    const content = entry.content || '';
                    if (includeTitle) txtContent += `#### ${title}\n${content}\n\n`;
                    else txtContent += `${content}\n\n`;
                });

                const scopeName = type.startsWith('enabled') ? '仅启用' : '所有';
                const formatName = includeTitle ? '含标题' : '无标题';
                const fileName = `${bookName}_${scopeName}_${formatName}.txt`;
                const blob = new Blob([txtContent], { type: 'text/plain' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = fileName;
                a.click();
                URL.revokeObjectURL(url);
                toastr.success(`导出成功: ${fileName}`);
                close();
            } catch (e) { toastr.error("导出失败: " + e.message); }
        };

        overlay.querySelectorAll('[data-type]').forEach(btn => { btn.onclick = () => processExport(btn.dataset.type); });
    },

    async actionCreateNew() {
        const name = await requestText({
            title: '新建世界书',
            label: '世界书名称',
            confirmLabel: '创建世界书',
        });
        if (!name) return;
        if (STATE.allBookNames.includes(name)) return toastr.warning("该名称已存在");
        try {
            const created = await API.createWorldbook(name);
            await this.refreshAllContext();
            await this.loadBook(created);
        } catch (e) { toastr.error("创建失败: " + e.message); }
    },

    async actionDelete() {
        if (STATE.currentBookName) await this.deleteBookDirectly(STATE.currentBookName);
    },

    async actionRename() {
        const bookName = STATE.currentBookName;
        if (!bookName) return;
        const newName = await requestText({
            title: '重命名世界书',
            label: '世界书名称',
            value: bookName,
            confirmLabel: '保存名称',
        });
        if (!newName || newName === bookName) return;
        if (STATE.currentBookName !== bookName || bookLoad) {
            return toastr.warning('当前世界书已切换，请重新选择要重命名的世界书。');
        }
        if (STATE.allBookNames.includes(newName)) return toastr.warning("目标名称已存在");

        try {
            await this.flushPendingSave();
            const renamed = await API.renameWorldbook(bookName, newName);
            await this.refreshAllContext();
            await this.loadBook(renamed);
        } catch (e) { toastr.error("重命名失败: " + e.message); }
    },

    getGlobalConfig() {
        const allMeta = API.getMetadata() || {};
        const config = allMeta['__GLOBAL_CONFIG__'] || {};
        if (config.deleteWbWithChar === undefined) config.deleteWbWithChar = true;
        if (config.showLogButton === undefined) config.showLogButton = false;
        return config;
    },
    
    async saveGlobalConfig(newConfig) {
        const allMeta = API.getMetadata() || {};
        allMeta['__GLOBAL_CONFIG__'] = { ...allMeta['__GLOBAL_CONFIG__'], ...newConfig };
        await API.saveMetadata(allMeta);
    },
    
    registerCharDeleteListener() {
        const es = eventSource;
        const et = event_types;
        if (!es) return;

        es.on(et.CHARACTER_DELETED, async (data) => {
             // 无论是否联级删除，角色已删除 => 绑定映射缓存立即失效
             invalidateBoundBooksCache();

             const config = this.getGlobalConfig();
             if (!config.deleteWbWithChar) return;

             const charObj = data?.character || {};
             const charName = charObj.name || data?.name;
             if (!charName && !charObj.avatar) return;

             // 首选：直接从事件载荷的角色卡数据读取主要世界书。
             // CHARACTER_DELETED 在角色文件已从磁盘删除之后才触发，重新扫描角色列表
             // 是拿不到绑定的；而载荷里的角色对象仍保留 data.extensions.world。
             let bookName = this.extractPrimaryWorld(charObj);

             // 回退：使用删除前构建的绑定缓存快照（保留原缓存，不做即时重建，
             // 否则重建发生在角色删除之后，绑定信息同样会丢失）
             if (!bookName && charName && STATE.boundBooksCache?.data) {
                 for (const [wb, bindInfo] of Object.entries(STATE.boundBooksCache.data)) {
                     if (bindInfo.primary && bindInfo.primary.includes(charName)) {
                         bookName = wb;
                         break;
                     }
                 }
             }

             if (!bookName || typeof bookName !== 'string') return;
             // 世界书必须仍然存在才提示；本地列表过期时会自动刷新一次
             if (!(await API.worldbookExists(bookName))) return;

             UI.showDeleteWbConfirmModal(bookName, async () => {
                 if (STATE.currentBookName === bookName) await this.flushPendingSave();
                 await API.deleteWorldbook(bookName);
                 this.clearDeletedBook(bookName);
                 // 刷新面板数据（书单、下拉框、管理视图）
                 if (document.getElementById(CONFIG.id)) {
                     await this.refreshAllContext();
                     STATE.isManageDirty = true;
                     if (STATE.currentView === 'manage') UI.renderManageView();
                 }
             }, async () => {
                 await this.saveGlobalConfig({ deleteWbWithChar: false });
                 if (STATE.currentView === 'manage') UI.renderManageView();
             });
        });
    },

    /**
     * 从角色卡对象里提取"主要世界书"字段，兼容新旧多种存储位置。
     * @param {object} charObj 角色卡对象（可能是浅层数据）
     * @returns {string|null}
     */
    extractPrimaryWorld(charObj) {
        return extractPrimaryWorld(charObj);
    },

    async removeTagFromWorldbook(bookName, tagToRemove) {
        const meta = STATE.metadata[bookName] || {};
        const tags = meta.tags || [];
        const newTags = tags.filter(tag => tag !== tagToRemove);
        await this.updateMeta(bookName, (meta) => { meta.tags = newTags; });
        STATE.isManageDirty = true;
        const searchInput = document.getElementById('wb-manage-search');
        if (searchInput) {
            UI.renderManageView(searchInput.value);
        } else {
            UI.renderManageView();
        }
    }
};
