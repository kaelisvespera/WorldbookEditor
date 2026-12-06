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
        version: '2.6.5',
        changes: [
            '角色绑定分为「选择角色」和「绑定方式」，往返会保留已选角色、世界书和搜索内容。',
            '分组列表可以直接进入标签编辑。世界书对比和引用详情改用更清楚的列表，点开就能查看具体条目或绑定。',
            '新建、重命名、导入覆盖和删除等操作统一使用插件内的弹窗。修复了手机上部分世界书下拉框和标签筛选被挡住的问题。',
            '条目编辑的高级设置可以修改插入位置、深度和消息角色。查找和替换沿用黑白样式，范围和预览更容易辨认。',
        ],
    },
    {
        version: '2.6.4',
        changes: [
            '查找和替换支持在弹窗里搜索、勾选指定条目。打开时会带入编辑页已经选中的条目。',
            '重排查找和替换界面，写清会改到哪些文字，并在预览中标出替换前后的变化。',
            '打开弹窗时不再自动弹出手机键盘，预览和应用按钮留在底栏。',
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
