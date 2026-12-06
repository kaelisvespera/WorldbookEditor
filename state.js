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
        version: '2.6.1',
        changes: [
            '收紧手机端的导航与多选工具栏，给条目列表留出更多位置。',
            '条目编辑分为「正文」与「高级设置」。切换时保留草稿，取消与保存始终位于底栏。',
            '关键词每行输入一个，保存时写入宿主世界书的原生条目。写入失败时可在弹窗内重试。',
        ],
    },
    {
        version: '2.6.0',
        changes: [
            '编辑页加入条目多选、批量改位置与启停、查找替换预览、复制和跨书移动。',
            '条目编辑补充次要关键词、激活角色、递归和其他高级字段。绑定页支持直接管理多个角色。',
            '管理页加入相似书名筛选、按需比较和按本核验的批量删除。',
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
