// state.js

export const CONFIG = {
    id: 'enhanced-wb-panel-v6',
    btnId: 'wb-menu-btn-v6',
    settingsKey: 'WorldbookEditor_Metadata',
    showLogButton: false, // 开发者日志按钮开关，默认关闭
    colors: {
        accent: '#7c5cbd',
    }
};

export const THEME_KEY = 'wb_ctx_theme';

export const RELEASE_NOTES = [
    {
        version: '2.6.0',
        changes: [
            '编辑页加入条目多选、批量改位置与启停、查找替换预览、复制和跨书移动。',
            '条目编辑补充次要关键词、激活角色、递归和其他高级字段。绑定页支持直接管理多个角色。',
            '管理页加入相似书名筛选、按需比较和按本核验的批量删除。',
        ],
    },
    {
        version: '2.5.1',
        changes: [
            '适配 TauriTavern 2.5.1。世界书编辑等待写入完成，切书和关闭面板时会保存当前编辑，写入失败可重试。',
            '修复角色主要世界书、全局世界书和聊天世界书绑定。重命名时同步角色、用户画像、当前聊天的绑定及插件分组。',
            '大世界书切换后取消旧书的排队 Token 计数。角色绑定列表直接使用 TT 的角色摘要，排序和编辑减少重复刷新。',
        ],
    },
];

export const STATE = {
    currentView: 'editor', // 'editor' | 'binding' | 'manage'
    currentBookName: null,

    isInitialized: false,
    isManageDirty: true,

    entries: [],
    allBookNames: [],
    metadata: {},

    manageFilters: {
        global: true,
        primary: true,
        aux: true,
        chat: true
    },
    manageTab: 'worldbook',
    manageExpandedGroups: new Set(),

    boundBooksSet: {},

    bindings: {
        char: { primary: null, additional: [] },
        global: [],
        chat: null
    },

    boundBooksCacheVersion: 0,
    boundBooksCache: null
};

export const WI_POSITION_MAP = {
    0: 'before_character_definition',
    1: 'after_character_definition',
    2: 'before_author_note',
    3: 'after_author_note',
    4: 'at_depth',
    5: 'before_example_messages',
    6: 'after_example_messages',
    7: 'outlet',
};

export const WI_POSITION_MAP_REV = Object.fromEntries(
    Object.entries(WI_POSITION_MAP).map(([k, v]) => [v, parseInt(k)])
);
