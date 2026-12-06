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
        version: '2.6.4',
        changes: [
            '查找和替换支持在弹窗里搜索、勾选指定条目。打开时会带入编辑页已经选中的条目。',
            '重排查找和替换界面，写清会改到哪些文字，并在预览中标出替换前后的变化。',
            '打开弹窗时不再自动弹出手机键盘，预览和应用按钮留在底栏。',
        ],
    },
    {
        version: '2.6.3',
        changes: [
            '整理书库重新排版。搜索、筛选和分页可在窄屏完整显示，比较结果独立展示，返回时保留选择。',
            '修复长书名挤出编辑按钮、绑定选择器和详情关闭按钮的问题。',
            '调整上下文预览、统计、排序和日志等弹窗的滚动与布局，方便在手机上查看和操作。',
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
