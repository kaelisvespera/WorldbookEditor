// api.js

import { getContext } from '../../../extensions.js';
import { getCharaFilename } from '../../../utils.js';
import * as hostApp from '../../../../script.js';
import * as hostWorldInfo from '../../../world-info.js';
import { world_info, world_names, selected_world_info } from '../../../world-info.js';
import { CONFIG, STATE } from './state.js';
import { logger } from './logger.js';

const ownWorldInfoWrites = new WeakSet();
const incompleteMoves = new Map();
let bookChanges = Promise.resolve();

function queueBookChange(change) {
    const pending = bookChanges.then(change);
    bookChanges = pending.catch(() => {});
    return pending;
}

function assertBookNameAvailable(name) {
    if (world_names.some(existing => existing.localeCompare(name, undefined, { sensitivity: 'base' }) === 0)) {
        throw new Error(`世界书已存在：${name}`);
    }
}

export function isOwnWorldInfoWrite(data) {
    return ownWorldInfoWrites.has(data);
}

export async function persistSettings() {
    if (!globalThis.__TAURITAVERN__ || typeof hostApp.saveSettings !== 'function') {
        getContext().saveSettingsDebounced();
        return;
    }
    if (!await hostApp.saveSettings()) throw new Error('酒馆设置写入失败');
}

async function saveDocument(name, data) {
    ownWorldInfoWrites.add(data);
    await getContext().saveWorldInfo(name, data, true);
}

async function readDocument(name) {
    const data = await getContext().loadWorldInfo(name);
    if (!data) throw new Error(`读取世界书失败：${name}`);
    return data;
}

async function deleteDocument(name, options) {
    if (!await API.worldbookExists(name)) return false;
    const context = getContext();
    if (typeof hostWorldInfo.deleteWorldInfo === 'function') {
        try {
            const deleted = await hostWorldInfo.deleteWorldInfo(name, options);
            if (!deleted && world_names.includes(name)) throw new Error(`删除世界书失败：${name}`);
        } catch (error) {
            // TT 的列表刷新可能在文档已删除后抛错。重新确认后再处理相关绑定。
            await context.updateWorldInfoList();
            if (world_names.includes(name)) throw error;
        }
    } else {
        const response = await fetch('/api/worldinfo/delete', {
            method: 'POST',
            headers: context.getRequestHeaders(),
            body: JSON.stringify({ name }),
        });
        await context.updateWorldInfoList();
        if (!response.ok && world_names.includes(name)) throw new Error(`删除世界书失败 (HTTP ${response.status})`);
    }
    if (world_names.includes(name)) throw new Error(`世界书仍在宿主列表中：${name}`);
    for (const [key, move] of incompleteMoves) {
        if (move.sourceName === name || move.targetName === name) incompleteMoves.delete(key);
    }
    invalidateBoundBooksCache();
    return true;
}

async function saveDocumentOrRestore(name, data, previous) {
    try {
        await saveDocument(name, data);
    } catch (error) {
        // TT 暂存立即保存失败的文档。恢复原快照，避免之后自动提交这次部分操作。
        if (globalThis.__TAURITAVERN__) {
            await saveDocument(name, previous).catch(restoreError => logger.warn('恢复写入失败前的世界书快照失败', restoreError));
        }
        throw error;
    }
}

async function postJson(path, body, errorMessage) {
    const response = await fetch(path, {
        method: 'POST',
        headers: getContext().getRequestHeaders(),
        body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${errorMessage} (HTTP ${response.status})`);
    return response.json();
}

export async function normalizeBookName(name) {
    if (!globalThis.__TAURITAVERN__) return name;
    const result = await postJson('/api/worldinfo/sanitize-name', { name, importFilename: false }, '世界书名称无效');
    if (!result.name) throw new Error('世界书名称无效');
    return result.name;
}

export async function mergePrimaryWorld(characters, name, { allowPartial = false } = {}) {
    const avatars = characters.map(character => character.avatar);
    const result = await postJson('/api/characters/merge-attributes', {
        avatars,
        data: { data: { extensions: { world: name } } },
    }, '角色主要世界书绑定写入失败');
    const updated = new Set(result.updated || []);
    for (const character of characters) {
        if (!updated.has(character.avatar)) continue;
        character.data ??= {};
        character.data.extensions ??= {};
        character.data.extensions.world = name;
    }
    const context = getContext();
    const active = context.characters?.[context.characterId];
    if (active && updated.has(active.avatar)) {
        const field = document.getElementById('character_world');
        if (field) field.value = name;
        hostWorldInfo.setWorldInfoButtonClass?.(context.characterId);
    }
    if (updated.size) invalidateBoundBooksCache();
    if (!allowPartial && avatars.some(avatar => !updated.has(avatar))) {
        throw new Error('部分角色的主要世界书绑定写入失败');
    }
    return updated;
}

export function setGlobalBindings(names) {
    selected_world_info.splice(0, selected_world_info.length, ...names);
    world_info.globalSelect = selected_world_info;
    const select = document.getElementById('world_info');
    if (select) {
        const selected = new Set(names);
        for (const option of select.options) {
            option.selected = option.value !== '' && selected.has(world_names[Number(option.value)]);
        }
        globalThis.$?.(select).trigger('change.select2');
    }
}

/**
 * [兼容性 Polyfill] 更新角色主要世界书
 */
export async function charUpdatePrimaryWorld(name) {
    const context = getContext();
    const charId = context.characterId;
    if (charId === undefined || charId === null) return;

    const character = context.characters[charId];
    if (!character) return;

    if ((character.data?.extensions?.world || '') === name) return;
    if (globalThis.__TAURITAVERN__) {
        await mergePrimaryWorld([character], name);
        return;
    }
    if (typeof hostWorldInfo.charUpdatePrimaryWorld === 'function') {
        await hostWorldInfo.charUpdatePrimaryWorld(name);
        return;
    }
    character.data ??= {};
    if (!character.data.extensions) character.data.extensions = {};
    character.data.extensions.world = name;

    const uiSelect = document.getElementById('character_world');
    if (uiSelect) {
        uiSelect.value = name;
        uiSelect.dispatchEvent(new Event('change'));
    }

    const setWorldBtn = document.getElementById('set_character_world');
    if (setWorldBtn) {
        if (name) setWorldBtn.classList.add('world_set');
        else setWorldBtn.classList.remove('world_set');
    }

    if (context.saveCharacterDebounced) {
        context.saveCharacterDebounced();
    }
}

/**
 * [兼容性 Polyfill] 设置角色辅助世界书列表
 */
export function charSetAuxWorlds(fileName, books, save = true) {
    const context = getContext();

    if (!fileName) return;
    if (!world_info.charLore) world_info.charLore = [];

    const idx = world_info.charLore.findIndex(e => e.name === fileName);

    if (books.length === 0) {
        if (idx !== -1) world_info.charLore.splice(idx, 1);
    } else if (idx === -1) {
        world_info.charLore.push({ name: fileName, extraBooks: books });
    } else {
        world_info.charLore[idx].extraBooks = books;
    }

    if (save && context.saveSettingsDebounced) {
        context.saveSettingsDebounced();
    }
}

/**
 * 处理不同类型的世界书绑定
 */
export async function setCharBindings(type, worldName, isEnabled) {
    const context = getContext();

    // Common character info
    let charId = context.characterId;
    let character = null;
    if (charId !== undefined && charId !== null) {
        character = context.characters[charId];
    }
    const charName = character?.name || 'Unknown';

    if (type === 'primary') {
        if (!character) return;
        const oldPrimary = character.data?.extensions?.world || null;
        const targetName = isEnabled ? worldName : '';
        await charUpdatePrimaryWorld(targetName);
        // Remove from old primary if different
        if (oldPrimary && oldPrimary !== targetName) {
            updateBoundBooksCacheEntry(oldPrimary, {
                primary: { add: [], remove: [charName] }
            });
        }
        // Add to new primary if any
        if (targetName) {
            updateBoundBooksCacheEntry(targetName, {
                primary: { add: [charName], remove: [] }
            });
        }
        return;
    }

    if (type === 'auxiliary') {
        if (!character) return;
        const charAvatar = character.avatar;
        const charFileName = getCharaFilename(null, { manualAvatarKey: charAvatar });

        const charLoreEntry = world_info.charLore?.find(e => e.name === charFileName);
        let currentBooks = charLoreEntry ? [...charLoreEntry.extraBooks] : [];

        if (isEnabled) {
            if (!currentBooks.includes(worldName)) currentBooks.push(worldName);
        } else {
            currentBooks = currentBooks.filter(name => name !== worldName);
        }

        charSetAuxWorlds(charFileName, currentBooks, false);
        await persistSettings();

        // Only the target worldbook's aux changes
        updateBoundBooksCacheEntry(worldName, {
            aux: { add: isEnabled ? [charName] : [], remove: isEnabled ? [] : [charName] }
        });
        return;
    }

    if (type === 'chat') {
        if (!context.chatId || !context.chatMetadata) return;
        const previous = context.chatMetadata.world_info;
        if (!isEnabled && worldName && previous !== worldName) return;
        const next = isEnabled ? worldName : '';
        if ((previous || '') === next) return;
        if (next) context.chatMetadata.world_info = next;
        else delete context.chatMetadata.world_info;
        try {
            if (typeof context.saveMetadata === 'function') {
                if (await context.saveMetadata() === false) throw new Error('聊天世界书绑定写入失败');
            }
            else context.saveMetadataDebounced();
        } catch (error) {
            if (previous) context.chatMetadata.world_info = previous;
            else delete context.chatMetadata.world_info;
            throw error;
        }
        invalidateBoundBooksCache();
        return;
    }

    if (type === 'global') {
        const previous = [...selected_world_info];
        const next = new Set(previous);
        if (isEnabled) next.add(worldName);
        else next.delete(worldName);
        setGlobalBindings([...next]);
        try {
            await persistSettings();
        } catch (error) {
            setGlobalBindings(previous);
            throw error;
        }
        updateBoundBooksCacheEntry(worldName, { global: isEnabled });
        if (hostApp.event_types?.WORLDINFO_SETTINGS_UPDATED) {
            await hostApp.eventSource.emit(hostApp.event_types.WORLDINFO_SETTINGS_UPDATED);
        }
        return;
    }

    logger.warn(`Unknown binding type: ${type}`);
}

export function invalidateBoundBooksCache() {
    STATE.boundBooksCacheVersion++;
    STATE.boundBooksCache = null;
}

/**
 * 从角色卡对象里提取"主要世界书"字段，兼容新旧多种存储位置。
 * @param {object} charObj 角色卡对象（可以是浅层列表数据）
 * @returns {string|null}
 */
export function extractPrimaryWorld(charObj) {
    if (!charObj) return null;
    const d = charObj.data || {};
    if (globalThis.__TAURITAVERN__) {
        const name = d.extensions?.world;
        return typeof name === 'string' && name ? name : null;
    }
    const candidates = [
        d.extensions?.world,
        d.world,
        d.world_info,
        d.lorebook,
        (d.character_book && typeof d.character_book === 'object' ? d.character_book.name : null),
        (typeof d.character_book === 'string' ? d.character_book : null),
        charObj.world,
    ];
    for (const c of candidates) {
        if (typeof c === 'string' && c.trim()) return c.trim();
    }
    return null;
}

function updateBoundBooksCacheEntry(bookName, delta) {
    if (!bookName) return;
    if (!STATE.boundBooksCache || STATE.boundBooksCache.version !== STATE.boundBooksCacheVersion) {
        return; // Cache invalid – skip incremental update, will rebuild later.
    }
    const cacheData = STATE.boundBooksCache.data;
    if (!cacheData[bookName]) {
        cacheData[bookName] = { primary: [], aux: [], global: false, chat: [] };
    }
    const entry = cacheData[bookName];

    // Primary updates
    if (delta.primary) {
        if (Array.isArray(delta.primary.add)) {
            for (const name of delta.primary.add) {
                if (!entry.primary.includes(name)) entry.primary.push(name);
            }
        }
        if (Array.isArray(delta.primary.remove)) {
            entry.primary = entry.primary.filter(name => !delta.primary.remove.includes(name));
        }
    }

    // Auxiliary updates
    if (delta.aux) {
        if (Array.isArray(delta.aux.add)) {
            for (const name of delta.aux.add) {
                if (!entry.aux.includes(name)) entry.aux.push(name);
            }
        }
        if (Array.isArray(delta.aux.remove)) {
            entry.aux = entry.aux.filter(name => !delta.aux.remove.includes(name));
        }
    }

    // Global flag update
    if (typeof delta.global === 'boolean') {
        entry.global = delta.global;
    }

    // Chat binding updates
    if (delta.chat) {
        if (Array.isArray(delta.chat.add)) {
            for (const item of delta.chat.add) {
                if (!item || typeof item !== 'object') continue;
                const exists = entry.chat.some(c => c.charName === item.charName && c.chatName === item.chatName);
                if (!exists) entry.chat.push(item);
            }
        }
        if (Array.isArray(delta.chat.remove)) {
            entry.chat = entry.chat.filter(c => !delta.chat.remove.some(r => r && c.charName === r.charName && c.chatName === r.chatName));
        }
    }
}

export const API = {
    async getAllBookNames() {
        return getContext().getWorldInfoNames?.() ?? [...(world_names || [])];
    },

    /**
     * 以实时数据校验世界书是否存在（本地列表过期时刷新一次）。
     * @param {string} name
     * @returns {Promise<boolean>}
     */
    async worldbookExists(name) {
        if (!name) return false;
        if ((world_names || []).includes(name)) return true;
        try {
            await getContext().updateWorldInfoList();
        } catch (e) {
            logger.warn('Failed to refresh world info list while checking existence:', e);
        }
        return (world_names || []).includes(name);
    },

    async getCharBindings() {
        const context = getContext();
        const charId = context.characterId;
        if (charId === undefined || charId === null) return { primary: null, additional: [] };

        const character = context.characters[charId];
        if (!character) return { primary: null, additional: [] };

        const primary = character.data?.extensions?.world || null;

        let additional = [];
        const charFileName = getCharaFilename(null, { manualAvatarKey: character.avatar });

        const charLore = world_info.charLore || [];
        const entry = charLore.find(e => e.name === charFileName);
        if (entry && Array.isArray(entry.extraBooks)) {
            additional = [...entry.extraBooks];
        }

        return { primary, additional };
    },

    async getGlobalBindings() {
        return [...(selected_world_info || [])];
    },

    async getChatBinding() {
        const context = getContext();
        return context.chatMetadata?.world_info || null;
    },

    async loadBook(name) {
        if (!await this.worldbookExists(name)) throw new Error(`世界书不存在：${name}`);
        const data = await readDocument(name);

        const safeEntries = data.entries ? structuredClone(data.entries) : {};
        const entries = Object.values(safeEntries);
        return entries.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    },

    async saveBookEntries(name, entriesArray) {
        if (!name || !Array.isArray(entriesArray)) {
            logger.warn("Save aborted: Invalid name or entries.");
            return;
        }

        const snapshot = structuredClone(entriesArray);
        return queueBookChange(async () => {
            if (!await this.worldbookExists(name)) throw new Error(`世界书不存在：${name}`);
            const oldData = await readDocument(name);
            const newEntries = Object.fromEntries(snapshot.map(entry => [entry.uid, {
                ...oldData?.entries?.[entry.uid], ...entry,
            }]));
            await saveDocument(name, { ...oldData, entries: newEntries });
        });
    },

    saveEntryFields(name, uid, patch) {
        const changes = structuredClone(patch);
        return queueBookChange(async () => {
            if (!await this.worldbookExists(name)) throw new Error(`世界书不存在：${name}`);
            const document = await readDocument(name);
            const previous = document.entries?.[uid];
            if (!previous) throw new Error('原生世界书中已找不到该条目');
            const entry = { ...previous, ...changes };
            const next = { ...document, entries: { ...document.entries, [uid]: entry } };
            await saveDocumentOrRestore(name, next, document);
            if (!globalThis.__TAURITAVERN__) {
                // ST 的保存接口不检查 HTTP 状态，直接从原生接口核对落盘字段。
                try {
                    const persisted = await postJson('/api/worldinfo/get', { name }, '核对原生世界书失败');
                    const saved = persisted.entries?.[uid];
                    if (!saved || Object.keys(changes).some(key => JSON.stringify(saved[key]) !== JSON.stringify(changes[key]))) {
                        throw new Error('酒馆没有保存此次修改，可以重试');
                    }
                } catch (error) {
                    hostWorldInfo.worldInfoCache?.set(name, document);
                    throw error;
                }
            }
            return structuredClone(entry);
        });
    },

    transferBookEntries(sourceName, uids, targetName, move = false) {
        if (move && sourceName === targetName) throw new Error('移动条目需要选择另一本世界书');
        const selected = new Set(Array.from(uids, String));
        return queueBookChange(async () => {
            if (!await this.worldbookExists(sourceName) || !await this.worldbookExists(targetName)) {
                throw new Error('源世界书或目标世界书已不存在');
            }
            const source = await readDocument(sourceName);
            const entries = Object.values(source.entries || {});
            const originals = entries.filter(entry => selected.has(String(entry.uid)));
            if (!originals.length || originals.length !== selected.size) throw new Error('选中的条目已变更，请重新选择');
            const target = sourceName === targetName ? source : await readDocument(targetName);
            const moveKey = move ? JSON.stringify([sourceName, targetName, [...selected].sort()]) : null;
            const previousMove = moveKey && incompleteMoves.get(moveKey);
            if (previousMove) {
                const copiesIntact = previousMove.copies.every(([uid, value]) => JSON.stringify(target.entries?.[uid]) === value);
                if (previousMove.source !== JSON.stringify(originals) || !copiesIntact) {
                    throw new Error('上次移动已写入目标，书中条目随后发生变化。请核对源条目及副本');
                }
            } else {
                const targetEntries = { ...target.entries };
                const used = new Set(Object.values(targetEntries).map(entry => String(entry.uid)));
                let uid = 0;
                let lastDisplayIndex = Object.values(targetEntries).reduce((index, entry) =>
                    Math.max(index, Number.isFinite(entry.displayIndex) ? entry.displayIndex : -1), -1);
                const copies = originals.map(original => {
                    while (used.has(String(uid)) || Object.hasOwn(targetEntries, uid)) uid++;
                    const copy = {
                        ...structuredClone(original),
                        uid: uid++,
                        displayIndex: ++lastDisplayIndex,
                    };
                    if (sourceName === targetName) copy.comment = `${original.comment || '未命名'}（副本）`;
                    targetEntries[copy.uid] = copy;
                    return copy;
                });
                await saveDocumentOrRestore(targetName, { ...target, entries: targetEntries }, target);
                if (!move) {
                    return {
                        count: copies.length,
                        entries: sourceName === targetName ? structuredClone(Object.values(targetEntries)) : null,
                    };
                }
                incompleteMoves.set(moveKey, {
                    sourceName,
                    targetName,
                    source: JSON.stringify(originals),
                    copies: copies.map(copy => [copy.uid, JSON.stringify(copy)]),
                });
            }
            const remaining = Object.entries(source.entries || {}).filter(([, entry]) => !selected.has(String(entry.uid)));
            try {
                await saveDocumentOrRestore(sourceName, { ...source, entries: Object.fromEntries(remaining) }, source);
            } catch (error) {
                throw new Error(`已复制到「${targetName}」，源书删除未完成。重新执行同一移动可重试删除。${error.message}`, { cause: error });
            }
            incompleteMoves.delete(moveKey);
            return { count: originals.length, entries: structuredClone(remaining.map(([, entry]) => entry)) };
        });
    },

    async getAllBoundBookNames(forceRefresh = false) {
        // Return cached result if valid
        if (!forceRefresh && STATE.boundBooksCache && STATE.boundBooksCache.version === STATE.boundBooksCacheVersion) {
            return STATE.boundBooksCache.data;
        }

        const isTauriTavern = Boolean(globalThis.__TAURITAVERN__);
        let context = getContext();
        // 仅在角色列表尚未加载时才补一次全量请求；正常情况下直接复用内存列表：
        // /api/characters/all 需要服务端逐个读取角色卡文件，数百角色时开销可观。
        if (!isTauriTavern && typeof context.getCharacters === 'function' && (!context.characters || context.characters.length === 0)) {
            await context.getCharacters();
            context = getContext();
        }

        const version = STATE.boundBooksCacheVersion;
        const characters = context.characters || [];
        const boundMap = Object.create(null);

        const initBook = (name) => {
            if (name && !boundMap[name]) {
                boundMap[name] = { primary: [], aux: [], global: false, chat: [] };
            }
        };

        // 处理 Persona (用户画像) 绑定的世界书
        const pus = context.powerUserSettings || {};
        if (pus.persona_descriptions) {
            Object.keys(pus.persona_descriptions).forEach(avatarId => {
                const pData = pus.persona_descriptions[avatarId];
                if (pData && pData.lorebook) {
                    initBook(pData.lorebook);
                    const niceName = (pus.personas && pus.personas[avatarId]) ? pus.personas[avatarId] : avatarId;
                    const displayName = `👤用户: ${niceName}`;
                    if (!boundMap[pData.lorebook].primary.includes(displayName)) {
                        boundMap[pData.lorebook].primary.push(displayName);
                    }
                }
            });
        }

        // 角色分批扫描：优先从内存中的列表数据直接读取绑定。
        // 浅层角色数据（performance.lazyLoadCharacters）同样带有 data.extensions.world，
        // 因此绝大多数情况下无需再逐个请求 /api/characters/get。
        const avatarToName = new Map();
        const addPrimary = (character, name) => {
            if (!name) return;
            initBook(name);
            const displayName = character.name || '未知角色';
            if (!boundMap[name].primary.includes(displayName)) boundMap[name].primary.push(displayName);
        };
        const shallow = [];
        for (const character of characters) {
            if (!character?.avatar) continue;
            avatarToName.set(getCharaFilename(null, { manualAvatarKey: character.avatar }), character.name || character.avatar);
            // TT 的浅层角色列表也始终提供权威的 extensions.world 字段。
            const primary = extractPrimaryWorld(character);
            addPrimary(character, primary);
            if (!isTauriTavern && !primary && character.shallow) shallow.push(character);
        }
        const batchSize = 30;
        for (let i = 0; i < shallow.length; i += batchSize) {
            await Promise.all(shallow.slice(i, i + batchSize).map(async character => {
                try {
                    const card = await postJson('/api/characters/get', { avatar_url: character.avatar }, '读取角色失败');
                    addPrimary(character, extractPrimaryWorld(card));
                } catch (error) {
                    logger.warn('Failed to load full character:', character.name, error);
                }
            }));
        }

        for (const name of selected_world_info) {
            if (!name) continue;
            initBook(name);
            boundMap[name].global = true;
        }

        // 附加世界书（charLore）与当前聊天绑定都保存在内存设置里，无额外 I/O，直接并入映射，
        // 让"附加/聊天"绑定在管理视图详情里不再恒为空。
        const charLore = world_info.charLore || [];
        for (const entry of charLore) {
            if (!entry || !Array.isArray(entry.extraBooks)) continue;
            const displayName = avatarToName.get(String(entry.name)) || entry.name;
            for (const wb of entry.extraBooks) {
                if (typeof wb !== 'string' || !wb) continue;
                initBook(wb);
                if (displayName && !boundMap[wb].aux.includes(displayName)) {
                    boundMap[wb].aux.push(displayName);
                }
            }
        }

        const curChatWb = context.chatMetadata?.world_info;
        if (curChatWb && typeof curChatWb === 'string') {
            initBook(curChatWb);
            const group = context.groups?.find(group => String(group.id) === String(context.groupId));
            const charName = group?.name || context.characters?.[context.characterId]?.name;
            const chatName = String(context.chatId || '').replace(/\.jsonl$/, '');
            if (charName) {
                const exists = boundMap[curChatWb].chat.some(c => c.charName === charName && c.chatName === chatName);
                if (!exists) boundMap[curChatWb].chat.push({ charName, chatName });
            }
        }

        // 缓存结果
        if (version !== STATE.boundBooksCacheVersion) return this.getAllBoundBookNames();
        STATE.boundBooksCache = { data: boundMap, version };
        return boundMap;
    },

    getMetadata() {
        const context = getContext();
        return context.extensionSettings[CONFIG.settingsKey] || {};
    },
    async saveMetadata(data) {
        const context = getContext();
        context.extensionSettings[CONFIG.settingsKey] = data;
        context.saveSettingsDebounced();
    },

    async createWorldbook(name) {
        return queueBookChange(async () => {
            const canonical = await normalizeBookName(name);
            const context = getContext();
            await context.updateWorldInfoList();
            assertBookNameAvailable(canonical);
            await saveDocument(canonical, { entries: {} });
            await context.updateWorldInfoList();
            return canonical;
        });
    },

    async deleteWorldbook(name, options) {
        return queueBookChange(() => deleteDocument(name, options));
    },

    async deleteBooks(names) {
        return queueBookChange(async () => {
            const deleted = [];
            const failed = [];
            const cleanupErrors = [];
            for (const name of new Set(names)) {
                try {
                    if (await deleteDocument(name, { saveLinkedCharacter: false })) deleted.push(name);
                    else failed.push({ name, error: '宿主列表中已无此书' });
                } catch (error) {
                    failed.push({ name, error: error.message });
                }
            }
            if (!deleted.length) return { deleted, failed, cleanupErrors };
            const removed = new Set(deleted);
            const context = getContext();
            const linked = (context.characters || []).filter(card => card?.avatar && removed.has(card.data?.extensions?.world));
            if (linked.length) {
                try {
                    const updated = await mergePrimaryWorld(linked, '', { allowPartial: true });
                    for (const card of linked) {
                        if (!updated.has(card.avatar)) cleanupErrors.push(`角色「${card.name || card.avatar}」的主要绑定未清理`);
                    }
                } catch (error) {
                    cleanupErrors.push(error.message);
                }
            }

            const aux = world_info.charLore || [];
            const global = selected_world_info.filter(name => !removed.has(name));
            const globalChanged = global.length !== selected_world_info.length;
            if (globalChanged) setGlobalBindings(global);
            let auxChanged = false;
            for (const entry of aux) {
                if (!entry.extraBooks?.some(name => removed.has(name))) continue;
                entry.extraBooks = entry.extraBooks.filter(name => !removed.has(name));
                auxChanged = true;
            }
            if (auxChanged) world_info.charLore = aux.filter(entry => entry.extraBooks?.length);
            let settingsChanged = globalChanged || auxChanged;
            const powerUser = context.powerUserSettings;
            if (removed.has(powerUser?.persona_description_lorebook)) {
                powerUser.persona_description_lorebook = '';
                settingsChanged = true;
            }
            for (const persona of Object.values(powerUser?.persona_descriptions || {})) {
                if (!removed.has(persona?.lorebook)) continue;
                persona.lorebook = '';
                settingsChanged = true;
            }
            if (settingsChanged) {
                try {
                    await persistSettings();
                } catch (error) {
                    cleanupErrors.push(error.message);
                }
            }
            const chatBook = getContext().chatMetadata?.world_info;
            if (removed.has(chatBook)) {
                try {
                    await setCharBindings('chat', chatBook, false);
                } catch (error) {
                    cleanupErrors.push(error.message);
                }
            }
            invalidateBoundBooksCache();
            return { deleted, failed, cleanupErrors };
        });
    },

    async renameWorldbook(oldName, newName) {
        return queueBookChange(async () => {
            const context = getContext();
            const canonical = await normalizeBookName(newName);
            await context.updateWorldInfoList();
            if (!world_names.includes(oldName)) throw new Error(`世界书不存在：${oldName}`);
            assertBookNameAvailable(canonical);
            const data = await readDocument(oldName);
            await saveDocument(canonical, data);
            try {
                await context.updateWorldInfoList();
                if (globalThis.__TAURITAVERN__) {
                    const linked = (context.characters || []).filter(card => card?.avatar && extractPrimaryWorld(card) === oldName);
                    if (linked.length) await mergePrimaryWorld(linked, canonical);
                } else if ((await this.getCharBindings()).primary === oldName) {
                    await charUpdatePrimaryWorld(canonical);
                }

                for (const entry of world_info.charLore || []) {
                    if (!entry.extraBooks?.includes(oldName)) continue;
                    entry.extraBooks = [...new Set(entry.extraBooks.map(name => name === oldName ? canonical : name))];
                }
                const settings = context.powerUserSettings;
                if (settings?.persona_description_lorebook === oldName) settings.persona_description_lorebook = canonical;
                for (const persona of Object.values(settings?.persona_descriptions || {})) {
                    if (persona?.lorebook === oldName) persona.lorebook = canonical;
                }
                if (selected_world_info.includes(oldName)) {
                    setGlobalBindings(selected_world_info.map(name => name === oldName ? canonical : name));
                }
                if (context.chatMetadata?.world_info === oldName) await setCharBindings('chat', canonical, true);

                const metadata = this.getMetadata();
                if (Object.hasOwn(metadata, oldName)) {
                    Object.defineProperty(metadata, canonical, {
                        value: metadata[oldName], writable: true, enumerable: true, configurable: true,
                    });
                    context.extensionSettings[CONFIG.settingsKey] = metadata;
                }
                await persistSettings();
                await deleteDocument(oldName, { saveLinkedCharacter: false });
                if (Object.hasOwn(metadata, oldName)) {
                    delete metadata[oldName];
                    await this.saveMetadata(metadata);
                }
                return canonical;
            } catch (error) {
                invalidateBoundBooksCache();
                throw new Error(`已写入「${canonical}」。重命名未完整结束，请核对新书和原世界书「${oldName}」。${error.message}`, { cause: error });
            }
        });
    }
};
