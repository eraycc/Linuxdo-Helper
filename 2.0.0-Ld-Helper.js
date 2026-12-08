// ==UserScript==
// @name         Ld-Helper
// @namespace    https://github.com/quantumcat
// @version      2.0.0
// @description  智能阅读助手 - 支持防检测、悬浮球、悬浮窗配置、自动浏览、点赞管理
// @author       quantumcat
// @license      MIT
// @icon         https://www.google.com/s2/favicons?domain=linux.do
// @match        https://linux.do/*
// @match        https://idcflare.com/*
// @match        https://cdk.linux.do/*
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        unsafeWindow
// @connect      connect.linux.do
// @connect      credit.linux.do
// @connect      cdk.linux.do
// @connect      linux.do
// @connect      *
// @require      https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js
// @run-at       document-idle
// ==/UserScript==

// ============================================================
// 1. 配置 - 含防检测参数
// ============================================================
const CONFIG = {
    scroll: {
        // 正常滚动参数
        minSpeed: 10,
        maxSpeed: 15,
        minDistance: 2,
        maxDistance: 4,
        stepMultiplier: 2.5,
        checkInterval: 500,
        fastScrollChance: 0.08,
        fastScrollMin: 80,
        fastScrollMax: 200,

        // 完整阅读（模拟人阅读）参数
        fullTopicBacktrackChance: 8,        // 回滚概率（%）
        fullTopicSlowChance: 24,            // 慢速阅读概率（%）
        fullTopicSmallStepMinRatio: 0.05,   // 小步长最小比例（视口高度）
        fullTopicSmallStepMaxRatio: 0.09,
        fullTopicNormalStepMinRatio: 0.09,
        fullTopicNormalStepMaxRatio: 0.18,
        fullTopicBacktrackMinRatio: 0.02,
        fullTopicBacktrackMaxRatio: 0.05,
        fullTopicMinStep: 160,
        fullTopicNormalMinSpeed: 260,       // 正常阅读速度（ms）
        fullTopicNormalMaxSpeed: 520,
        fullTopicSlowMinSpeed: 520,         // 慢速阅读速度（ms）
        fullTopicSlowMaxSpeed: 900,
        fullTopicBacktrackMinSpeed: 180,
        fullTopicBacktrackMaxSpeed: 360,
        bottomSettleChecks: 3,
        bottomSettleDelay: 800,
        readConfirmationChecks: 12,
        readConfirmationDelay: 1000,
        readConfirmationClearChecks: 2,
        readConfirmationNudgePixels: 6
    },
    time: {
        browseTime: 3600000,      // 1小时
        restTime: 600000,         // 10分钟
        minPause: 300,
        maxPause: 500,
        loadWait: 1500,
        topicLoadingTimeout: 25000,
        // 新增：跳转后默认等待间隔
        topicNavigateWaitMin: 1000,
        topicNavigateWaitMax: 8000,
        // 新增：阅读后休息（分钟级别）
        readRestMinutes: 30,      // 阅读30分钟后休息
        readRestDuration: 5       // 休息5分钟
    },
    article: {
        commentLimit: 5000,
        topicListLimit: 100,
        retryLimit: 3,
        ultraLikeInitialWait: 2000,
        ultraLikeScrollStep: 700,
        ultraLikeScanDelay: 700,
        ultraLikeSettleRounds: 2,
        activeCooldownProbeEnabled: false
    },
    // 防检测：点赞上限配置
    levelRequirements: {
        0: { topics_entered: 5, posts_read_count: 30, time_read: 600 },
        1: { days_visited: 15, likes_given: 1, likes_received: 1, post_count: 3, topics_entered: 20, posts_read_count: 100, time_read: 3600 }
    },
    mustRead: {
        posts: [
            { id: '1051', url: 'https://linux.do/t/topic/1051/' },
            { id: '5973', url: 'https://linux.do/t/topic/5973' },
            { id: '102770', url: 'https://linux.do/t/topic/102770' },
            { id: '154010', url: 'https://linux.do/t/topic/154010' },
            { id: '149576', url: 'https://linux.do/t/topic/149576' },
            { id: '22118', url: 'https://linux.do/t/topic/22118' }
        ],
        likesNeeded: 5
    },
    likeAllowedCategories: {
        allowed: ['开发调优', '国产替代', '资源荟萃', '文档共建', '非我莫属', '读书成诗', '前沿快讯', '福利羊毛', '搞七捻三', '社区孵化', '运营反馈'],
        excluded: ['网盘资源', '跳蚤市场', '深海幽域', '积分乐园', '扬帆起航']
    },
    // 默认UI配置
    ui: {
        floatBallSize: 48,
        floatBallOpacity: 0.85,
        floatWindowWidth: 320,
        floatWindowHeight: 480,
        floatWindowOpacity: 0.95,
        theme: 'purple'
    }
};

// ============================================================
// 2. 工具函数
// ============================================================
const Utils = {
    random: (min, max) => Math.floor(Math.random() * (max - min + 1)) + min,
    sleep: (ms) => new Promise(resolve => setTimeout(resolve, ms)),
    isPageLoaded: () => document.querySelectorAll('.loading, .infinite-scroll').length === 0,
    isNearBottom: () => {
        const { scrollHeight, clientHeight, scrollTop } = document.documentElement;
        return (scrollTop + clientHeight) >= (scrollHeight - 200);
    },
    debounce: (func, wait) => {
        let timeout;
        return function (...args) {
            clearTimeout(timeout);
            timeout = setTimeout(() => func.apply(this, args), wait);
        };
    },
    clamp: (val, min, max) => Math.min(Math.max(val, min), max),
    // 生成随机滑动距离（模拟人阅读）
    randomScrollDistance: (viewportHeight) => {
        // 人阅读时滑动距离在 50-300px 之间随机，偶尔会回滚
        const base = Utils.random(50, Math.min(300, viewportHeight * 0.3));
        // 8%概率回滚
        if (Math.random() < 0.08) return -Utils.random(20, 80);
        // 5%概率大幅跳跃
        if (Math.random() < 0.05) return Utils.random(400, Math.min(600, viewportHeight * 0.6));
        return base;
    },
    // 生成随机停顿时间（模拟人阅读）
    randomPause: () => {
        // 基础停顿 200-800ms，偶尔长停顿（模拟仔细阅读）
        const base = Utils.random(200, 800);
        if (Math.random() < 0.15) return base + Utils.random(1000, 3000);
        return base;
    }
};

// ============================================================
// 3. 存储管理（持久化）
// ============================================================
const Storage = {
    get: (key, defaultValue = null) => {
        try {
            const value = localStorage.getItem(key);
            return value ? JSON.parse(value) : defaultValue;
        } catch { return defaultValue; }
    },
    set: (key, value) => {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (error) { console.error('Storage error:', error); return false; }
    },
    // 支持 GM 存储（跨域）
    gmGet: (key, defaultValue = null) => {
        try { return GM_getValue(key, defaultValue); } catch { return defaultValue; }
    },
    gmSet: (key, value) => {
        try { GM_setValue(key, value); return true; } catch { return false; }
    }
};

// ============================================================
// 4. 请求管理器（防限流）
// ============================================================
const RequestManager = {
    _lastRequestAt: new Map(),
    _inFlight: new Map(),
    async run(key, requestFn, options = {}) {
        const { minInterval = 1200, retries = 1, backoffBase = 1200, jitter = 250, cooldownKey = null, cooldownMs = 30 * 60 * 1000 } = options;
        if (this._inFlight.has(key)) return this._inFlight.get(key);

        const runner = (async () => {
            if (cooldownKey) {
                const cooldownUntil = Storage.get(cooldownKey, 0);
                if (cooldownUntil > Date.now()) return null;
            }
            const lastAt = this._lastRequestAt.get(key) || 0;
            const elapsed = Date.now() - lastAt;
            const waitMs = minInterval - elapsed + Utils.random(0, jitter);
            if (waitMs > 0) await Utils.sleep(waitMs);

            let attempt = 0;
            while (attempt <= retries) {
                try {
                    this._lastRequestAt.set(key, Date.now());
                    return await requestFn();
                } catch (error) {
                    const msg = String(error?.message || '');
                    const is429 = msg.includes('429') || msg.toLowerCase().includes('rate');
                    if (is429 && cooldownKey) Storage.set(cooldownKey, Date.now() + cooldownMs);
                    if (attempt >= retries) throw error;
                    const backoff = backoffBase * Math.pow(2, attempt) + Utils.random(100, 600);
                    await Utils.sleep(backoff);
                    attempt++;
                }
            }
            return null;
        })();

        this._inFlight.set(key, runner);
        try { return await runner; } finally { this._inFlight.delete(key); }
    }
};

// ============================================================
// 5. 悬浮球 & 悬浮窗系统
// ============================================================
class FloatUI {
    constructor() {
        // 从存储加载UI配置
        this.ballSize = Storage.get('floatBallSize', CONFIG.ui.floatBallSize);
        this.ballOpacity = Storage.get('floatBallOpacity', CONFIG.ui.floatBallOpacity);
        this.windowWidth = Storage.get('floatWindowWidth', CONFIG.ui.floatWindowWidth);
        this.windowHeight = Storage.get('floatWindowHeight', CONFIG.ui.floatWindowHeight);
        this.windowOpacity = Storage.get('floatWindowOpacity', CONFIG.ui.floatWindowOpacity);
        this.theme = Storage.get('themeColor', CONFIG.ui.theme);

        // 位置
        this.ballPos = Storage.get('floatBallPos', { x: window.innerWidth - 70, y: window.innerHeight - 120 });
        this.windowPos = Storage.get('floatWindowPos', { x: window.innerWidth - 360, y: 60 });

        this.isWindowOpen = false;
        this.isDragging = false;
        this.dragData = null;

        // 创建UI
        this.createBall();
        this.createWindow();

        // 窗口resize时自动修正位置
        window.addEventListener('resize', () => this.onResize());
        document.addEventListener('visibilitychange', () => this.onVisibilityChange());
    }

    // ---- 创建悬浮球 ----
    createBall() {
        if (this.ball) {
            this.ball.remove();
        }
        this.ball = document.createElement('div');
        this.ball.id = 'ld-helper-ball';
        Object.assign(this.ball.style, {
            position: 'fixed',
            width: this.ballSize + 'px',
            height: this.ballSize + 'px',
            borderRadius: '50%',
            background: this.getThemeGradient(),
            color: '#fff',
            fontSize: (this.ballSize * 0.5) + 'px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            zIndex: '999999',
            boxShadow: '0 4px 20px rgba(102, 126, 234, 0.5)',
            opacity: this.ballOpacity,
            transition: 'transform 0.2s, opacity 0.2s',
            userSelect: 'none',
            fontFamily: 'Arial, sans-serif',
            fontWeight: 'bold',
            left: this.ballPos.x + 'px',
            top: this.ballPos.y + 'px'
        });
        this.ball.textContent = 'Ld';
        this.ball.title = '点击打开控制面板';

        // 事件：点击切换窗口
        this.ball.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleWindow();
        });

        // 事件：悬停效果
        this.ball.addEventListener('mouseenter', () => {
            this.ball.style.transform = 'scale(1.1)';
            this.ball.style.boxShadow = '0 6px 30px rgba(102, 126, 234, 0.7)';
        });
        this.ball.addEventListener('mouseleave', () => {
            this.ball.style.transform = 'scale(1)';
            this.ball.style.boxShadow = '0 4px 20px rgba(102, 126, 234, 0.5)';
        });

        // 事件：拖动（移动端+PC）
        this.makeDraggable(this.ball, (x, y) => {
            this.ballPos = { x, y };
            Storage.set('floatBallPos', this.ballPos);
            // 确保不超出窗口
            this.clampBallPosition();
        });

        document.body.appendChild(this.ball);

        // 确保初始位置在视口内
        setTimeout(() => this.clampBallPosition(), 100);
    }

    // ---- 创建悬浮窗 ----
    createWindow() {
        if (this.window) {
            this.window.remove();
        }
        this.window = document.createElement('div');
        this.window.id = 'ld-helper-window';
        Object.assign(this.window.style, {
            position: 'fixed',
            width: this.windowWidth + 'px',
            height: this.windowHeight + 'px',
            background: this.getThemeGradient(),
            borderRadius: '16px',
            boxShadow: '0 10px 40px rgba(0,0,0,0.4)',
            zIndex: '999998',
            opacity: this.windowOpacity,
            display: 'none',
            flexDirection: 'column',
            overflow: 'hidden',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            left: this.windowPos.x + 'px',
            top: this.windowPos.y + 'px',
            transition: 'opacity 0.3s, transform 0.3s',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(255,255,255,0.15)'
        });

        // ---- 窗口标题栏（可拖动） ----
        const header = document.createElement('div');
        Object.assign(header.style, {
            padding: '12px 16px',
            background: 'rgba(255,255,255,0.12)',
            borderBottom: '1px solid rgba(255,255,255,0.1)',
            cursor: 'move',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexShrink: '0',
            userSelect: 'none'
        });
        header.innerHTML = `
            <span style="font-weight:600; color:#fff; font-size:14px;">📚 Ld-Helper</span>
            <div style="display:flex; gap:8px;">
                <button id="ld-win-minimize" style="background:rgba(255,255,255,0.2);border:none;color:#fff;border-radius:6px;width:24px;height:24px;cursor:pointer;font-size:12px;">─</button>
                <button id="ld-win-close" style="background:rgba(255,255,255,0.2);border:none;color:#fff;border-radius:6px;width:24px;height:24px;cursor:pointer;font-size:12px;">✕</button>
            </div>
        `;

        // ---- 窗口内容（滚动） ----
        const content = document.createElement('div');
        Object.assign(content.style, {
            flex: '1',
            overflowY: 'auto',
            padding: '12px 16px',
            color: '#fff',
            fontSize: '13px',
            lineHeight: '1.5'
        });
        content.id = 'ld-helper-window-content';

        // ---- 组装 ----
        this.window.appendChild(header);
        this.window.appendChild(content);
        document.body.appendChild(this.window);

        // ---- 窗口拖动（标题栏） ----
        this.makeDraggable(header, (x, y) => {
            this.windowPos = { x, y };
            Storage.set('floatWindowPos', this.windowPos);
            this.clampWindowPosition();
        }, true);

        // ---- 按钮事件 ----
        header.querySelector('#ld-win-minimize').addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleWindow(false);
        });
        header.querySelector('#ld-win-close').addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleWindow(false);
        });

        // 加载内容
        this.renderContent();

        // 确保初始位置在视口内
        setTimeout(() => this.clampWindowPosition(), 100);
    }

    // ---- 主题 ----
    getThemeGradient() {
        const themes = {
            purple: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
            blue: 'linear-gradient(135deg, #2193b0 0%, #6dd5ed 100%)',
            green: 'linear-gradient(135deg, #11998e 0%, #38ef7d 100%)',
            orange: 'linear-gradient(135deg, #f2994a 0%, #f2c94c 100%)',
            pink: 'linear-gradient(135deg, #ee9ca7 0%, #ffdde1 100%)',
            dark: 'linear-gradient(135deg, #232526 0%, #414345 100%)'
        };
        return themes[this.theme] || themes.purple;
    }

    // ---- 通用拖动（支持触摸+鼠标） ----
    makeDraggable(element, onMove, isWindow = false) {
        let isDragging = false;
        let startX, startY, origX, origY;
        let rafId = null;

        const startDrag = (e) => {
            if (e.target.closest('button')) return;
            isDragging = true;
            const rect = element.getBoundingClientRect();
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            startX = clientX;
            startY = clientY;
            origX = isWindow ? this.windowPos.x : this.ballPos.x;
            origY = isWindow ? this.windowPos.y : this.ballPos.y;
            element.style.transition = 'none';
            if (e.cancelable) e.preventDefault();
        };

        const onDrag = (e) => {
            if (!isDragging) return;
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            const dx = clientX - startX;
            const dy = clientY - startY;
            let newX = origX + dx;
            let newY = origY + dy;

            // 约束在视口内
            const maxX = window.innerWidth - (isWindow ? this.windowWidth : this.ballSize);
            const maxY = window.innerHeight - (isWindow ? this.windowHeight : this.ballSize);
            newX = Utils.clamp(newX, 0, maxX);
            newY = Utils.clamp(newY, 0, maxY);

            if (rafId) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(() => {
                if (isWindow) {
                    this.window.style.left = newX + 'px';
                    this.window.style.top = newY + 'px';
                } else {
                    this.ball.style.left = newX + 'px';
                    this.ball.style.top = newY + 'px';
                }
                onMove(newX, newY);
            });
            if (e.cancelable) e.preventDefault();
        };

        const endDrag = () => {
            if (isDragging) {
                isDragging = false;
                element.style.transition = '';
                if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
                // 吸附到边缘（只对球做吸附）
                if (!isWindow) {
                    this.snapBall();
                }
            }
        };

        element.addEventListener('mousedown', startDrag);
        element.addEventListener('touchstart', startDrag, { passive: false });
        document.addEventListener('mousemove', onDrag);
        document.addEventListener('touchmove', onDrag, { passive: false });
        document.addEventListener('mouseup', endDrag);
        document.addEventListener('touchend', endDrag);
    }

    // ---- 吸附 ----
    snapBall() {
        const rect = this.ball.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const windowWidth = window.innerWidth;
        const edgeMargin = 20;
        let newX = this.ballPos.x;
        if (centerX < windowWidth / 2) {
            newX = edgeMargin;
        } else {
            newX = windowWidth - this.ballSize - edgeMargin;
        }
        const maxY = window.innerHeight - this.ballSize;
        const newY = Utils.clamp(this.ballPos.y, 20, maxY);
        this.ball.style.left = newX + 'px';
        this.ball.style.top = newY + 'px';
        this.ballPos = { x: newX, y: newY };
        Storage.set('floatBallPos', this.ballPos);
    }

    clampBallPosition() {
        const maxX = window.innerWidth - this.ballSize;
        const maxY = window.innerHeight - this.ballSize;
        this.ballPos.x = Utils.clamp(this.ballPos.x, 0, maxX);
        this.ballPos.y = Utils.clamp(this.ballPos.y, 0, maxY);
        this.ball.style.left = this.ballPos.x + 'px';
        this.ball.style.top = this.ballPos.y + 'px';
        Storage.set('floatBallPos', this.ballPos);
    }

    clampWindowPosition() {
        const maxX = window.innerWidth - this.windowWidth;
        const maxY = window.innerHeight - this.windowHeight;
        this.windowPos.x = Utils.clamp(this.windowPos.x, 0, maxX);
        this.windowPos.y = Utils.clamp(this.windowPos.y, 0, maxY);
        this.window.style.left = this.windowPos.x + 'px';
        this.window.style.top = this.windowPos.y + 'px';
        Storage.set('floatWindowPos', this.windowPos);
    }

    onResize() {
        this.clampBallPosition();
        this.clampWindowPosition();
        // 如果窗口打开，确保内容适应
        if (this.isWindowOpen) {
            // 可能调整内容
        }
    }

    onVisibilityChange() {
        // 页面不可见时自动关闭窗口（可选）
        // if (document.hidden && this.isWindowOpen) this.toggleWindow(false);
    }

    // ---- 切换窗口 ----
    toggleWindow(open) {
        const shouldOpen = open !== undefined ? open : !this.isWindowOpen;
        if (shouldOpen) {
            this.window.style.display = 'flex';
            this.window.style.opacity = '0';
            this.window.style.transform = 'scale(0.95)';
            requestAnimationFrame(() => {
                this.window.style.opacity = '1';
                this.window.style.transform = 'scale(1)';
            });
            this.isWindowOpen = true;
        } else {
            this.window.style.opacity = '0';
            this.window.style.transform = 'scale(0.95)';
            setTimeout(() => {
                this.window.style.display = 'none';
            }, 300);
            this.isWindowOpen = false;
        }
    }

    // ---- 渲染窗口内容 ----
    renderContent() {
        const content = document.getElementById('ld-helper-window-content');
        if (!content) return;
        // 内容将由主控制器填充，这里只初始化占位
        content.innerHTML = `
            <div style="text-align:center; padding:20px; color:rgba(255,255,255,0.6);">
                <div style="font-size:24px; margin-bottom:12px;">⏳</div>
                加载中...
            </div>
        `;
    }

    // 更新内容（由主控制器调用）
    updateContent(html) {
        const content = document.getElementById('ld-helper-window-content');
        if (content) content.innerHTML = html;
    }

    // 获取窗口内容容器
    getContentElement() {
        return document.getElementById('ld-helper-window-content');
    }

    // 销毁
    destroy() {
        if (this.ball) this.ball.remove();
        if (this.window) this.window.remove();
    }

    // 更新UI配置
    updateConfig(config) {
        if (config.ballSize) {
            this.ballSize = config.ballSize;
            this.ball.style.width = this.ballSize + 'px';
            this.ball.style.height = this.ballSize + 'px';
            this.ball.style.fontSize = (this.ballSize * 0.5) + 'px';
            Storage.set('floatBallSize', this.ballSize);
        }
        if (config.ballOpacity !== undefined) {
            this.ballOpacity = config.ballOpacity;
            this.ball.style.opacity = this.ballOpacity;
            Storage.set('floatBallOpacity', this.ballOpacity);
        }
        if (config.windowWidth) {
            this.windowWidth = config.windowWidth;
            this.window.style.width = this.windowWidth + 'px';
            Storage.set('floatWindowWidth', this.windowWidth);
        }
        if (config.windowHeight) {
            this.windowHeight = config.windowHeight;
            this.window.style.height = this.windowHeight + 'px';
            Storage.set('floatWindowHeight', this.windowHeight);
        }
        if (config.windowOpacity !== undefined) {
            this.windowOpacity = config.windowOpacity;
            this.window.style.opacity = this.windowOpacity;
            Storage.set('floatWindowOpacity', this.windowOpacity);
        }
        if (config.theme) {
            this.theme = config.theme;
            this.ball.style.background = this.getThemeGradient();
            this.window.style.background = this.getThemeGradient();
            Storage.set('themeColor', this.theme);
        }
        this.clampBallPosition();
        this.clampWindowPosition();
    }
}

// ============================================================
// 6. 主控制器 - LdHelper
// ============================================================
class LdHelper {
    constructor() {
        // ---- 状态 ----
        this.autoRunning = false;
        this.isScrolling = false;
        this.topicList = [];
        this.readTopics = [];
        this.likedTopics = [];
        this.quickLikedFloors = {};
        this.currentSessionReadCount = 0;
        this.todayReadCount = 0;
        this.totalReadCount = 0;
        this.skippedReadCount = 0;
        this.accumulatedTime = 0;
        this.lastActionTime = Date.now();
        this.isTopicPage = window.location.pathname.includes('/t/topic/');
        this.firstUseChecked = Storage.get('firstUseChecked', false);
        this.likesCount = Storage.get('likesCount', 0);
        this.selectedPost = Storage.get('selectedPost', null);
        this.likeResumeTime = Storage.get('likeResumeTime', null);
        this.readingSessionId = 0;
        this.pageLoadTime = Date.now();
        this.lastPageContextKey = this.getPageContextKey();

        // ---- 防检测配置（持久化） ----
        this.scrollConfig = Storage.get('scrollConfig', {
            minDistance: 2,
            maxDistance: 4,
            minSpeed: 10,
            maxSpeed: 15,
            fastScrollChance: 0.08,
            fastScrollMin: 80,
            fastScrollMax: 200,
            // 智能模式
            smartMode: true,
            // 停顿区间
            pauseMin: 300,
            pauseMax: 500,
            // 跳转等待
            navigateWaitMin: 1000,
            navigateWaitMax: 8000,
            // 阅读休息
            readRestMinutes: 30,
            readRestDuration: 5
        });

        // ---- 其他开关 ----
        this.fullTopicReadEnabled = Storage.get('fullTopicReadEnabled', false);
        this.autoLikeEnabled = Storage.get('autoLikeEnabled', false);
        this.quickLikeEnabled = Storage.get('quickLikeEnabled', false);
        this.ultraLikeEnabled = Storage.get('ultraLikeEnabled', false);
        this.skipReadEnabled = Storage.get('skipReadEnabled', true);
        this.randomOrderEnabled = Storage.get('randomOrderEnabled', false);
        this.readUnreadEnabled = Storage.get('readUnreadEnabled', false);
        this.stopAfterReadEnabled = Storage.get('stopAfterReadEnabled', false);
        this.stopAfterReadCount = Storage.get('stopAfterReadCount', 10);
        this.stopOnLikeLimitEnabled = Storage.get('stopOnLikeLimitEnabled', false);
        this.likeFilterMode = Storage.get('likeFilterMode', 'off');
        this.likeMinThreshold = Storage.get('likeMinThreshold', 5);

        // ---- 初始化 ----
        this.initFloatUI();
        this.loadReadHistory();
        this.loadTodayStats();
        this.renderWindowContent();

        // 如果自动运行恢复
        if (Storage.get('autoRunning', false)) {
            this.autoRunning = true;
            if (this.isTopicPage) {
                this.startScrolling();
            } else {
                this.getLatestTopics().then(() => {
                    if (this.autoRunning) this.navigateNextTopic();
                });
            }
        }

        // 监听页面变化
        this.monitorPageChange();
    }

    // ---- 浮动UI初始化 ----
    initFloatUI() {
        this.floatUI = new FloatUI();
        // 渲染初始内容
        this.renderWindowContent();
    }

    // ---- 渲染窗口内容 ----
    renderWindowContent() {
        const content = this.floatUI.getContentElement();
        if (!content) return;

        const isRunning = this.autoRunning;
        const topicCount = this.topicList.length;

        content.innerHTML = `
            <style>
                .ld-btn { display:block; width:100%; padding:10px; margin:6px 0; border:none; border-radius:8px; font-weight:600; cursor:pointer; transition:all 0.2s; font-size:14px; }
                .ld-btn-primary { background:rgba(255,255,255,0.9); color:#667eea; }
                .ld-btn-primary:hover { transform:translateY(-1px); box-shadow:0 4px 12px rgba(0,0,0,0.2); }
                .ld-btn-danger { background:#ff6b6b; color:#fff; }
                .ld-btn-danger:hover { transform:translateY(-1px); box-shadow:0 4px 12px rgba(255,107,107,0.4); }
                .ld-btn-success { background:#51cf66; color:#fff; }
                .ld-btn-success:hover { transform:translateY(-1px); box-shadow:0 4px 12px rgba(81,207,102,0.4); }
                .ld-row { display:flex; gap:8px; margin:6px 0; }
                .ld-row .ld-btn { flex:1; }
                .ld-label { font-size:12px; color:rgba(255,255,255,0.7); margin-top:8px; margin-bottom:4px; }
                .ld-toggle-row { display:flex; justify-content:space-between; align-items:center; padding:6px 0; border-bottom:1px solid rgba(255,255,255,0.08); }
                .ld-toggle-label { font-size:12px; color:rgba(255,255,255,0.85); }
                .ld-toggle { position:relative; width:36px; height:20px; flex-shrink:0; cursor:pointer; }
                .ld-toggle input { opacity:0; width:0; height:0; }
                .ld-toggle-slider { position:absolute; top:0; left:0; right:0; bottom:0; background:rgba(255,255,255,0.25); border-radius:20px; transition:0.3s; }
                .ld-toggle-slider:before { content:""; position:absolute; height:14px; width:14px; left:3px; bottom:3px; background:#fff; border-radius:50%; transition:0.3s; box-shadow:0 2px 4px rgba(0,0,0,0.2); }
                .ld-toggle input:checked + .ld-toggle-slider { background:rgba(81,207,102,0.8); }
                .ld-toggle input:checked + .ld-toggle-slider:before { transform:translateX(16px); }
                .ld-stat { display:flex; justify-content:space-around; padding:8px 0; background:rgba(255,255,255,0.08); border-radius:8px; margin:6px 0; }
                .ld-stat-item { text-align:center; }
                .ld-stat-value { font-size:18px; font-weight:bold; color:#ffd700; }
                .ld-stat-label { font-size:10px; color:rgba(255,255,255,0.6); }
                .ld-slider-row { display:flex; align-items:center; gap:10px; padding:4px 0; }
                .ld-slider-row label { font-size:11px; color:rgba(255,255,255,0.8); min-width:80px; }
                .ld-slider-row input[type="range"] { flex:1; accent-color:#ffd700; }
                .ld-slider-row span { font-size:12px; color:#ffd700; font-weight:bold; min-width:30px; text-align:right; }
                .ld-section { margin-top:12px; padding-top:12px; border-top:1px solid rgba(255,255,255,0.1); }
                .ld-section-title { font-size:11px; font-weight:600; color:rgba(255,255,255,0.6); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px; }
                .ld-scrollable { max-height:300px; overflow-y:auto; padding-right:4px; }
                .ld-scrollable::-webkit-scrollbar { width:4px; }
                .ld-scrollable::-webkit-scrollbar-thumb { background:rgba(255,255,255,0.3); border-radius:4px; }
            </style>

            <div class="ld-section">
                <div class="ld-section-title">📖 阅读控制</div>
                <button class="ld-btn ${isRunning ? 'ld-btn-danger' : 'ld-btn-primary'}" id="ld-main-btn">
                    ${isRunning ? '⏸ 停止阅读' : '▶ 开始阅读'}
                </button>
                <div class="ld-stat">
                    <div class="ld-stat-item">
                        <div class="ld-stat-value">${this.todayReadCount}</div>
                        <div class="ld-stat-label">今日阅读</div>
                    </div>
                    <div class="ld-stat-item">
                        <div class="ld-stat-value">${this.totalReadCount}</div>
                        <div class="ld-stat-label">总阅读</div>
                    </div>
                    <div class="ld-stat-item">
                        <div class="ld-stat-value">${topicCount}</div>
                        <div class="ld-stat-label">剩余</div>
                    </div>
                </div>
            </div>

            <div class="ld-section">
                <div class="ld-section-title">⚙️ 滚动配置</div>
                <div class="ld-slider-row">
                    <label>最小速度</label>
                    <input type="range" min="5" max="30" value="${this.scrollConfig.minSpeed}" id="ld-min-speed">
                    <span>${this.scrollConfig.minSpeed}ms</span>
                </div>
                <div class="ld-slider-row">
                    <label>最大速度</label>
                    <input type="range" min="10" max="50" value="${this.scrollConfig.maxSpeed}" id="ld-max-speed">
                    <span>${this.scrollConfig.maxSpeed}ms</span>
                </div>
                <div class="ld-slider-row">
                    <label>最小距离</label>
                    <input type="range" min="1" max="6" value="${this.scrollConfig.minDistance}" id="ld-min-dist">
                    <span>${this.scrollConfig.minDistance}</span>
                </div>
                <div class="ld-slider-row">
                    <label>最大距离</label>
                    <input type="range" min="2" max="8" value="${this.scrollConfig.maxDistance}" id="ld-max-dist">
                    <span>${this.scrollConfig.maxDistance}</span>
                </div>
                <div class="ld-toggle-row">
                    <span class="ld-toggle-label">🧠 智能模式（模拟人阅读）</span>
                    <label class="ld-toggle">
                        <input type="checkbox" ${this.scrollConfig.smartMode ? 'checked' : ''} id="ld-smart-mode">
                        <span class="ld-toggle-slider"></span>
                    </label>
                </div>
            </div>

            <div class="ld-section">
                <div class="ld-section-title">⏱️ 防检测配置</div>
                <div class="ld-slider-row">
                    <label>跳转等待</label>
                    <input type="range" min="500" max="12000" step="500" value="${this.scrollConfig.navigateWaitMin}" id="ld-nav-wait">
                    <span>${this.scrollConfig.navigateWaitMin}ms</span>
                </div>
                <div class="ld-slider-row">
                    <label>阅读休息</label>
                    <input type="range" min="5" max="60" value="${this.scrollConfig.readRestMinutes}" id="ld-rest-min">
                    <span>${this.scrollConfig.readRestMinutes}分钟</span>
                </div>
                <div class="ld-slider-row">
                    <label>休息时长</label>
                    <input type="range" min="1" max="15" value="${this.scrollConfig.readRestDuration}" id="ld-rest-dur">
                    <span>${this.scrollConfig.readRestDuration}分钟</span>
                </div>
            </div>

            <div class="ld-section">
                <div class="ld-section-title">🎯 阅读选项</div>
                <div class="ld-toggle-row">
                    <span class="ld-toggle-label">📜 完整阅读</span>
                    <label class="ld-toggle">
                        <input type="checkbox" ${this.fullTopicReadEnabled ? 'checked' : ''} id="ld-full-read">
                        <span class="ld-toggle-slider"></span>
                    </label>
                </div>
                <div class="ld-toggle-row">
                    <span class="ld-toggle-label">⏭️ 跳过已读</span>
                    <label class="ld-toggle">
                        <input type="checkbox" ${this.skipReadEnabled ? 'checked' : ''} id="ld-skip-read">
                        <span class="ld-toggle-slider"></span>
                    </label>
                </div>
                <div class="ld-toggle-row">
                    <span class="ld-toggle-label">🔀 随机顺序</span>
                    <label class="ld-toggle">
                        <input type="checkbox" ${this.randomOrderEnabled ? 'checked' : ''} id="ld-random-order">
                        <span class="ld-toggle-slider"></span>
                    </label>
                </div>
                <div class="ld-toggle-row">
                    <span class="ld-toggle-label">🛑 阅读限制</span>
                    <label class="ld-toggle">
                        <input type="checkbox" ${this.stopAfterReadEnabled ? 'checked' : ''} id="ld-stop-read">
                        <span class="ld-toggle-slider"></span>
                    </label>
                </div>
                ${this.stopAfterReadEnabled ? `
                <div class="ld-slider-row">
                    <label>限制数量</label>
                    <input type="range" min="3" max="50" value="${this.stopAfterReadCount}" id="ld-stop-count">
                    <span>${this.stopAfterReadCount}</span>
                </div>
                ` : ''}
            </div>

            <div class="ld-section">
                <div class="ld-section-title">❤️ 点赞设置</div>
                <div class="ld-toggle-row">
                    <span class="ld-toggle-label">自动点赞</span>
                    <label class="ld-toggle">
                        <input type="checkbox" ${this.autoLikeEnabled ? 'checked' : ''} id="ld-auto-like">
                        <span class="ld-toggle-slider"></span>
                    </label>
                </div>
                <div class="ld-toggle-row">
                    <span class="ld-toggle-label">快速点赞</span>
                    <label class="ld-toggle">
                        <input type="checkbox" ${this.quickLikeEnabled ? 'checked' : ''} id="ld-quick-like">
                        <span class="ld-toggle-slider"></span>
                    </label>
                </div>
                <div class="ld-toggle-row">
                    <span class="ld-toggle-label">极速点赞</span>
                    <label class="ld-toggle">
                        <input type="checkbox" ${this.ultraLikeEnabled ? 'checked' : ''} id="ld-ultra-like">
                        <span class="ld-toggle-slider"></span>
                    </label>
                </div>
                <div class="ld-toggle-row">
                    <span class="ld-toggle-label">❤️ 点赞停止</span>
                    <label class="ld-toggle">
                        <input type="checkbox" ${this.stopOnLikeLimitEnabled ? 'checked' : ''} id="ld-stop-like">
                        <span class="ld-toggle-slider"></span>
                    </label>
                </div>
            </div>

            <div class="ld-section">
                <div class="ld-section-title">🎨 界面设置</div>
                <div class="ld-slider-row">
                    <label>悬浮球大小</label>
                    <input type="range" min="32" max="80" value="${this.floatUI.ballSize}" id="ld-ball-size">
                    <span>${this.floatUI.ballSize}px</span>
                </div>
                <div class="ld-slider-row">
                    <label>窗口宽度</label>
                    <input type="range" min="260" max="500" step="10" value="${this.floatUI.windowWidth}" id="ld-win-width">
                    <span>${this.floatUI.windowWidth}px</span>
                </div>
                <div class="ld-slider-row">
                    <label>窗口高度</label>
                    <input type="range" min="320" max="600" step="10" value="${this.floatUI.windowHeight}" id="ld-win-height">
                    <span>${this.floatUI.windowHeight}px</span>
                </div>
                <div class="ld-slider-row">
                    <label>透明度</label>
                    <input type="range" min="0.5" max="1" step="0.05" value="${this.floatUI.windowOpacity}" id="ld-win-opacity">
                    <span>${(this.floatUI.windowOpacity * 100).toFixed(0)}%</span>
                </div>
                <div style="display:flex; gap:6px; margin-top:6px; flex-wrap:wrap;">
                    ${['purple','blue','green','orange','pink','dark'].map(c => `
                        <button class="ld-theme-btn" data-theme="${c}" style="
                            flex:1; padding:6px 4px; border:2px solid ${this.floatUI.theme === c ? '#fff' : 'transparent'};
                            border-radius:6px; background:${this.getThemeColor(c)}; color:#fff; font-size:10px; cursor:pointer;
                            transition:all 0.2s; min-width:40px;
                        ">${c}</button>
                    `).join('')}
                </div>
            </div>

            <div style="margin-top:12px; padding-top:12px; border-top:1px solid rgba(255,255,255,0.1); font-size:10px; color:rgba(255,255,255,0.4); text-align:center;">
                Ld-Helper v2.0 | 悬浮球拖拽移动 | 所有设置自动保存
            </div>
        `;

        // ---- 绑定事件 ----
        this.bindWindowEvents(content);
    }

    // ---- 获取主题颜色 ----
    getThemeColor(name) {
        const colors = {
            purple: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
            blue: 'linear-gradient(135deg, #2193b0 0%, #6dd5ed 100%)',
            green: 'linear-gradient(135deg, #11998e 0%, #38ef7d 100%)',
            orange: 'linear-gradient(135deg, #f2994a 0%, #f2c94c 100%)',
            pink: 'linear-gradient(135deg, #ee9ca7 0%, #ffdde1 100%)',
            dark: 'linear-gradient(135deg, #232526 0%, #414345 100%)'
        };
        return colors[name] || colors.purple;
    }

    // ---- 绑定窗口事件 ----
    bindWindowEvents(content) {
        // 主按钮
        const mainBtn = content.querySelector('#ld-main-btn');
        if (mainBtn) {
            mainBtn.addEventListener('click', () => this.handleMainButton());
        }

        // 滚动配置滑块
        this.bindSlider(content, '#ld-min-speed', (val) => { this.scrollConfig.minSpeed = parseInt(val); Storage.set('scrollConfig', this.scrollConfig); });
        this.bindSlider(content, '#ld-max-speed', (val) => { this.scrollConfig.maxSpeed = parseInt(val); Storage.set('scrollConfig', this.scrollConfig); });
        this.bindSlider(content, '#ld-min-dist', (val) => { this.scrollConfig.minDistance = parseInt(val); Storage.set('scrollConfig', this.scrollConfig); });
        this.bindSlider(content, '#ld-max-dist', (val) => { this.scrollConfig.maxDistance = parseInt(val); Storage.set('scrollConfig', this.scrollConfig); });

        // 智能模式
        const smartMode = content.querySelector('#ld-smart-mode');
        if (smartMode) {
            smartMode.addEventListener('change', () => {
                this.scrollConfig.smartMode = smartMode.checked;
                Storage.set('scrollConfig', this.scrollConfig);
            });
        }

        // 防检测配置
        this.bindSlider(content, '#ld-nav-wait', (val) => { this.scrollConfig.navigateWaitMin = parseInt(val); Storage.set('scrollConfig', this.scrollConfig); });
        this.bindSlider(content, '#ld-rest-min', (val) => { this.scrollConfig.readRestMinutes = parseInt(val); Storage.set('scrollConfig', this.scrollConfig); });
        this.bindSlider(content, '#ld-rest-dur', (val) => { this.scrollConfig.readRestDuration = parseInt(val); Storage.set('scrollConfig', this.scrollConfig); });

        // 阅读选项
        this.bindToggle(content, '#ld-full-read', (checked) => { this.fullTopicReadEnabled = checked; Storage.set('fullTopicReadEnabled', checked); });
        this.bindToggle(content, '#ld-skip-read', (checked) => { this.skipReadEnabled = checked; Storage.set('skipReadEnabled', checked); });
        this.bindToggle(content, '#ld-random-order', (checked) => { this.randomOrderEnabled = checked; Storage.set('randomOrderEnabled', checked); });
        this.bindToggle(content, '#ld-stop-read', (checked) => {
            this.stopAfterReadEnabled = checked;
            Storage.set('stopAfterReadEnabled', checked);
            // 重新渲染以显示/隐藏数量滑块
            if (checked) this.renderWindowContent();
        });
        this.bindSlider(content, '#ld-stop-count', (val) => {
            this.stopAfterReadCount = parseInt(val);
            Storage.set('stopAfterReadCount', this.stopAfterReadCount);
            // 更新旁边的显示
            const span = content.querySelector('#ld-stop-count + span');
            if (span) span.textContent = val;
        });

        // 点赞选项
        this.bindToggle(content, '#ld-auto-like', (checked) => { this.autoLikeEnabled = checked; Storage.set('autoLikeEnabled', checked); });
        this.bindToggle(content, '#ld-quick-like', (checked) => { this.quickLikeEnabled = checked; Storage.set('quickLikeEnabled', checked); });
        this.bindToggle(content, '#ld-ultra-like', (checked) => { this.ultraLikeEnabled = checked; Storage.set('ultraLikeEnabled', checked); });
        this.bindToggle(content, '#ld-stop-like', (checked) => { this.stopOnLikeLimitEnabled = checked; Storage.set('stopOnLikeLimitEnabled', checked); });

        // 界面设置
        this.bindSlider(content, '#ld-ball-size', (val) => {
            const size = parseInt(val);
            this.floatUI.updateConfig({ ballSize: size });
            const span = content.querySelector('#ld-ball-size + span');
            if (span) span.textContent = size + 'px';
        });
        this.bindSlider(content, '#ld-win-width', (val) => {
            const width = parseInt(val);
            this.floatUI.updateConfig({ windowWidth: width });
            const span = content.querySelector('#ld-win-width + span');
            if (span) span.textContent = width + 'px';
        });
        this.bindSlider(content, '#ld-win-height', (val) => {
            const height = parseInt(val);
            this.floatUI.updateConfig({ windowHeight: height });
            const span = content.querySelector('#ld-win-height + span');
            if (span) span.textContent = height + 'px';
        });
        this.bindSlider(content, '#ld-win-opacity', (val) => {
            const opacity = parseFloat(val);
            this.floatUI.updateConfig({ windowOpacity: opacity });
            const span = content.querySelector('#ld-win-opacity + span');
            if (span) span.textContent = (opacity * 100).toFixed(0) + '%';
        });

        // 主题按钮
        content.querySelectorAll('.ld-theme-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const theme = btn.dataset.theme;
                this.floatUI.updateConfig({ theme });
                // 更新选中状态
                content.querySelectorAll('.ld-theme-btn').forEach(b => {
                    b.style.borderColor = b.dataset.theme === theme ? '#fff' : 'transparent';
                });
                // 更新球和窗口颜色
                this.floatUI.ball.style.background = this.getThemeColor(theme);
                this.floatUI.window.style.background = this.getThemeColor(theme);
            });
        });
    }

    // ---- 辅助绑定 ----
    bindSlider(content, selector, callback) {
        const el = content.querySelector(selector);
        if (el) {
            el.addEventListener('input', () => {
                callback(el.value);
                // 更新旁边的显示
                const span = el.parentElement?.querySelector('span');
                if (span && !selector.includes('opacity')) {
                    span.textContent = el.value + (selector.includes('size') || selector.includes('width') || selector.includes('height') ? 'px' : '');
                }
            });
        }
    }

    bindToggle(content, selector, callback) {
        const el = content.querySelector(selector);
        if (el) {
            el.addEventListener('change', () => callback(el.checked));
        }
    }

    // ---- 主按钮处理 ----
    handleMainButton() {
        if (this.autoRunning) {
            this.stopAutoReading();
        } else {
            // 检查点赞限制
            if (this.stopOnLikeLimitEnabled && this.likeResumeTime && Date.now() < this.likeResumeTime) {
                this.showNotification('点赞已达上限，无法开始阅读');
                return;
            }
            this.startAutoReading();
        }
        // 刷新窗口内容
        setTimeout(() => this.renderWindowContent(), 100);
    }

    // ---- 启动自动阅读 ----
    startAutoReading() {
        this.autoRunning = true;
        Storage.set('autoRunning', true);
        this.readingSessionId = Date.now();

        // 停止滚动标志重置
        this.isScrolling = false;

        if (!this.firstUseChecked) {
            this.handleFirstUse();
        } else if (this.isTopicPage) {
            this.startScrolling();
        } else {
            this.getLatestTopics().then(() => {
                if (this.autoRunning) this.navigateNextTopic();
            });
        }
        this.showNotification('▶ 开始自动阅读');
    }

    // ---- 停止自动阅读 ----
    stopAutoReading() {
        this.autoRunning = false;
        this.isScrolling = false;
        Storage.set('autoRunning', false);
        this.showNotification('⏸ 已停止阅读');
        // 刷新窗口
        setTimeout(() => this.renderWindowContent(), 100);
    }

    // ---- 获取最新话题 ----
    async getLatestTopics() {
        if (!this.autoRunning) return [];

        let topicList = [];
        let retryCount = 0;
        let page = 1;
        const maxPages = 20;
        const endpoint = this.readUnreadEnabled ? 'unread' : 'latest';

        while (topicList.length < 100 && retryCount < 3 && page <= maxPages) {
            try {
                const response = await fetch(`${window.location.origin}/${endpoint}.json?no_definitions=true&page=${page}`);
                if (!this.autoRunning) return [];
                if (response.status === 502) {
                    this.showNotification('⚠️ 服务器繁忙，已停止');
                    this.stopAutoReading();
                    return [];
                }
                const data = await response.json();
                if (data?.topic_list?.topics) {
                    let filtered = data.topic_list.topics.filter(t => t.posts_count < 5000);
                    if (this.skipReadEnabled) {
                        filtered = filtered.filter(t => !this.readTopics.includes(String(t.id)));
                    }
                    topicList.push(...filtered);
                    page++;
                } else {
                    break;
                }
            } catch (error) {
                console.error('获取话题列表失败:', error);
                retryCount++;
                await Utils.sleep(1000);
            }
        }

        if (this.randomOrderEnabled && topicList.length > 1) {
            topicList = this.shuffleArray(topicList);
        }

        this.topicList = topicList;
        Storage.set('topicList', topicList);
        console.log(`获取到 ${topicList.length} 篇${this.readUnreadEnabled ? '未读' : '最新'}文章`);
        return topicList;
    }

    // ---- 导航到下一篇 ----
    async navigateNextTopic() {
        // 检查阅读限制
        if (this.stopAfterReadEnabled && this.currentSessionReadCount >= this.stopAfterReadCount) {
            this.showNotification(`✅ 已达到阅读限制 (${this.stopAfterReadCount}篇)`);
            this.stopAutoReading();
            return;
        }

        // 检查点赞限制
        if (this.stopOnLikeLimitEnabled && this.likeResumeTime && Date.now() < this.likeResumeTime) {
            this.showNotification('❤️ 点赞已达上限，已停止阅读');
            this.stopAutoReading();
            return;
        }

        // 检查休息
        this.accumulatedTime += Date.now() - this.lastActionTime;
        this.lastActionTime = Date.now();
        if (this.accumulatedTime >= this.scrollConfig.readRestMinutes * 60 * 1000) {
            this.accumulatedTime = 0;
            this.showNotification(`⏸ 休息 ${this.scrollConfig.readRestDuration} 分钟...`);
            await Utils.sleep(this.scrollConfig.readRestDuration * 60 * 1000);
            if (!this.autoRunning) return;
            this.showNotification('▶ 继续阅读');
        }

        const nextTopic = await this.getNextTopic();
        if (!nextTopic) {
            // 重新获取
            await this.getLatestTopics();
            const retry = await this.getNextTopic();
            if (!retry) {
                this.showNotification('📭 没有更多文章');
                this.stopAutoReading();
                return;
            }
            return this.navigateToTopic(retry);
        }
        return this.navigateToTopic(nextTopic);
    }

    async getNextTopic() {
        if (this.topicList.length === 0) return null;
        while (this.topicList.length > 0) {
            const topic = this.topicList.shift();
            if (this.skipReadEnabled && this.readTopics.includes(String(topic.id))) {
                this.skippedReadCount++;
                continue;
            }
            return topic;
        }
        return null;
    }

    async navigateToTopic(topic) {
        // 增加计数
        this.currentSessionReadCount++;
        this.todayReadCount++;
        this.totalReadCount++;
        this.saveTodayStats();
        Storage.set('totalReadCount', this.totalReadCount);

        // 记录已读
        this.readTopics.push(String(topic.id));
        const username = await this.getCurrentUsername();
        if (username) {
            Storage.set(`readTopics_${username}`, this.readTopics);
        }

        // 跳转前等待（防检测）
        const waitTime = Utils.random(this.scrollConfig.navigateWaitMin, this.scrollConfig.navigateWaitMax);
        console.log(`跳转等待 ${waitTime}ms...`);
        await Utils.sleep(waitTime);

        if (!this.autoRunning) return;

        const path = this.fullTopicReadEnabled
            ? `/t/topic/${topic.id}`
            : topic.last_read_post_number
                ? `/t/topic/${topic.id}/${topic.last_read_post_number}`
                : `/t/topic/${topic.id}`;
        const url = window.location.origin + path;

        console.log(`导航到: ${topic.title}`);
        window.location.assign(url);
        // 页面跳转后，脚本会重新加载，状态由Storage恢复
    }

    // ---- 滚动逻辑 ----
    async startScrolling() {
        if (this.isScrolling) return;
        this.isScrolling = true;
        this.lastActionTime = Date.now();

        // 智能模式：使用人阅读模拟
        const useSmart = this.scrollConfig.smartMode;
        const viewportHeight = window.innerHeight;

        while (this.isScrolling && this.autoRunning) {
            if (!this.isTopicPage) break;

            // 计算滚动距离
            let distance;
            let speed;
            if (useSmart) {
                distance = Utils.randomScrollDistance(viewportHeight);
                speed = Utils.randomPause();
            } else {
                distance = Utils.random(this.scrollConfig.minDistance, this.scrollConfig.maxDistance) * 2.5;
                speed = Utils.random(this.scrollConfig.minSpeed, this.scrollConfig.maxSpeed);
            }

            window.scrollBy({ top: distance, behavior: 'smooth' });
            await Utils.sleep(speed);

            // 检测是否到底
            if (Utils.isNearBottom()) {
                await Utils.sleep(800);
                if (Utils.isNearBottom() && Utils.isPageLoaded()) {
                    console.log('到达页面底部，跳转下一篇');
                    this.isScrolling = false;
                    await this.navigateNextTopic();
                    return;
                }
            }

            // 防检测：偶尔快速滚动
            if (!useSmart && Math.random() < this.scrollConfig.fastScrollChance) {
                const fast = Utils.random(this.scrollConfig.fastScrollMin, this.scrollConfig.fastScrollMax);
                window.scrollBy({ top: fast, behavior: 'smooth' });
                await Utils.sleep(200);
            }

            // 累积阅读时间
            this.accumulatedTime += Date.now() - this.lastActionTime;
            this.lastActionTime = Date.now();
            if (this.accumulatedTime >= this.scrollConfig.readRestMinutes * 60 * 1000) {
                this.accumulatedTime = 0;
                this.isScrolling = false;
                this.showNotification(`⏸ 休息 ${this.scrollConfig.readRestDuration} 分钟...`);
                await Utils.sleep(this.scrollConfig.readRestDuration * 60 * 1000);
                if (!this.autoRunning) return;
                this.showNotification('▶ 继续阅读');
                this.isScrolling = true;
            }
        }
    }

    // ---- 新手引导 ----
    async handleFirstUse() {
        if (!this.autoRunning) return;
        if (!this.selectedPost) {
            const randomIndex = Math.floor(Math.random() * CONFIG.mustRead.posts.length);
            this.selectedPost = CONFIG.mustRead.posts[randomIndex];
            Storage.set('selectedPost', this.selectedPost);
            window.location.href = this.selectedPost.url;
            return;
        }
        if (window.location.href.includes(this.selectedPost.url)) {
            while (this.likesCount < CONFIG.mustRead.likesNeeded && this.autoRunning) {
                if (this.likeResumeTime && Date.now() < this.likeResumeTime) {
                    console.log('点赞冷却中，跳过新手点赞');
                    Storage.set('firstUseChecked', true);
                    this.firstUseChecked = true;
                    await this.getLatestTopics();
                    if (this.autoRunning) this.navigateNextTopic();
                    return;
                }
                await this.likeRandomComment();
                this.likesCount++;
                Storage.set('likesCount', this.likesCount);
                await Utils.sleep(1000);
            }
            Storage.set('firstUseChecked', true);
            this.firstUseChecked = true;
            await this.getLatestTopics();
            if (this.autoRunning) this.navigateNextTopic();
        } else {
            window.location.href = this.selectedPost.url;
        }
    }

    // ---- 随机点赞评论 ----
    async likeRandomComment() {
        const buttons = Array.from(document.querySelectorAll('.discourse-reactions-reaction-button button'))
            .filter(b => !b.classList.contains('has-like') && !b.classList.contains('liked'));
        if (buttons.length === 0) {
            window.scrollBy({ top: 500, behavior: 'smooth' });
            await Utils.sleep(500);
            return false;
        }
        const btn = buttons[Math.floor(Math.random() * buttons.length)];
        btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await Utils.sleep(500);
        btn.click();
        return true;
    }

    // ---- 工具 ----
    shuffleArray(arr) {
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    }

    getPageContextKey() {
        const url = new URL(window.location.href);
        return url.pathname + url.search;
    }

    async getCurrentUsername() {
        try {
            const user = window.Discourse?.currentUser || window.Discourse?.User?.current?.();
            if (user?.username) return user.username;
            const preload = document.getElementById('data-preloaded');
            if (preload) {
                const data = JSON.parse(preload.dataset.preloaded);
                if (data?.currentUser) {
                    const cu = JSON.parse(data.currentUser);
                    if (cu?.username) return cu.username;
                }
            }
            const avatar = document.querySelector('.current-user img[alt]');
            if (avatar?.alt) return avatar.alt.replace('@', '');
            const link = document.querySelector('a.current-user');
            if (link?.href?.includes('/u/')) {
                const match = link.href.match(/\/u\/([^\/]+)/);
                if (match) return match[1];
            }
            return null;
        } catch { return null; }
    }

    // ---- 阅读历史 ----
    loadReadHistory() {
        this.getCurrentUsername().then(username => {
            if (username) {
                this.readTopics = Storage.get(`readTopics_${username}`, []);
            }
        });
    }

    loadTodayStats() {
        const today = new Date().toDateString();
        const stats = Storage.get('todayReadStats', { date: today, count: 0 });
        if (stats.date !== today) {
            this.todayReadCount = 0;
            Storage.set('todayReadStats', { date: today, count: 0 });
        } else {
            this.todayReadCount = stats.count || 0;
        }
        this.totalReadCount = Storage.get('totalReadCount', 0);
        // 确保总阅读不小于今日
        if (this.totalReadCount < this.todayReadCount) {
            this.totalReadCount = this.todayReadCount;
            Storage.set('totalReadCount', this.totalReadCount);
        }
    }

    saveTodayStats() {
        const today = new Date().toDateString();
        Storage.set('todayReadStats', { date: today, count: this.todayReadCount });
        Storage.set('totalReadCount', this.totalReadCount);
    }

    // ---- 通知 ----
    showNotification(msg) {
        const el = document.createElement('div');
        Object.assign(el.style, {
            position: 'fixed',
            bottom: '80px',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(0,0,0,0.8)',
            color: '#fff',
            padding: '10px 24px',
            borderRadius: '12px',
            fontSize: '14px',
            zIndex: '9999999',
            fontFamily: 'sans-serif',
            boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
            maxWidth: '90%',
            textAlign: 'center',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(255,255,255,0.1)'
        });
        el.textContent = msg;
        document.body.appendChild(el);
        setTimeout(() => {
            el.style.opacity = '0';
            el.style.transition = 'opacity 0.5s';
            setTimeout(() => el.remove(), 500);
        }, 2500);
    }

    // ---- 页面变化监控 ----
    monitorPageChange() {
        let lastUrl = window.location.href;
        setInterval(() => {
            if (window.location.href !== lastUrl) {
                lastUrl = window.location.href;
                this.isTopicPage = window.location.pathname.includes('/t/topic/');
                // 如果自动运行且在文章页，恢复滚动
                if (this.autoRunning && this.isTopicPage && !this.isScrolling) {
                    this.startScrolling();
                }
                // 更新窗口内容
                setTimeout(() => this.renderWindowContent(), 500);
            }
        }, 1000);

        // 监听页面可见性变化，暂停/恢复
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && this.autoRunning) {
                // 页面隐藏时暂停
                this.isScrolling = false;
            } else if (!document.hidden && this.autoRunning && this.isTopicPage) {
                // 页面恢复时继续
                this.startScrolling();
            }
        });
    }
}

// ============================================================
// 7. 启动
// ============================================================
(function () {
    // CDK页面只做桥接，不启动主控制器
    if (window.location.hostname === 'cdk.linux.do') {
        console.log('[Ld-Helper] CDK页面，跳过主控制器');
        return;
    }
    console.log('[Ld-Helper] 启动 v2.0');
    window.ldHelper = new LdHelper();
})();
